// One inbound WhatsApp message -> exactly one reply (2026-12-27 live bug:
// Nasir's real-WhatsApp test got 3-4 replies to one question and answers
// to questions he had not just asked, while dashboard Chat Test was fine).
//
// Root causes this guard closes, all in the Baileys inbound path only
// (Chat Test never touches Baileys, which is why it passed):
//  1. messages.upsert fires with type 'append' for history-sync /
//     reconnect replay, not only 'notify' for live messages. The old
//     handler answered append replays too -> replies to old questions.
//  2. No dedupe by message id: the same message delivered again
//     (retry/reconnect/second socket) was answered again.
//  3. No staleness check: a message timestamped long ago (queued while
//     the bot was offline) got a fresh answer out of context.
//
// Pure + dependency-free so it is unit-testable without Baileys/Mongo.

// 2 ghante: deploy/downtime ke doran queue hui live message (notify)
 // purani ho kar khamoshi mein drop na ho (2026-12-29: demo maang
 // 16 minute purani ho kar stale drop ho gayi). Replay append-reject
 // + message-id dedupe + DB claimKey pehle hi rokta hai.
const DEFAULT_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const DEFAULT_TTL_MS = 30 * 60 * 1000; // remember seen ids this long
const DEFAULT_MAX_SEEN = 5000;

function createInboundGuard(opts = {}) {
  const maxAgeMs = opts.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
  const maxSeen = opts.maxSeen ?? DEFAULT_MAX_SEEN;
  const seen = new Map(); // `${userId}:${remoteJid}:${id}` -> seenAtMs

  function prune(nowMs) {
    for (const [k, at] of seen) {
      if (nowMs - at > ttlMs) seen.delete(k);
    }
    while (seen.size > maxSeen) {
      seen.delete(seen.keys().next().value);
    }
  }

  // Returns true exactly once for a live, fresh, not-yet-seen customer
  // message; false for own messages, groups/status, history replays,
  // duplicates and stale messages.
  function shouldProcess({ userId, type, key, messageTimestamp, nowMs = Date.now() } = {}) {
    if (!key || key.fromMe) return false;
    const jid = String(key.remoteJid || '');
    if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast') return false;
    // Baileys: 'notify' = new live message, 'append' = history sync.
    // Anything that is not a live notification is never answered.
    if (type && type !== 'notify') return false;
    const tsSec = Number(messageTimestamp);
    if (Number.isFinite(tsSec) && tsSec > 0) {
      const ageMs = nowMs - tsSec * 1000;
      if (ageMs > maxAgeMs) return false; // stale / replayed old message
    }
    const dedupeKey = `${userId || ''}:${jid}:${key.id || ''}`;
    if (!key.id) return true; // no id to dedupe on; other checks passed
    prune(nowMs);
    if (seen.has(dedupeKey)) return false;
    seen.set(dedupeKey, nowMs);
    return true;
  }

  return { shouldProcess, _seen: seen };
}

// Claim every message in a Baileys upsert event, not just messages[0].
// Keeping this as a pure helper lets regression tests exercise the exact
// batch filtering used by the production listener.
function claimUpsertMessages({ userId, type, messages, guard }) {
  if (!guard || typeof guard.shouldProcess !== 'function') return [];
  return (Array.isArray(messages) ? messages : []).filter((message) =>
    guard.shouldProcess({
      userId,
      type,
      key: message?.key,
      messageTimestamp: message?.messageTimestamp,
    })
  );
}

// Per-contact serial queue: replies to one customer are produced and
// sent in order, never concurrently interleaved when the customer (or a
// duplicate delivery) fires several messages at once.
function createContactQueue(opts = {}) {
  // Watchdog: ek job kisi bina-timeout wali call (presence/DB) par
  // latak jaye to us contact ki HAR agli message queue mein phans
  // kar khamoshi ban jati thi (2026-12-31 demo silence: details ka
  // jawab aya, phir demo maang par kuch nahi). Job maxJobMs se zyada
  // chale to queue aage barh jati hai; latki job background mein
  // khatam ho to bhi agli message jawab pa chuki hogi.
  const maxJobMs = opts.maxJobMs ?? 90000;
  const chains = new Map();
  function enqueue(contactKey, job) {
    const prev = chains.get(contactKey) || Promise.resolve();
    const guarded = () => {
      let timer;
      return Promise.race([
        Promise.resolve().then(job),
        new Promise((resolve) => {
          timer = setTimeout(() => {
            console.warn(`⏰ Contact queue watchdog: job ${maxJobMs}ms se zyada latki, queue aage barha di (${contactKey})`);
            resolve();
          }, maxJobMs);
        }),
      ]).finally(() => clearTimeout(timer));
    };
    const run = prev.then(guarded, guarded);
    // Keep the chain alive after a failure; drop the entry when drained.
    const tail = run.catch(() => {});
    chains.set(contactKey, tail);
    tail.then(() => {
      if (chains.get(contactKey) === tail) chains.delete(contactKey);
    });
    return run;
  }
  return { enqueue, _chains: chains };
}

module.exports = { createInboundGuard, createContactQueue, claimUpsertMessages };
