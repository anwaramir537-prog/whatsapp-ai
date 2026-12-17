// Sanitize client-supplied chat history (dashboard Chat Test) before it is
// passed to smartReply. WhatsApp path builds history server-side from the
// Message collection; Chat Test sends its session messages from the browser,
// so treat them as untrusted input: cap count/length, whitelist roles,
// drop anything malformed. Output shape matches the WhatsApp path and
// backend/utils/prompt.js: [{ role: 'user'|'assistant', text: string }].
const MAX_MESSAGES = 10;
const MAX_TEXT_LENGTH = 500;
const ALLOWED_ROLES = new Set(['user', 'assistant']);

function sanitizeHistory(input) {
  if (!Array.isArray(input)) return [];
  const clean = [];
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') continue;
    const role = String(entry.role || '').toLowerCase();
    if (!ALLOWED_ROLES.has(role)) continue;
    const raw = typeof entry.text === 'string' ? entry.text
      : typeof entry.content === 'string' ? entry.content
      : '';
    const text = raw.trim().slice(0, MAX_TEXT_LENGTH);
    if (!text) continue;
    clean.push({ role, text });
  }
  return clean.slice(-MAX_MESSAGES);
}

module.exports = { sanitizeHistory, MAX_MESSAGES, MAX_TEXT_LENGTH };
