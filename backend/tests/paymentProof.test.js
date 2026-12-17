// Payment Screenshot Check tests — run: node --test backend/tests/paymentProof.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hasPaymentWords, isPaymentProofIntent, parseAmount, parseVisionResult,
  ackReply, sellerAlertReason,
} = require('../services/paymentProof');

test('intent: caption mein payment ka zikr -> proof', () => {
  assert.equal(isPaymentProofIntent({ caption: 'JazzCash kar diya hai' }).intent, true);
  assert.equal(isPaymentProofIntent({ caption: 'SadaPay se payment bhej di' }).intent, true);
  assert.equal(isPaymentProofIntent({ caption: 'paid, screenshot bhej raha hun' }).intent, true);
  assert.equal(isPaymentProofIntent({ caption: 'easypaisa transfer kar diya' }).intent, true);
});

test('intent: haal ki baat-cheet mein payment -> bina caption bhi proof', () => {
  const r = isPaymentProofIntent({ caption: '', recentTexts: ['payment kis number par karun?', 'theek hai bhejta hun'] });
  assert.equal(r.intent, true);
  assert.equal(r.reason, 'context');
});

test('intent: order flow ke doran/baad bina caption image -> proof', () => {
  assert.equal(isPaymentProofIntent({ caption: '', hasActiveOrder: true }).intent, true);
  assert.equal(isPaymentProofIntent({ caption: '', hasRecentOrder: true }).intent, true);
  assert.equal(isPaymentProofIntent({ caption: 'ye lein', hasRecentOrder: true }).intent, true);
});

test('intent: aam tasveer proof nahi banti (purana flow)', () => {
  assert.equal(isPaymentProofIntent({ caption: '' }).intent, false);
  assert.equal(isPaymentProofIntent({ caption: 'Assalam o alaikum' }).intent, false);
  assert.equal(isPaymentProofIntent({ caption: 'ye wala suit hai?', recentTexts: ['suit ki price?'] }).intent, false);
});

test('intent: product/price sawal wali caption order ke doran bhi proof nahi', () => {
  assert.equal(isPaymentProofIntent({ caption: 'is ki price kya hai?', hasActiveOrder: true }).intent, false);
  assert.equal(isPaymentProofIntent({ caption: 'ye wala color available hai?', hasRecentOrder: true }).intent, false);
});

test('hasPaymentWords: aam baat payment nahi', () => {
  assert.equal(hasPaymentWords('suit bhej do'), false);
  assert.equal(hasPaymentWords('payment kar di'), true);
});

test('parseAmount: Rs/PKR/comma formats', () => {
  assert.equal(parseAmount('Rs. 2,500 bhej diye'), 2500);
  assert.equal(parseAmount('2500 rupees payment kar di'), 2500);
  assert.equal(parseAmount('PKR 999'), 999);
  assert.equal(parseAmount('2,500/- bhej diya'), 2500);
  assert.equal(parseAmount('amount 1,250.50 rs'), 1250.5);
});

test('parseAmount: phone/order number amount nahi banta', () => {
  assert.equal(parseAmount('mera number 03001234567 hai'), null);
  assert.equal(parseAmount('order WA-123456 ka screenshot'), null);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('koi amount nahi likha'), null);
  assert.equal(parseAmount('Rs. 0'), null);
});

test('parseVisionResult: saaf JSON', () => {
  const r = parseVisionResult('{"isPaymentScreenshot": true, "amount": 2500, "senderName": "Ali Raza"}');
  assert.equal(r.amountDetected, 2500);
  assert.equal(r.senderNameDetected, 'Ali Raza');
  assert.equal(r.isPaymentScreenshot, true);
});

test('parseVisionResult: code fence + string amount', () => {
  const r = parseVisionResult('```json\n{"amount": "2,500", "senderName": "Fatima"}\n```');
  assert.equal(r.amountDetected, 2500);
  assert.equal(r.senderNameDetected, 'Fatima');
});

test('parseVisionResult: garbar jawab par null, crash nahi', () => {
  for (const bad of [null, '', 'amount parha nahi gaya', '{"amount": }', '{"amount": null, "senderName": "unknown"}', '{"amount": -5}', '{"amount": 999999999}']) {
    const r = parseVisionResult(bad);
    assert.equal(r.amountDetected, null, JSON.stringify(bad));
  }
  assert.equal(parseVisionResult('{"amount": null, "senderName": "unknown"}').senderNameDetected, null);
});

test('ack: shukriya + team confirm karegi, payment confirm ka dawa nahi', () => {
  const ack = ackReply();
  assert.match(ack, /shukriya/i);
  assert.match(ack, /screenshot mil gaya/);
  assert.doesNotMatch(ack, /payment confirm ho gayi|paid ho gaya/i);
});

test('seller alert: vision amount ke saath, bot confirm nahi karta', () => {
  const r = sellerAlertReason({ amountDetected: 2500, amountSource: 'vision', senderNameDetected: 'Ali Raza', orderNumber: 'WA-ABC123' });
  assert.match(r, /Rs\. 2,500/);
  assert.match(r, /Ali Raza/);
  assert.match(r, /WA-ABC123/);
  assert.match(r, /bot ne payment confirm nahi ki/);
});

test('seller alert: amount na parha jaye to saaf likha jata hai', () => {
  const r = sellerAlertReason({ amountDetected: null, amountSource: null, orderNumber: '' });
  assert.match(r, /amount parha nahi gaya, screenshot check karein/);
});

test('seller alert: caption wala amount customer ka likha bataya jata hai', () => {
  const r = sellerAlertReason({ amountDetected: 999, amountSource: 'caption' });
  assert.match(r, /caption mein Rs\. 999 likha hai/);
  assert.match(r, /screenshot se amount parha nahi gaya, screenshot check karein/);
});
