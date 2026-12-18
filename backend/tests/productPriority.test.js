// Product vs FAQ priority (2026-12-18 live bug): "kala suit bajo" par
// bot ne kaha "hamare paas suit ya kapron ka kaam nahi hai", halanke
// Kale Suit Products list mein tha. Product maang pehle, FAQ/AI baad mein.
const test = require('node:test');
const assert = require('node:assert');
const { parseOrderIntent } = require('../services/orderAgent');
const { matchProductScored } = require('../utils/productMatch');
const { buildAIPrompt, buildSmartPrompt } = require('../utils/prompt');

const PRODUCTS = [
  { name: 'Kale Suit', price: 4500, stock: 20 },
  { name: 'Safed Shalwar Kameez', price: 3200, stock: 25 },
];

test('kala suit bajo: order intent + Kale Suit match Rs.4500', () => {
  const parsed = parseOrderIntent('kala suit bajo');
  assert.equal(parsed.intent, true);
  const matched = matchProductScored('kala suit bajo', PRODUCTS);
  assert.equal(matched.product.name, 'Kale Suit');
  assert.equal(matched.product.price, 4500);
  assert.ok(matched.score >= 4);
});

test('bhejo/bhejdo variants bhi product intent hain', () => {
  for (const t of ['black suit bhejo', 'kala suit bhejdo', 'suit bhej dein']) {
    assert.equal(parseOrderIntent(t).intent, true, t);
  }
});

test('AI prompt mein products list + inkaar mana hai', () => {
  for (const prompt of [
    buildAIPrompt({ userMessage: 'kala suit bajo', faqItems: [{ question: 'Wrap AI kya hai?', answer: 'WhatsApp agent hai.' }], products: PRODUCTS }),
    buildSmartPrompt({ userMessage: 'kala suit bajo', faqItems: [{ question: 'Wrap AI kya hai?', answer: 'WhatsApp agent hai.' }], products: PRODUCTS }),
  ]) {
    assert.match(prompt, /Kale Suit — Rs\. 4500 \(available\)/);
    assert.match(prompt, /KABHI inkaar mat karo/);
  }
});

test('products khaali hon to prompt mein jhooti list nahi', () => {
  const prompt = buildAIPrompt({ userMessage: 'salam', faqItems: [], products: [] });
  assert.doesNotMatch(prompt, /SELLER PRODUCTS/);
});
