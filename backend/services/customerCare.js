// Human Handover + Order Tracking + Smart Product Search / Live Stock
// (Nasir, 2026-12-11, priority features from his roadmap).
const Chat = require('../models/Chat');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { matchProductScored } = require('../utils/productMatch');
const { catalogReply, colorReply, photoReply, CATALOG, COLOR_Q, PHOTO_Q, EXPLICIT_ORDER } = require('../utils/catalogReply');
const { isBotEcho, extractQuantity } = require('./orderAgent');
const { rememberProduct, resolveContextProduct } = require('./productContext');
const { STATUS_URDU, extractOrderNumber } = require('../utils/orderTracking');

const HANDOVER = /\b(insan se baat|human|owner se baat|malik se baat|agent se baat|call karein|call karo|banday se baat|real person)\b/i;
const RESUME_BOT = /\b(bot se baat|ai se baat|bot on|ai on)\b/i;
const TRACKING = /\b(mera order|order status|order kahan|parcel kahan|delivery kab|order kab|tracking)\b/i;
const STOCK_Q = /\b(available hai|stock hai|mil jayega|mil jaye ga|hai kya|available)\b/i;
// Product maangne wale alfaaz, aam spelling variants समेत
// (2026-12-18 live bug: "kala suit bajo" par bot ne suit se inkaar
// kar diya — purani order state ne product search rok di thi aur
// FAQ/AI ne jawab diya).
const PRODUCT_INTENT = /\b(bajo|bhejo|bhejdo|bhej do|bhej dein|bhej den|chahiye|chahye|chieay|chaiye|mangwana|mangwa|order|book|lena hai|leina hai|price|qeemat|kitne|kitna|available|stock)\b|قیمت|کتنے|بھیج/i;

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

  // Picture maang: products khaali hon tab bhi catalog/order wala
  // canned jawab nahi — media/smartReply ka kaam hai.
  if (PHOTO_Q.test(text)) return null;
  const products = await Product.find({ userId }).limit(500).lean();
  if (products.length) {
    // Wazeh order = orderFlow ka kaam, price-loop kabhi nahi.
    if (EXPLICIT_ORDER.test(text)) return null;
    // Collection/list/color/photo: WhatsApp par hi list, website par
    // deflection nahi (link sirf tab jab customer link maange).
    if (COLOR_Q.test(text)) {
      const contextProduct = resolveContextProduct(chat?.productContext || null, products);
      return { reply: colorReply(text, products, contextProduct) };
    }
    // Picture maang: asal tasveer product-media bhejta hai (pehle
    // check hota hai). Media na mile to catalog text NAHI — smart
    // jawab demo/picture ki baat karega (2026-12-27 retest).
    if (PHOTO_Q.test(text)) return null;
    if (CATALOG.test(text)) return { reply: catalogReply(text, products) };
  }
  // Active order chal raha ho to product-search beech mein na aye —
  // warna bot price dobara bata kar order bhool jata hai (2026-12-18
  // loop: black suit -> price -> order karna hai -> price -> ...).
  // Order flow hi us message ko sambhale ga.
  const orderActive = chat?.orderState?.step &&
    !['done', 'escalated'].includes(chat.orderState.step);
  // Lekin customer wazeh tor par product maange ("kala suit bajo")
  // to product search pehle chalegi, purani/atki order state ke
  // bawajood — warna FAQ/AI listed product se inkaar kar deta hai.
  if (orderActive && !PRODUCT_INTENT.test(text)) return null;
  // Ambiguity clarification ka jawab ("Kale Suit") product-search
  // nahi khaye ga — orderFlow usay chosen product bana kar order
  // aage barhaye ga, warna price-loop ban jata hai (2026-12-18 E2E sim).
  if (chat?.productContext?.awaitingClarification) return null;

  if (products.length) {
    // Smart search + live stock: bilingual matching (black suit =
    // Kale Suit) har seller ki sheet par — utils/productMatch.js.
    const matched = matchProductScored(text, products);
    const best = matched && matched.product;
    const bestScore = matched ? matched.score : 0;
    // Sirf wazeh price/stock sawal par canned product jawab; aam sawal
    // ("college website banani hai", "demo bhej de") smartReply ko jaye
    // ga jo FAQ+products se mukammal jawab banata hai (2026-12-27 bug:
    // bestScore>=4 har website sawal ko catalog canned jawab de raha tha).
    const PRICE_Q = /\b(price|qeemat|rate|kitne|kitna|kitni|charges|cost)\b/i;
    // Price sawal bhi smartReply ko: canned 'available hai, order
    // karna hai likh dein' customer ke sawal ka jawab nahi tha.
    if (best && STOCK_Q.test(text) && !PRICE_Q.test(text)) {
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

module.exports = { handleCustomerCare, extractOrderNumber, STATUS_URDU, catalogReply, colorReply, photoReply, EXPLICIT_ORDER, CATALOG, COLOR_Q, PHOTO_Q };
