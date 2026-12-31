// 2026-12-31 21:13 PKT: PR #90 ke baad bhi poster nahi mila.
// Healthz: College poster 586798 bytes image/webp, receiptStatus 2
// (SERVER_ACK, delivery nahi), retriedTo pn. Text deliver hota hai,
// media nahi. Fix: webp/png/gif -> jpeg, delivery ack >=3 lazmi,
// PN retry, document fallback, phir honest sorry (throw).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let pass = 0;
const ok = (name, cond) => { assert(cond, name); pass++; console.log('PASS', name); };
const wa = fs.readFileSync(path.join(__dirname, '../services/whatsappBaileys.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));

ok('sharp dependency declared', !!pkg.dependencies.sharp);
ok('non-jpeg image converted to jpeg', wa.includes("require('sharp')") && wa.includes(".jpeg({ quality: 85 })"));
ok('webp image payload never sent as-is', wa.includes('prepareImagePayload') && !wa.includes("{ image: media.data, mimetype: media.mimetype"));
ok('conversion failure document fallback', wa.includes('document fallback') && wa.includes('fileName'));
ok('receipt label distinguishes server vs delivery ack', wa.includes("'server-ack'") && wa.includes("'delivery-ack'") && wa.includes('lastMediaReceiptLabel'));
ok('delivery only status >=3', wa.includes('Number(status) >= 3') && wa.includes('waitDeliveryAck'));
ok('pn retry attempt', wa.includes("label: 'pn'") && wa.includes("lastMediaRetriedTo = 'pn'"));
ok('document last attempt', wa.includes("label: 'document'"));
ok('no delivery ack throws for honest sorry', wa.includes('media delivery ack not received'));
ok('diag conversion + attempts fields', wa.includes('lastMediaConvertedFrom') && wa.includes('lastMediaOutBytes') && wa.includes('lastMediaAttempts') && wa.includes('lastMediaDelivery'));
ok('both send sites tracked', (wa.match(/await sendMediaTracked\(sock/g) || []).length === 2);
console.log(`\n${pass} PASS`);
