// Pure helpers for the single-order detail endpoint (2026-12-17).
// No mongoose/express imports so they can be unit-tested without a DB.

// Ownership: the authenticated user may only read their own orders.
// Both ids must be present and equal (compared as strings — JWT ids and
// route params are strings, this just guards against type surprises).
function canAccessUserOrders(authUserId, paramUserId) {
  if (authUserId == null || paramUserId == null) return false;
  const a = String(authUserId);
  const b = String(paramUserId);
  return a.length > 0 && a === b;
}

// Mongo ObjectId shape. Checked before querying so a malformed id is a
// clean 404 instead of a mongoose CastError surfacing as a 500.
function isValidOrderId(id) {
  return typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
}

module.exports = { canAccessUserOrders, isValidOrderId };
