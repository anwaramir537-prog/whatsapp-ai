// Human Handover + Order Tracking + Smart Product Search / Live Stock
// (Nasir, 2026-12-11, priority features from his roadmap).
const Chat = require('../models/Chat');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { matchProductScored } = require('../utils/productMatch');
const { isBotEcho, extractQuantity } = require('./orderAgent');
const { rememberProduct } = require('./productContext');
const { STATUS_URDU, extractOrderNumber } = require('../utils/orderTracking');

const HANDOVER = /\b(insan se baat|human|owner se baat|malik se baat|agent se baat|call karein|call karo|banday se baat|real person)\b/i;
const RESUME_BOT = /\b(bot se baat|ai se baat|bot on|ai on)\b/i;
const TRACKING = /\b(mera order|order status|order kahan|parcel kahan|delivery kab|order kab|tracking)\b/i;
const CATALOG = /\b(catalog|catalogue|menu|products dikhayein|product list|sari products|kya kya hai|items dikhayein)\b/i;
const STOCK_Q = /\b(available hai|stock hai|mil jayega|mil jaye ga|hai kya|available)\b/i;


// Returns { reply, handover? } or null when not handled here.
async function handleCustomerCare({ userId, contactId, text }) {
  // Bot ki apni bheji baat forward ho to product search/order kabhi
  // nahi — orderFlow isay sambhale ga (graceful jawab).
  if (isBotEcho(text)) return null;
  const chat = await Chat.findOne({ userId, contactId }).lean();
  const pausedUntil = chat?.humanHandoverUntil ? new Date(chat.humanHandoverUntil).getTime() : 0;

  if (RESUME_BOT.test(text) && pausedUntil > Date.now()) {
    await Chat.updateOne({ userId, contactId }, { $set: { humanHandoverUntil: null } }, { upsert: true });
    return { reply: 'Ji bilkul, main hazir hun. Batayein, main aap ki kya madad kar sakta hun?' };
  }
  if (pausedUntil > Date.now()) {
    // Human is handling this chat; bot stays silent.
    return { silent: true };
  }
  if (HANDOVER.test(text)) {
    await Chat.updateOne(
      { userId, contactId },
      { $set: { humanHandoverUntil: new Date(Date.now() + 2 * 60 * 60 * 1000) } },
      { upsert: true }
    );
    return {
      reply: 'Bilkul, main aap ko hamari team se connect kar raha hun. Meharbani karke thora intezar karein, team ka banda jald jawab dega. Shukriya!',
      handover: true,
    };
  }

  if (TRACKING.test(text)) {
    const wanted = extractOrderNumber(text);
    // Number diya hai to sirf wohi order, isi customer ka — kisi aur
    // ka number ho ya ghalat ho, doosra order leak nahi hoga.
    const order = wanted
      ? await Order.findOne({ userId, contactId, orderNumber: wanted }).lean()
      : await Order.findOne({ userId, contactId }).sort({ createdAt: -1 }).lean();
    if (!order) {
      return {
        reply: wanted
          ? `Maazrat, order number ${wanted} hamaray record mein nahi mila. Meharbani karke number dobara check karke likh dein, masalan WA-123456.`
          : 'Aap ka koi order hamaray paas record mein nahi mila. Agar aap order karna chahen to "order karna hai" likh dein.',
      };
    }
    const num = order.orderNumber ? ` ${order.orderNumber}` : '';
    return { reply: `Aap ke order${num} (${order.product}${order.quantity > 1 ? ` x ${order.quantity}` : ''}) ki halat ye hai: ${STATUS_URDU[order.status] || order.status}. Shukriya!` };
  }

  // Active order chal raha ho to product-search beech mein na aye —
  // warna bot price dobara bata kar order bhool jata hai (2026-12-18
  // loop: black suit -> price -> order karna hai -> price -> ...).
  // Order flow hi us message ko sambhale ga.
  const orderActive = chat?.orderState?.step &&
    !['done', 'escalated'].includes(chat.orderState.step);
  if (orderActive) return null;
  // Ambiguity clarification ka jawab ("Kale Suit") product-search
  // nahi khaye ga — orderFlow usay chosen product bana kar order
  // aage barhaye ga, warna price-loop ban jata hai (2026-12-18 E2E sim).
  if (chat?.productContext?.awaitingClarification) return null;

  const products = await Product.find({ userId }).limit(500).lean();
  if (products.length) {
    if (CATALOG.test(text)) {
      const lines = products.slice(0, 15).map((p) =>
        `• ${p.name}${p.price ? ` — Rs. ${p.price}` : ''}${p.stock > 0 ? ' (available)' : ' (stock khatam)'}`);
      return { reply: `Hamari products ye hain:\n${lines.join('\n')}\n\nOrder karne ke liye "order karna hai" likh dein.` };
    }
    // Smart search + live stock: bilingual matching (black suit =
    // Kale Suit) har seller ki sheet par — utils/productMatch.js.
    const matched = matchProductScored(text, products);
    const best = matched && matched.product;
    const bestScore = matched ? matched.score : 0;
    if (best && (STOCK_Q.test(text) || bestScore >= 4 || /\b(price|qeemat|kitne|kitna)\b/i.test(text) || /قیمت|کتنے/.test(text))) {
      const stockLine = best.stock > 0
        ? `Ji haan, ${best.name} available hai${best.stock <= 5 ? `, sirf ${best.stock} piece baqi hain` : ''}.`
        : `Maazrat, ${best.name} ka stock filhal khatam hai.`;
      const priceLine = best.price ? ` Is ki price Rs. ${best.price} hai.` : '';
      // Recognized product conversation context mein save karo taake
      // agla "order karna hai" isi product ka order bane. Context
      // isi customer (userId+contactId) ke Chat document mein hai.
      try {
        const explicitChange = /\b(actually|asal mein|woh nahi|us ki jagah|iski jagah|change kar|badal)\b/i.test(text);
        const productContext = rememberProduct(chat?.productContext || null, best, {
          explicitChange,
          quantity: extractQuantity(text),
        });
        await Chat.updateOne({ userId, contactId }, { $set: { productContext } }, { upsert: true });
      } catch {}
      return { reply: `${stockLine}${priceLine} Order karne ke liye "order karna hai" likh dein.` };
    }
  }
  return null;
}

module.exports = { handleCustomerCare, extractOrderNumber, STATUS_URDU };
