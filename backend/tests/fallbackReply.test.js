const test = require('node:test');
const assert = require('node:assert');
const { fallbackReply } = require('../utils/fallbackReply');

test('Roman Urdu product price -> clarifying question, no invented price', () => {
  const r = fallbackReply('Kya aap mujhe product ki price bata sakte hain?');
  assert.match(r, /kis product/);
  assert.doesNotMatch(r, /Rs\.?\s?\d/);
});

test('Roman Urdu order status -> asks order number', () => {
  const r = fallbackReply('Assalam o Alaikum, mujhe apne order ki status maloom karni hai.');
  assert.match(r, /order number/);
  assert.match(r, /WA-/);
});

test('delivery charges -> asks city, never invents amount', () => {
  const r = fallbackReply('Meri behen aap se pooch rahi hain ke delivery charges kitne hain?');
  assert.match(r, /shehar/);
  assert.doesNotMatch(r, /Rs\.?\s?\d/);
});

test('Baji request acknowledged in Roman Urdu', () => {
  const r = fallbackReply('Mera naam Ali hai. Kya aap mujhe Baji keh kar bula sakte hain?');
  assert.match(r, /^Ji Baji/);
});

test('unknown Roman Urdu -> Roman Urdu generic, no unprompted Baji', () => {
  const r = fallbackReply('Agar customer aap se aisa sawal poochay jo FAQ mein mojood nahi, to aap kya karenge?');
  assert.match(r, /Shukriya/);
  assert.doesNotMatch(r, /Baji/);
});

test('English stays English', () => {
  const r = fallbackReply('What are your delivery charges?');
  assert.match(r, /city/);
  assert.doesNotMatch(r, /Rs\.?\s?\d/);
  assert.strictEqual(
    fallbackReply('Hello, I need some information.'),
    'Thanks for your message. Our team will get back to you shortly.'
  );
});
