// Product bulk import (CSV + XLSX) — pure parsing/validation, no DB access.
// XLSX is a ZIP of XML; parsed with zlib only so no new dependency is needed.
const zlib = require('zlib');

const MAX_ROWS = 1000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 10 * 1024 * 1024; // total expanded XLSX cap (zip-bomb guard)
const MAX_ENTRY_BYTES = 5 * 1024 * 1024; // per-entry expanded cap
const MAX_COMPRESSION_RATIO = 100;
const MAX_ZIP_ENTRIES = 100;
const TEMPLATE_COLUMNS = ['Product Name', 'Price', 'Description', 'Category', 'Stock', 'Product Image URL'];
const TEMPLATE_CSV = TEMPLATE_COLUMNS.join(',') + '\n' +
  'Kale Suit,2500,"Cotton suit, black colour",Kapray,10,https://example.com/kale-suit.jpg\n' +
  'Safed Kurta,1800,,Kapray,5,\n';

const HEADER_ALIASES = {
  name: ['product name', 'name', 'product', 'title'],
  price: ['price', 'price (rs.)', 'price rs', 'rate', 'amount'],
  description: ['description', 'desc', 'details'],
  category: ['category', 'keywords', 'category / keywords'],
  stock: ['stock', 'quantity', 'qty', 'inventory'],
  imageUrl: ['product image url', 'image url', 'image', 'photo url', 'picture'],
};

function normalizeName(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// ---- CSV (quoted fields, CRLF, BOM) ----
function parseCSVRows(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  const src = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((v) => String(v).trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => String(v).trim() !== '')) rows.push(row);
  return rows;
}

// ---- XLSX (zip + sheet XML) ----
function unzipEntries(buffer) {
  // Find End Of Central Directory
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 22 - 65536; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('invalid xlsx file');
  const count = buffer.readUInt16LE(eocd + 10);
  if (count > MAX_ZIP_ENTRIES) throw new Error('xlsx file mein bohat zyada entries hain');
  let off = buffer.readUInt32LE(eocd + 16);
  const entries = {};
  let totalUncompressed = 0;
  for (let n = 0; n < count; n++) {
    if (off + 46 > buffer.length || buffer.readUInt32LE(off) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(off + 10);
    const compSize = buffer.readUInt32LE(off + 20);
    const uncompSize = buffer.readUInt32LE(off + 24);
    // Zip-bomb guards: reject on declared sizes BEFORE inflating anything.
    if (uncompSize > MAX_ENTRY_BYTES) throw new Error('xlsx entry bohat bari hai (expanded size limit)');
    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) throw new Error('xlsx expanded size limit se zyada hai');
    if (compSize > 0 && uncompSize / compSize > MAX_COMPRESSION_RATIO) throw new Error('xlsx compression ratio bohat zyada hai');
    const nameLen = buffer.readUInt16LE(off + 28);
    const extraLen = buffer.readUInt16LE(off + 30);
    const commentLen = buffer.readUInt16LE(off + 32);
    const localOff = buffer.readUInt32LE(off + 42);
    const name = buffer.toString('utf8', off + 46, off + 46 + nameLen);
    const lNameLen = buffer.readUInt16LE(localOff + 26);
    const lExtraLen = buffer.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const comp = buffer.subarray(dataStart, dataStart + compSize);
    if (method === 0) entries[name] = Buffer.from(comp);
    else if (method === 8) entries[name] = zlib.inflateRawSync(comp, { maxOutputLength: MAX_ENTRY_BYTES });
    if (entries[name] && entries[name].length > MAX_ENTRY_BYTES) throw new Error('xlsx entry bohat bari hai (expanded size limit)');
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function xmlUnescape(s) {
  return String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}

function parseXLSXRows(buffer) {
  const entries = unzipEntries(buffer);
  const shared = [];
  if (entries['xl/sharedStrings.xml']) {
    const xml = entries['xl/sharedStrings.xml'].toString('utf8');
    for (const si of xml.match(/<si>[\s\S]*?<\/si>/g) || []) {
      shared.push([...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => xmlUnescape(m[1])).join(''));
    }
  }
  const sheetName = Object.keys(entries).find((k) => /^xl\/worksheets\/sheet1\.xml$/.test(k))
    || Object.keys(entries).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k));
  if (!sheetName) throw new Error('xlsx sheet not found');
  const xml = entries[sheetName].toString('utf8');
  const rows = [];
  for (const rowXml of xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) || []) {
    const cells = {};
    let maxCol = -1;
    for (const m of rowXml.matchAll(/<c\s+([^>]*)>([\s\S]*?)<\/c>|<c\s+([^>]*)\/>/g)) {
      const attrs = m[1] || m[3] || '';
      const inner = m[2] || '';
      const ref = (attrs.match(/r="([A-Z]+)\d+"/) || [])[1] || '';
      let col = 0;
      for (const ch of ref) col = col * 26 + (ch.charCodeAt(0) - 64);
      col -= 1;
      if (col < 0) col = maxCol + 1;
      const type = (attrs.match(/t="([^"]+)"/) || [])[1] || '';
      let value = '';
      if (type === 's') {
        const idx = Number((inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1]);
        value = shared[idx] ?? '';
      } else if (type === 'inlineStr') {
        value = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => xmlUnescape(x[1])).join('');
      } else {
        value = xmlUnescape((inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || '');
      }
      cells[col] = value;
      if (col > maxCol) maxCol = col;
    }
    const row = Array.from({ length: maxCol + 1 }, (_, i) => cells[i] ?? '');
    if (row.some((v) => String(v).trim() !== '')) rows.push(row);
  }
  return rows;
}

