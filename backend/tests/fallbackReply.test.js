const test = require('node:test');
const assert = require('node:assert');
const { fallbackReply } = require('../utils/fallbackReply');

test('Roman Urdu product price -> clarifying question, no invented price', () => {
  const r = fallbackReply('Kya aap mujhe product ki price bata sakte hain?');
  assert.match(r, /konsay product/i);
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
    'Thanks for messaging! Let me confirm this and get back to you shortly 🙏'
  );
});

const { isRomanUrdu } = require('../utils/fallbackReply');

test('spelling variants mara/kaya/ha detected as Roman Urdu', () => {
  assert.strictEqual(isRomanUrdu('Mara name Abdul rauf ha'), true);
  assert.strictEqual(isRomanUrdu('Mara name kaya ha'), true);
  assert.strictEqual(isRomanUrdu('bhai kitny paise hain, batao'), true);
  assert.strictEqual(isRomanUrdu('mujy product chahye'), true);
});

test('pure English stays English despite variant list', () => {
  assert.strictEqual(isRomanUrdu('Hello, I need some information.'), false);
  assert.strictEqual(isRomanUrdu('What is the main product price?'), false);
  assert.strictEqual(
    fallbackReply('Please share your catalogue.'),
    'Thanks for messaging! Let me confirm this and get back to you shortly 🙏'
  );
});

test("Nasir's exact messages: introduction ack + name recall from history", () => {
  const intro = fallbackReply('Mara name Abdul rauf ha');
  assert.match(intro, /Khush aamdeed, Abdul Rauf!/);
  const history = [
    { role: 'user', text: 'Mara name Abdul rauf ha' },
    { role: 'assistant', text: intro },
  ];
  assert.strictEqual(
    fallbackReply('Mara name kaya ha', history),
    'Ji, aap ka naam Abdul Rauf hai.'
  );
});

test('name recall: standard Roman Urdu and English', () => {
  const urduHistory = [{ role: 'user', text: 'Mera naam Ali hai' }];
  assert.strictEqual(
    fallbackReply('Mera naam kya hai?', urduHistory),
    'Ji, aap ka naam Ali hai.'
  );
  const englishHistory = [{ role: 'user', text: 'My name is Sarah' }];
  assert.strictEqual(
    fallbackReply('What is my name?', englishHistory),
    'Your name is Sarah.'
  );
  assert.match(fallbackReply('My name is Sarah'), /Welcome, Sarah!/);
});

test('name question without history asks instead of inventing', () => {
  assert.match(fallbackReply('Mara name kaya ha'), /naam nahi bataya/);
  assert.match(fallbackReply('What is my name?'), /haven't told me/);
});

test('assistant echo in history is not trusted as introduction', () => {
  const history = [{ role: 'assistant', text: 'Mera naam Bot hai' }];
  assert.match(fallbackReply('Mera naam kya hai?', history), /naam nahi bataya/);
});

test('introduction with another intent keeps intent reply (Baji/price first)', () => {
  assert.match(
    fallbackReply('Mera naam Ali hai. Kya aap mujhe Baji keh kar bula sakte hain?'),
    /^Ji Baji/
  );
  assert.match(
    fallbackReply('Mara name Ali ha, product ki price batao'),
    /konsay product/i
  );
});
