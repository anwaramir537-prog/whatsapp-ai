// 2026-12-31 21:05 PKT: healthz media result 'sent' College poster,
// Nasir: "Yar poster Nahin aya". Payload validate + delivery diag.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const orig = Module._load;
Module._load = function (r, ...a) { if (r.includes('models/')) return {}; return orig.call(this, r, ...a); };
let pass = 0;
const ok = (name, cond) => { assert(cond, name); pass++; console.log('PASS', name); };
const { detectMediaType, withBuffer } = require('../services/productMedia');

const jpeg = Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]), Buffer.alloc(1000, 7), Buffer.from([0xff,0xd9])]);
const png = Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(100, 1)]);
ok('jpeg magic', detectMediaType(jpeg).mimetype === 'image/jpeg');
ok('png magic', detectMediaType(png).mimetype === 'image/png');
ok('garbage null', detectMediaType(Buffer.alloc(100, 3)) === null);

// BSON Binary jaisa object: buffer capacity asal lambai se zyada
const bin = { buffer: Buffer.concat([jpeg, Buffer.alloc(500, 9)]), length: () => jpeg.length, position: jpeg.length };
const item = withBuffer({ name: 'College / School Website', kind: 'image', mimetype: 'image/png', data: bin });
ok('binary sliced to length', item.data.length === jpeg.length && item.data.equals(jpeg));
ok('mimetype corrected from magic', item.mimetype === 'image/jpeg' && item.magic === 'jpeg' && item.bytes === jpeg.length);
ok('corrupt data rejected', withBuffer({ name: 'x', kind: 'image', mimetype: 'image/jpeg', data: Buffer.alloc(200, 3) }) === null);

const wa = fs.readFileSync(path.join(__dirname, '../services/whatsappBaileys.js'), 'utf8');
ok('send result message id checked', wa.includes("media send returned no message id"));
ok('receipt tracking', wa.includes('noteMediaReceipt') && wa.includes('lastMediaReceiptStatus'));
ok('lid to pn retry', wa.includes('lastMediaRetriedTo') && wa.includes("jidType(from) === 'lid'"));
ok('diag payload fields', wa.includes('lastMediaBytes') && wa.includes('lastMediaMagic') && wa.includes('lastMediaJidType'));
ok('both send sites tracked', (wa.match(/await sendMediaTracked\(sock/g) || []).length === 2);
console.log(`\n${pass} PASS`);
