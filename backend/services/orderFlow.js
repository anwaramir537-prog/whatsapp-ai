// Order Booking + Order Agent adapter (Nasir, 2026-12-11 / 2026-12-16):
// loads chat state + the seller's products, runs the pure orderAgent
// state machine, persists state, and saves the confirmed order.
// Returns a reply string, { reply, order } on a saved order,
// { reply, escalate } when the seller must decide, or null when this
// message is not order-related.
const Chat = require('../models/Chat');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Settings = require('../models/Settings');
const AgentEscalation = require('../models/AgentEscalation');
const FAQ = require('../models/FAQ');
const { transition, parseOrderIntent, needsEscalation } = require('./orderAgent');
const { findMediaForMessage } = require('./productMedia');
const { isValidCustomerName } = require('../utils/customerName');

function isOrderIntent(text) {
  return parseOrderIntent(text).intent;
}

async function setState(userId, contactId, orderState, productContext) {
  const $set = { orderState };
  // undefined = context waisa hi rakho; null = saaf karo (order
  // complete/cancel); object = naya context save karo.
  if (productContext !== undefined) $set.productContext = productContext;
  await Chat.updateOne({ userId, contactId }, { $set }, { upsert: true });
}

async function recordEscalation(userId, contactId, reason) {
  try { await AgentEscalation.create({ userId, contactId, reason: String(reason || '').slice(0, 500) }); } catch {}
}

async function handleOrderFlow({ userId, contactId, text, senderPhone = '', ownPhone = '' }) {
  const chat = await Chat.findOne({ userId, contactId }).lean();
  const state = chat?.orderState || null;
  const active = state && state.step && state.step !== 'done';

  // Dashboard Agent tab ON/OFF (2026-12-17): OFF ho to order agent order
  // nahi leta, customer ko seller se rabte ka polite jawab milta hai.
  // FAQ/smart reply phir bhi chalta hai (order se alag message = null).
  let agentEnabled = true;
  try {
    const s = await Settings.findOne({ userId }).select('agentEnabled').lean();
    if (s && s.agentEnabled === false) agentEnabled = false;
  } catch {}
  if (!agentEnabled) {
    if (active || isOrderIntent(text) || needsEscalation(text)) {
      return 'Shukriya! Order ke liye hamari team khud aap se rabta karegi. Meharbani karke apna naam aur product likh dein, team jald jawab degi.';
    }
    return null;
  }

  let products = [];
  try {
    products = await Product.find({ userId }).limit(500).lean();
  } catch {
    products = []; // khaali list -> orderAgent escalate karega, summary/order kabhi nahi
  }

  // Service flow ke demo/advance daway sirf seller ki apni FAQ se.
  let faqText = '';
  try {
    const faqs = await FAQ.find({ userId }).select('question answer').limit(500).lean();
    faqText = faqs.map((f) => `${f.question || ''} ${f.answer || ''}`).join(' ');
  } catch {}
  const transitionArgs = { products, productContext: chat?.productContext || null, faqText, senderPhone, ownPhone };
  let result = transition(state, text, transitionArgs);
  if (!result) return null;

  // Welcome capture already stored the customer's personal name. Seed it
  // into the order state so physical orders do not ask the name a second
  // time, and service orders can proceed past the optional business/name
  // field without confusing the customer identity with an invented value.
  const savedCustomerName = isValidCustomerName(chat?.customerName) ? chat.customerName : '';
  if (result.state && savedCustomerName && result.action !== 'media_request') {
    result.state = { ...result.state, name: result.state.name || savedCustomerName };
    if (result.state.step === 'business' && !result.state.businessName) {
      const advanced = transition(result.state, savedCustomerName, transitionArgs);
      if (advanced) result = advanced;
    } else if (result.state.step === 'name') {
      const advanced = transition(result.state, savedCustomerName, transitionArgs);
      if (advanced) result = advanced;
    }
  }

  // Demo/picture maang: poster mile to media + resume caption, na mile
  // to saaf text + resume. Order state waisi ki waisi (field capture
  // media maang se kabhi nahi bharta).
  if (result.action === 'media_request') {
    if (result.state) await setState(userId, contactId, { ...result.state, updatedAt: new Date() }, result.productContext);
    try {
      const media = await findMediaForMessage(userId, text, result.mediaProduct || '');
      if (media) {
        const caption = `${media.caption || media.name}${result.resume ? '\n' + result.resume : ''}`;
        return { reply: caption, media };
      }
    } catch {}
    return result.reply;
  }

  if (result.action === 'save_order') {
    const { parkedOrderId, ...orderData } = result.order;
    let order;
    if (parkedOrderId) {
      // Parked pending_contact order hi mukammal karo, duplicate na banao.
      order = await Order.findOneAndUpdate(
        { _id: parkedOrderId, userId },
        { $set: { ...orderData, status: 'new' } },
        { new: true }
      ).lean();
      if (!order) order = await Order.create({ userId, contactId, ...orderData });
    } else {
      // Idempotency (2026-12-18): wohi customer + wohi tafseel dobara
      // confirm ho to naya order/number nahi, purana hi wapas.
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const existing = await Order.findOne({
        userId, contactId, product: orderData.product, quantity: orderData.quantity,
        phone: orderData.phone, customerName: orderData.customerName, address: orderData.address,
        status: { $in: ['new', 'confirmed'] }, createdAt: { $gte: since },
      }).lean();
      if (existing) {
        await setState(userId, contactId, { step: 'done', lastOrderNumber: existing.orderNumber, lastProduct: existing.product, updatedAt: new Date() }, null);
        return { reply: `Ji, aap ka order pehle hi confirm hai. Order number: ${existing.orderNumber}. Hamari team jald rabta karegi. Shukriya!`, order: existing, duplicate: true };
      }
      order = await Order.create({ userId, contactId, ...orderData });
    }
    await setState(userId, contactId, { ...result.state, updatedAt: new Date() }, result.productContext);
    return { reply: result.reply, order };
  }

  if (result.action === 'park_order') {
    // Number/naam/address na mila: pending_contact park, seller alert.
    if (state && state.parkedOrderId) {
      await setState(userId, contactId, { ...result.state, parkedOrderId: state.parkedOrderId, updatedAt: new Date() }, result.productContext);
      return { reply: result.reply, escalate: result.escalateReason };
    }
    const parked = await Order.create({ userId, contactId, ...result.order });
    await setState(userId, contactId, { ...result.state, parkedOrderId: String(parked._id), updatedAt: new Date() }, result.productContext);
    await recordEscalation(userId, contactId, result.escalateReason);
    return { reply: result.reply, escalate: result.escalateReason };
  }

  await setState(userId, contactId, { ...result.state, updatedAt: new Date() }, result.productContext);

  if (result.action === 'escalate') {
    await recordEscalation(userId, contactId, result.escalateReason);
    return { reply: result.reply, escalate: result.escalateReason };
  }
  return result.reply;
}

module.exports = { handleOrderFlow, isOrderIntent };
