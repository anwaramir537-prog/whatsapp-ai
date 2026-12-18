// Seller alert number logic (Nasir 2026-12-18): alert seller ke personal
// number par jaye; bot wale connected number par self-alert kabhi na jaye.

// 03115276781 / +92 311 5276781 / 923115276781@s.whatsapp.net -> 923115276781
function normalizeNumber(number) {
  let n = String(number || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  if (n.startsWith('0092')) n = n.slice(2);
  if (n.startsWith('0')) n = '92' + n.slice(1);
  return n;
}

function toJid(number) {
  const n = normalizeNumber(number);
  return n ? `${n}@s.whatsapp.net` : null;
}

// 'send' | 'empty' (alert number nahi likha) | 'self' (bot wala number)
function alertDecision({ alertNumber, ownNumber } = {}) {
  const alert = normalizeNumber(alertNumber);
  if (!alert) return 'empty';
  const own = normalizeNumber(ownNumber);
  if (own && alert === own) return 'self';
  return 'send';
}

module.exports = { normalizeNumber, toJid, alertDecision };
