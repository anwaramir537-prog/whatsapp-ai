// Subscription payment pure helpers (Nasir, 2026-12-18).
// Standard package Rs.999/month; admin Confirm par 30 din activate,
// renewals stack hote hain (purani expiry aage ho to wahan se +30).
const { PLAN_DAYS, DAY } = require('./plan');

const EXPECTED_AMOUNT = 999;

function amountWarning(amount) {
  if (amount === null || amount === undefined || amount === '' || Number.isNaN(Number(amount))) {
    return 'Amount nahi likha gaya — screenshot par Rs.999 check karein.';
  }
  const n = Number(amount);
  if (n !== EXPECTED_AMOUNT) {
    return `Amount Rs.${n} likha hai, package Rs.${EXPECTED_AMOUNT} hai — confirm se pehle check karein.`;
  }
  return '';
}

function duplicateWarning(isDuplicate) {
  return isDuplicate
    ? 'Yehi screenshot pehle bhi bheja ja chuka hai — duplicate check karein.'
    : '';
}

function joinWarnings(...parts) {
  return parts.filter(Boolean).join(' ');
}

function activationExpiry(currentExpiry, now = Date.now()) {
  const current = currentExpiry ? new Date(currentExpiry).getTime() : 0;
  const base = Number.isFinite(current) ? Math.max(now, current) : now;
  return new Date(base + PLAN_DAYS * DAY);
}

module.exports = { EXPECTED_AMOUNT, amountWarning, duplicateWarning, joinWarnings, activationExpiry };
