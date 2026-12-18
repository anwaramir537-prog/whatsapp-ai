// Order tracking helpers (2026-12-18): customer apna order number
// likhe (WA-123456) to wohi order dekho — latest order andaza laga
// kar kabhi na batao.
const STATUS_URDU = {
  new: 'aap ka order mil gaya hai aur team usay confirm kar rahi hai',
  confirmed: 'aap ka order confirm ho chuka hai aur tayyar ho raha hai',
  shipped: 'aap ka order bhej diya gaya hai, jald pohanch jayega',
  delivered: 'aap ka order deliver ho chuka hai',
  cancelled: 'aap ka order cancel ho chuka hai',
  pending_contact: 'aap ka order note hai, hamari team aap se rabta karke tafseel confirm karegi',
};

function extractOrderNumber(text) {
  const m = String(text || '').match(/\bWA[-\s]?([A-Z0-9]{6})\b/i);
  return m ? `WA-${m[1].toUpperCase()}` : null;
}

module.exports = { STATUS_URDU, extractOrderNumber };
