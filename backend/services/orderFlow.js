// Order Booking + Order Agent adapter (Nasir, 2026-12-11 / 2026-12-16):
// loads chat state + the seller's products, runs the pure orderAgent
// state machine, persists state, and saves the confirmed order.
// Returns a reply string, { reply, order } on a saved order,
// { reply, escalate } when the seller must decide, or null when this
// message is not order-related.
const Chat = require('../models/Chat');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { transition, parseOrderIntent } = require('./orderAgent');

function isOrderIntent(text) {
  return parseOrderIntent(text).intent;
}

async function setState(userId, contactId, orderState) {
  await Chat.updateOne({ userId, contactId }, { $set: { orderState } }, { upsert: true });
}

async function handleOrderFlow({ userId, contactId, text }) {
  const chat = await Chat.findOne({ userId, contactId }).lean();
  const state = chat?.orderState || null;

  let products = [];
  try {
    products = await Product.find({ userId }).limit(500).lean();
  } catch {
    products = []; // no product list -> free-text product, no price invented
  }

  const result = transition(state, text, { products });
  if (!result) return null;

  await setState(userId, contactId, { ...result.state, updatedAt: new Date() });

  if (result.action === 'save_order') {
    const order = await Order.create({ userId, contactId, ...result.order });
    return { reply: result.reply, order };
  }
  if (result.action === 'escalate') {
    return { reply: result.reply, escalate: result.escalateReason };
  }
  return result.reply;
}

module.exports = { handleOrderFlow, isOrderIntent };