// ---- Row mapping + validation ----
function mapHeader(headerRow) {
  const map = {};
  (headerRow || []).forEach((h, i) => {
    const key = normalizeName(h);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(key) && map[field] === undefined) map[field] = i;
    }
  });
  return map;
}

function parsePrice(raw) {
  const s = String(raw ?? '').trim().replace(/^(rs\.?|pkr)\s*/i, '').replace(/,/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// rows: array-of-arrays incl. header. existingNames: Set of normalized names already in DB.
function validateProductRows(rows, existingNames = new Set()) {
  const result = { valid: [], errors: [], duplicates: [], total: 0 };
  if (!rows || rows.length === 0) {
    result.errors.push({ row: 0, error: 'file khaali hai (empty file)' });
    return result;
  }
  const map = mapHeader(rows[0]);
  if (map.name === undefined || map.price === undefined) {
    result.errors.push({ row: 1, error: 'header mein "Product Name" aur "Price" columns lazmi hain' });
    return result;
  }
  const dataRows = rows.slice(1);
  result.total = dataRows.length;
  if (dataRows.length > MAX_ROWS) {
    result.errors.push({ row: 0, error: `bohat zyada rows hain, zyada se zyada ${MAX_ROWS} allowed hain` });
    return result;
  }
  const seenInFile = new Set();
  dataRows.forEach((r, idx) => {
    const rowNo = idx + 2;
    const get = (f) => (map[f] === undefined ? '' : String(r[map[f]] ?? '').trim());
    const name = get('name');
    if (!name) { result.errors.push({ row: rowNo, error: 'Product Name khaali hai' }); return; }
    const price = parsePrice(get('price'));
    if (price === null) { result.errors.push({ row: rowNo, name, error: `Price ghalat hai: "${get('price')}"` }); return; }
    const stockRaw = get('stock');
    const stock = stockRaw === '' ? 0 : Number(stockRaw.replace(/,/g, ''));
    if (!Number.isFinite(stock) || stock < 0) {
      result.errors.push({ row: rowNo, name, error: `Stock ghalat hai: "${stockRaw}"` }); return;
    }
    const imageUrl = get('imageUrl');
    if (imageUrl && !/^https?:\/\//i.test(imageUrl)) {
      result.errors.push({ row: rowNo, name, error: 'Product Image URL http/https se shuru hona chahiye' }); return;
    }
    const key = normalizeName(name);
    if (seenInFile.has(key) || existingNames.has(key)) {
      result.duplicates.push({ row: rowNo, name, error: 'duplicate product (pehle se maujood hai, skip hoga)' });
      return;
    }
    seenInFile.add(key);
    result.valid.push({
      row: rowNo, name, price,
      description: get('description'), category: get('category'),
      keywords: get('category'), stock: Math.floor(stock), imageUrl,
    });
  });
  return result;
}

function parseProductFile(buffer, filename) {
  if (!buffer || buffer.length === 0) throw new Error('file khaali hai (empty file)');
  if (buffer.length > MAX_FILE_BYTES) throw new Error('file bohat bari hai, zyada se zyada 2 MB allowed hai');
  const name = String(filename || '').toLowerCase();
  if (name.endsWith('.csv')) return parseCSVRows(buffer.toString('utf8'));
  if (name.endsWith('.xlsx')) return parseXLSXRows(buffer);
  throw new Error('sirf .csv ya .xlsx file allowed hai');
}

module.exports = {
  MAX_ROWS, MAX_FILE_BYTES, MAX_UNCOMPRESSED_BYTES, MAX_ENTRY_BYTES, MAX_COMPRESSION_RATIO, TEMPLATE_COLUMNS, TEMPLATE_CSV,
  normalizeName, parseCSVRows, parseXLSXRows, parseProductFile, validateProductRows,
};
