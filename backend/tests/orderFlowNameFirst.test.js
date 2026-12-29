// Adapter-level integration: persisted welcome name is carried into the
// actual order state machine; service orders do not ask for name twice.
const assert = require('node:assert/strict');
const Module = require('module');
const originalLoad = Module._load;

const PRODUCTS = [
  { _id: 'p1', name: 'Online Shop / E-commerce Website', price: 14999, category: 'website service' },
  { _id: 'p2', name: 'Mobile Shop Website', price: 7999, category: 'website service' },
];
const chat = { customerName: 'Wahab', orderState: null, productContext: null };
const Chat = {
  findOne: () => ({ lean: async () => ({ ...chat }) }),
  updateOne: async (_q, update) => { Object.assign(chat, update.$set || {}); },
};
const Product = { find: () => ({ limit: () => ({ lean: async () => PRODUCTS }) }) };
const Settings = { findOne: () => ({ select: () => ({ lean: async () => ({ agentEnabled: true }) }) }) };
const FAQ = { find: () => ({ select: () => ({ limit: () => ({ lean: async () => [] }) }) }) };
const ProductMedia = {
  find: () => ({ select: () => ({ lean: async () => [] }) }),
  findById: () => ({ lean: async () => null }),
};
Module._load = function (request, ...rest) {
  if (request.endsWith('/models/Chat')) return Chat;
  if (request.endsWith('/models/Product')) return Product;
  if (request.endsWith('/models/Settings')) return Settings;
  if (request.endsWith('/models/FAQ')) return FAQ;
  if (request.endsWith('/models/Order')) return { create: async (x) => x, findOne: () => ({ lean: async () => null }) };
  if (request.endsWith('/models/AgentEscalation')) return { create: async () => ({}) };
  if (request.endsWith('/models/ProductMedia')) return ProductMedia;
  return originalLoad.call(this, request, ...rest);
};

const { handleOrderFlow } = require('../services/orderFlow');

(async () => {
  const first = await handleOrderFlow({ userId: 'seller-1', contactId: 'customer-1', text: 'Mujhe shop ke liye website banani hai', senderPhone: '03350599238' });
  assert.match(first, /Online Shop.*Mobile Shop/);
  assert.equal(chat.orderState.step, 'product');
  assert.equal(chat.orderState.name, 'Wahab', 'welcome-captured name is persisted through ambiguity');

  const second = await handleOrderFlow({ userId: 'seller-1', contactId: 'customer-1', text: 'Online shop', senderPhone: '03350599238' });
  assert.equal(chat.orderState.step, 'confirm');
  assert.match(second, /Rs\. 14,999/);
  assert.match(second, /Naam\/Business: Wahab/);
  assert.doesNotMatch(second, /quantity|parcel|delivery address/i);

  const demo = await handleOrderFlow({ userId: 'seller-1', contactId: 'customer-1', text: 'Website ke liye demo de de', senderPhone: '03350599238' });
  assert.match(demo, /matching picture.*available nahi/i);
  assert.match(demo, /kis product ya service ki picture/i);
  assert.match(demo, /haan/i, 'confirmation prompt is resumed after the media fallback');
  console.log('3 PASS, 0 FAIL');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
