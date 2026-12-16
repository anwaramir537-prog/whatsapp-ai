// Human Handover + Order Tracking + Smart Product Search / Live Stock
// (Nasir, 2026-12-11, priority features from his roadmap).
const Chat = require('../models/Chat');
const Order = require('../models/Order');
const Product = require('../models/Product');

const HANDOVER = /\b(insan se baat|human|owner se baat|malik se baat|agent se baat|call karein|call karo|banday se baat|real person)\b/i;
const RESUME_BOT = /\b(bot se baat|ai se baat|bot on|ai on)\b/i;
const TRACKING = /\b(mera order|order status|order kahan|parcel kahan|delivery kab|order kab|tracking)\b/i;
const CATALOG = /\b(catalog|catalogue|menu|products dikhayein|product list|sari products|kya kya hai|items dikhayein)\b/i;
const STOCK_Q = /\b(available hai|stock hai|mil jayega|mil jaye ga|hai kya|available)\b/i;

const STATUS_URDU = {
  new: 'aap ka order mil gaya hai aur team usay confirm kar rahi hai',
  confirmed: 'aap ka order confirm ho chuka hai aur tayyar ho raha hai',
  shipped: 'aap ka order bhej diya gaya hai, jald pohanch jayega',
  delivered: 'aap ka order deliver ho chuka hai',
  cancelled: 'aap ka order cancel ho chuka hai',
};

function tokens(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
}

// Returns { reply, handover? } or null when not handled here.
async function handleCustomerCare({ userId, contactId, text }) {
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
    const order = await Order.findOne({ userId, contactId }).sort({ createdAt: -1 }).lean();
    if (!order) {
      return { reply: 'Aap ka koi order hamaray paas record mein nahi mila. Agar aap order karna chahen to "order karna hai" likh dein.' };
    }
    const num = order.orderNumber ? ` ${order.orderNumber}` : '';
    return { reply: `Aap ke order${num} (${order.product}${order.quantity > 1 ? ` x ${order.quantity}` : ''}) ki halat ye hai: ${STATUS_URDU[order.status] || order.status}. Shukriya!` };
  }

  const products = await Product.find({ userId }).limit(500).lean();
  if (products.length) {
    if (CATALOG.test(text)) {
      const lines = products.slice(0, 15).map((p) =>
        `• ${p.name}${p.price ? ` — Rs. ${p.price}` : ''}${p.stock > 0 ? ' (available)' : ' (stock khatam)'}`);
      return { reply: `Hamari products ye hain:\n${lines.join('\n')}\n\nOrder karne ke liye "order karna hai" likh dein.` };
    }
    // Smart search + live stock: match product name/keywords in the message.
    const q = new Set(tokens(text));
    let best = null, bestScore = 0;
    for (const p of products) {
      const words = tokens(`${p.name} ${p.category} ${p.keywords}`);
      const score = words.filter((w) => q.has(w)).length;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (best && bestScore >= 1 && (STOCK_Q.test(text) || bestScore >= 2 || /\b(price|qeemat|kitne)\b/i.test(text))) {
      const stockLine = best.stock > 0
        ? `Ji haan, ${best.name} available hai${best.stock <= 5 ? `, sirf ${best.stock} piece baqi hain` : ''}.`
        : `Maazrat, ${best.name} ka stock filhal khatam hai.`;
      const priceLine = best.price ? ` Is ki price Rs. ${best.price} hai.` : '';
      return { reply: `${stockLine}${priceLine} Order karne ke liye "order karna hai" likh dein.` };
    }
  }
  return null;
}

module.exports = { handleCustomerCare };
