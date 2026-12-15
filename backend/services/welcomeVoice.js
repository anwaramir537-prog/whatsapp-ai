const Chat = require('../models/Chat');

// Welcome Voice (Nasir, 2026-12-15): a NEW customer messaging the owner's
// WhatsApp for the first time receives Nasir's cloned-voice welcome note
// (what Wrap AI is, how to use it, FAQ free bana kar doon ga, trial/price)
// exactly ONCE. It runs alongside the daily Welcome Hook text and never
// blocks or delays the normal smart reply.
//
// Guards:
// - Only the admin/owner account sends it (the voice is Nasir's own and
//   advertises Wrap AI itself; other sellers' bots must not send it).
// - WELCOME_VOICE_ENABLED=false in Render env disables it instantly.
// - Atomic claim on Chat.welcomeVoiceSentAt: one send per contact, ever,
//   even if the customer fires several messages in a row.
// - Only genuinely new contacts: the Chat doc must have been created in
//   the last 15 minutes (it is upserted on the first inbound message), so
//   existing customers do not suddenly get a welcome note.

const NEW_CONTACT_WINDOW_MS = 15 * 60 * 1000;

function welcomeVoiceEnabled() {
  return String(process.env.WELCOME_VOICE_ENABLED || 'true').toLowerCase() !== 'false';
}

let cachedAudio = null;
function welcomeVoiceAudio() {
  if (!cachedAudio) {
    cachedAudio = Buffer.from(require('../assets/welcomeVoiceBase64'), 'base64');
  }
  return cachedAudio;
}

// Atomically claim the one-time welcome voice for this contact.
// Returns true only for the single caller that won the claim.
async function claimWelcomeVoice(userId, contactId, now = new Date()) {
  const claimed = await Chat.findOneAndUpdate(
    {
      userId,
      contactId,
      welcomeVoiceSentAt: null,
      createdAt: { $gte: new Date(now.getTime() - NEW_CONTACT_WINDOW_MS) },
    },
    { $set: { welcomeVoiceSentAt: now } },
    { new: true }
  );
  return !!claimed;
}

// Fire-and-forget safe: never throws, so text replies are never affected.
async function maybeSendWelcomeVoice({ sock, userId, contactId, isOwnerAccount }) {
  try {
    if (!isOwnerAccount || !welcomeVoiceEnabled()) return false;
    const won = await claimWelcomeVoice(userId, contactId);
    if (!won) return false;
    await sock.sendMessage(contactId, {
      audio: welcomeVoiceAudio(),
      ptt: true,
      mimetype: 'audio/ogg; codecs=opus',
    });
    console.log('🎙️ Welcome voice note sent (new customer)');
    return true;
  } catch (e) {
    console.warn('Welcome voice failed:', e?.message || e);
    return false;
  }
}

module.exports = { maybeSendWelcomeVoice, claimWelcomeVoice, welcomeVoiceEnabled, welcomeVoiceAudio };
