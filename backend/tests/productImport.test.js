// Product import tests — run: node --test backend/tests/productImport.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const {
  parseProductFile, validateProductRows, normalizeName, MAX_FILE_BYTES,
} = require('../services/productImport');

const HEADER = 'Product Name,Price,Description,Category,Stock,Product Image URL';

test('csv: valid rows import, quoted commas survive', () => {
  const csv = HEADER + '\nKale Suit,2500,"Cotton, black",Kapray,10,https://example.com/a.jpg\nSafed Kurta,"Rs. 1,800",,Kapray,5,\n';
  const r = validateProductRows(parseProductFile(Buffer.from(csv), 'p.csv'));
  assert.equal(r.valid.length, 2);
  assert.equal(r.valid[0].description, 'Cotton, black');
  assert.equal(r.valid[1].price, 1800);
  assert.equal(r.errors.length, 0);
});

test('csv: missing name, invalid price, invalid stock are row errors', () => {
  const csv = HEADER + '\n,100,,Kapray,1,\nSuit,abc,,Kapray,1,\nKurta,500,,Kapray,-2,\n';
  const r = validateProductRows(parseProductFile(Buffer.from(csv), 'p.csv'));
  assert.equal(r.valid.length, 0);
  assert.equal(r.errors.length, 3);
});

test('duplicates: in-file and existing products are skipped, never overwritten', () => {
  const csv = HEADER + '\nKale Suit,2500,,Kapray,10,\nkale suit,9999,,Kapray,1,\nPurana Suit,100,,Kapray,1,\n';
  const r = validateProductRows(parseProductFile(Buffer.from(csv), 'p.csv'), new Set([normalizeName('Purana Suit')]));
  assert.equal(r.valid.length, 1);
  assert.equal(r.valid[0].price, 2500);
  assert.equal(r.duplicates.length, 2);
});

test('empty file and wrong type are rejected', () => {
  assert.throws(() => parseProductFile(Buffer.alloc(0), 'p.csv'), /khaali/);
  assert.throws(() => parseProductFile(Buffer.from('x'), 'p.txt'), /csv ya .xlsx/);
  const r = validateProductRows([]);
  assert.equal(r.errors.length, 1);
});

test('large file and too many rows are rejected', () => {
  assert.throws(() => parseProductFile(Buffer.alloc(MAX_FILE_BYTES + 1), 'p.csv'), /2 MB/);
  const rows = [['Product Name', 'Price']];
  for (let i = 0; i < 1001; i++) rows.push(['P' + i, '10']);
  const r = validateProductRows(rows);
  assert.equal(r.valid.length, 0);
  assert.match(r.errors[0].error, /1000/);
});

test('missing required header columns are rejected', () => {
  const r = validateProductRows(parseProductFile(Buffer.from('Foo,Bar\nx,1\n'), 'p.csv'));
  assert.equal(r.valid.length, 0);
  assert.match(r.errors[0].error, /Product Name/);
});

// Minimal XLSX writer (stored/deflated zip) so the parser is tested end-to-end.
function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function makeXlsx(sheetXml, sharedXml) {
  const files = [['xl/worksheets/sheet1.xml', sheetXml]];
  if (sharedXml) files.push(['xl/sharedStrings.xml', sharedXml]);
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.from(content);
    const comp = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8); local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10); central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

test('xlsx: shared strings + numeric cells parse and validate', () => {
  const shared = '<sst><si><t>Product Name</t></si><si><t>Price</t></si><si><t>Stock</t></si><si><t>Kale Suit</t></si></sst>';
  const sheet = '<worksheet><sheetData>' +
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
    '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>2500</v></c><c r="C2"><v>10</v></c></row>' +
    '</sheetData></worksheet>';
  const r = validateProductRows(parseProductFile(makeXlsx(sheet, shared), 'products.xlsx'));
  assert.equal(r.valid.length, 1);
  assert.equal(r.valid[0].name, 'Kale Suit');
  assert.equal(r.valid[0].price, 2500);
  assert.equal(r.valid[0].stock, 10);
});

test('xlsx: inline strings parse', () => {
  const sheet = '<worksheet><sheetData>' +
    '<row r="1"><c r="A1" t="inlineStr"><is><t>Product Name</t></is></c><c r="B1" t="inlineStr"><is><t>Price</t></is></c></row>' +
    '<row r="2"><c r="A2" t="inlineStr"><is><t>Kurta</t></is></c><c r="B2"><v>1800</v></c></row>' +
    '</sheetData></worksheet>';
  const r = validateProductRows(parseProductFile(makeXlsx(sheet), 'p.xlsx'));
  assert.equal(r.valid.length, 1);
  assert.equal(r.valid[0].name, 'Kurta');
});

test('xlsx: zip-bomb declared expanded size is rejected before inflating', () => {
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Product Name</t></is></c></row></sheetData></worksheet>';
  const buf = makeXlsx(sheet);
  // Lie in central directory: claim 50 MB uncompressed for the sheet entry.
  const central = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  assert.ok(central > 0);
  buf.writeUInt32LE(50 * 1024 * 1024, central + 24);
  assert.throws(() => parseProductFile(buf, 'bomb.xlsx'), /expanded size|bohat bari/);
});

test('xlsx: highly compressible large sheet hits ratio/entry caps', () => {
  const big = '<worksheet><sheetData>' + '<row><c><v>1</v></c></row>'.repeat(400000) + '</sheetData></worksheet>';
  assert.throws(() => parseProductFile(makeXlsx(big), 'big.xlsx'), /expanded|ratio|bohat/);
});
