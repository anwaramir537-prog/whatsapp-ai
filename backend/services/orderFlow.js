// Order Booking (Nasir, 2026-12-11): customer says they want to order ->
// bot politely collects product, name and address step by step, confirms,
// and saves the order for the seller's dashboard.
const Chat = require('../models/Chat');
const Order = require('../models/Order');

const ORDER_INTENT = /\b(order|book)\b.*\b(karna|karna hai|karein|karo|kar dein|karna chah|book)\b|\border karna\b|\bbook karna\b|\bmangwana hai\b|\border\b.*\bchahiye\b|آرڈر|بکنگ/i;
const CANCEL = /\b(cancel|rehne dein|rehne do|nahi chahiye|nahin chahiye|band karein)\b/i;
const YES = /^(haan|han|ji|yes|theek|theek hai|ok|okay|confirm|bilkul|sahi hai|g)\b/i;
const NO = /^(nahi|nahin|no|galat|ghalat)\b/i;

function isOrderIntent(text) {
  return ORDER_INTENT.test(String(text || ''));
}

async function setState(userId, contactId, orderState) {
  await Chat.updateOne({ userId, contactId }, { $set: { orderState } }, { upsert: true });
}

// Returns a reply string when the order flow handles this message, else null.
async function handleOrderFlow({ userId, contactId, text }) {
  const chat = await Chat.findOne({ userId, contactId }).lean();
  const state = chat?.orderState;
  const active = state && state.step && state.step !== 'done';

  if (!active) {
    if (!isOrderIntent(text)) return null;
    await setState(userId, contactId, { step: 'product', product: '', name: '', address: '', updatedAt: new Date() });
    return 'Bohat shukriya! Main aap ka order note kar leta hun. Aap konsi cheez order karna chahenge? Product ka naam likh dein.';
  }

  if (CANCEL.test(text)) {
    await setState(userId, contactId, { step: 'done' });
    return 'Theek hai, order cancel kar diya hai. Jab bhi zaroorat ho, hum hazir hain. Shukriya!';
  }

  const clean = String(text || '').trim();
  if (state.step === 'product') {
    await setState(userId, contactId, { ...state, step: 'name', product: clean, updatedAt: new Date() });
    return `Theek hai, "${clean}" note kar liya. Ab apna naam likh dein, taake parcel par sahi naam likha jaye.`;
  }
  if (state.step === 'name') {
    await setState(userId, contactId, { ...state, step: 'address', name: clean, updatedAt: new Date() });
    return `Shukriya ${clean}. Ab apna mukammal address likh dein (ghar number, gali/mohalla, sheher), taake delivery asaan ho.`;
  }
  if (state.step === 'address') {
    const next = { ...state, step: 'confirm', address: clean, updatedAt: new Date() };
    await setState(userId, contactId, next);
    return `Order ki tafseel ye hai:\nProduct: ${next.product}\nNaam: ${next.name}\nAddress: ${next.address}\n\nKya ye theek hai? Confirm karne ke liye "haan" likh dein, ya tabdeeli ke liye "nahi" likh dein.`;
  }
  if (state.step === 'confirm') {
    if (YES.test(clean)) {
      const order = await Order.create({
        userId, contactId,
        customerName: state.name, product: state.product, address: state.address,
      });
      await setState(userId, contactId, { step: 'done' });
      return { reply: 'Mubarak ho! Aap ka order confirm ho gaya hai. Hamari team jald hi aap se rabta karke delivery ki tafseel bata degi. Shukriya!', order };
    }
    if (NO.test(clean)) {
      await setState(userId, contactId, { step: 'product', product: '', name: '', address: '', updatedAt: new Date() });
      return 'Koi baat nahi, dobara shuru karte hain. Aap konsi cheez order karna chahenge?';
    }
    return 'Meharbani karke "haan" likh kar confirm karein, ya "nahi" likh kar dobara shuru karein.';
  }
  return null;
}

module.exports = { handleOrderFlow, isOrderIntent };
