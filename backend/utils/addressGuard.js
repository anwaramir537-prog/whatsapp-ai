const { isServiceProduct } = require('./serviceType');
// Service par address maangna ghalat hai (website parcel nahi).
function serviceAddressAsk(txt, text, products) {
  if (!/address/i.test(txt || '')) return false;
  const hay = `${text || ''} ${txt || ''}`.toLowerCase();
  return (products || []).some((p) => isServiceProduct(p) && String(p.name || '').toLowerCase().split(/[^a-z]+/).some((w) => w.length >= 4 && hay.includes(w)));
}
module.exports = { serviceAddressAsk };
