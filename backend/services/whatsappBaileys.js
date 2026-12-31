const path = require('path');
const fs = require('fs');
const pino = require('pino');
const { default: makeWASocket, useMultiFileAuthState, Browsers, DisconnectReason, fetchLatestBaileysVersion, downloadMediaMessage } = require('@whiskeysockets/baileys');
const { smartReply } = require('./smartReply');
const { findMediaForMessage, wantsMedia } = require('./productMedia');
const { findLinkForMessage } = require('./businessLinks');
const { maybeWelcomeHook } = require('./welcomeHook');
const { maybeSendWelcomeVoice } = require('./welcomeVoice');
const { transcribeAudio, toRomanUrdu } = require('./transcribe');
const { handleOrderFlow } = require('./orderFlow');
const { resumePrompt } = require('./orderAgent');
const { checkPaymentContext, recordPaymentProof } = require('./paymentProofFlow');
const { alertSeller, needsHuman } = require('./sellerAlert');
const { handleCustomerCare } = require('./customerCare');
const { handleCallEvents } = require('./missedCall');
const { useMongoAuthState, clearMongoAuth, listStoredUserIds } = require('./mongoAuthState');
const { connectDB } = require('../db');
const Settings = require('../models/Settings');
const User = require('../models/User');
const { planStatus } = require('../utils/plan');
const { synthesizeTTSAudio } = require('./tts');
const { createInboundGuard, createContactQueue, claimUpsertMessages } = require('../utils/inboundGuard');
const Message = require('../models/Message');
const FAQ = require('../models/FAQ');
const Product = require('../models/Product');
const ProductMedia = require('../models/ProductMedia');
const { choosePrimaryAccount } = require('../utils/primaryAccount');
const Chat = require('../models/Chat');
const { extractCustomerName, extractAddressCorrection, addressFor, humanFirst, isValidCustomerName, recoverCustomerName, shouldAskNameFirst, todayPKT } = require('../utils/customerName');
const { withTimeout } = require('../utils/withTimeout');
const { matchProduct } = require('../utils/productMatch');

let CURRENT_LOG_LEVEL = process.env.LOG_LEVEL || process.env.BAILEYS_LOG_LEVEL || 'info';

function getGlobalLogLevel() { return CURRENT_LOG_LEVEL; }
function setGlobalLogLevel(level) { CURRENT_LOG_LEVEL = (level === 'debug' ? 'debug' : 'info'); try { updateAllLoggerLevels(CURRENT_LOG_LEVEL); } catch {} return CURRENT_LOG_LEVEL; }

function summarizeError(err) {
  if (!err) return { message: 'unknown', statusCode: undefined };
  const any = err;
  const statusCode = any?.output?.statusCode || any?.data?.statusCode || any?.status || undefined;
  const message = any?.message || any?.output?.payload?.message || String(any);
  const details = {
    isBoom: !!any?.isBoom,
    data: any?.data,
    name: any?.name,
    code: any?.code,
  };
  return { statusCode, message, details };
}

const sessions = new Map(); // userId -> { sock, status, clearAuth, logger }
// Media/handler diagnostics healthz par: demo silence ki wajah
// guess na karni pare — aakhri media attempt, nateeja aur handler
// kis stage par hai, sab nazar aye (koi secret nahi).
const handlerDiag = { stage: 'idle', stageAt: null, lastMediaAt: null, lastMediaPicked: null, lastMediaResult: null, lastMediaError: null,
  lastMediaMessageId: null, lastMediaJidType: null, lastMediaAltJidType: null, lastMediaBytes: null,
  lastMediaMimetype: null, lastMediaMagic: null, lastMediaCaptionLen: null,
  lastMediaReceiptStatus: null, lastMediaReceiptAt: null, lastMediaRetriedTo: null,
  lastMediaReceiptLabel: null, lastMediaDelivery: null, lastMediaAttempts: null,
  lastMediaConvertedFrom: null, lastMediaOutBytes: null, lastMediaOutMimetype: null };
const mediaReceiptWaiters = new Map(); // messageId -> resolve(status)
const mediaAttemptIds = new Set(); // current send ke tamam attempt message ids
function jidType(jid) { const j = String(jid || ''); return j.endsWith('@lid') ? 'lid' : j.endsWith('@s.whatsapp.net') ? 'pn' : j.endsWith('@g.us') ? 'group' : j ? 'other' : null; }
// Baileys WAMessageStatus: 0 ERROR, 1 PENDING, 2 SERVER_ACK,
// 3 DELIVERY_ACK, 4 READ, 5 PLAYED. Status 2 delivery NAHI hai —
// sirf server ne message le liya (2026-12-31 21:11 PKT: receipt
// status 2, poster Nasir ko nahi mila). Delivery sirf >=3 hai.
function receiptLabel(status) {
  return ({ 0: 'error', 1: 'pending', 2: 'server-ack', 3: 'delivery-ack', 4: 'read', 5: 'played' })[Number(status)] || 'unknown';
}
function noteMediaReceipt(messageId, status) {
  if (!messageId || status == null) return;
  if (handlerDiag.lastMediaMessageId === messageId || mediaAttemptIds.has(messageId)) {
    const prev = Number(handlerDiag.lastMediaReceiptStatus || 0);
    if (Number(status) >= prev) {
      handlerDiag.lastMediaReceiptStatus = Number(status);
      handlerDiag.lastMediaReceiptLabel = receiptLabel(status);
      handlerDiag.lastMediaReceiptAt = new Date().toISOString();
      if (Number(status) >= 3) handlerDiag.lastMediaDelivery = 'delivered';
      else if (Number(status) === 2 && handlerDiag.lastMediaDelivery !== 'delivered') handlerDiag.lastMediaDelivery = 'server-ack-only';
    }
  }
  const waiter = mediaReceiptWaiters.get(messageId);
  if (waiter && Number(status) >= 3) { mediaReceiptWaiters.delete(messageId); waiter(Number(status)); }
}
function waitDeliveryAck(msgId, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { mediaReceiptWaiters.delete(msgId); resolve(false); }, ms);
    mediaReceiptWaiters.set(msgId, () => { clearTimeout(timer); resolve(true); });
  });
}
// WhatsApp imageMessage asal mein jpeg hai; webp/png/gif image ke
// tor par bhejna recipient par khamoshi se drop ho sakta hai
// (2026-12-31: College poster 586798 bytes image/webp, server-ack
// aya, delivery nahi). Non-jpeg image ko jpeg mein convert karo;
// sharp na mile/fail ho to document fallback (file har haal mein
// pohanchti hai), image-webp dobara nahi.
async function prepareImagePayload(media, cap) {
  if (media.mimetype === 'image/jpeg') {
    return { payload: { image: media.data, mimetype: 'image/jpeg', caption: cap }, convertedFrom: null, outMimetype: 'image/jpeg', outBytes: media.data.length };
  }
  try {
    const sharp = require('sharp');
    const jpeg = await sharp(media.data)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 85 })
      .toBuffer();
    if (jpeg && jpeg.length > 100) {
      return { payload: { image: jpeg, mimetype: 'image/jpeg', caption: cap }, convertedFrom: media.mimetype, outMimetype: 'image/jpeg', outBytes: jpeg.length };
    }
    throw new Error('jpeg conversion empty');
  } catch (e) {
    console.warn('🖼️ Image jpeg conversion failed, document fallback:', e?.message || e);
    const ext = String(media.mimetype || 'image/webp').split('/')[1] || 'webp';
    return {
      payload: { document: media.data, mimetype: media.mimetype, fileName: `${String(media.name || 'poster').replace(/[^\w\- ]+/g, '').trim() || 'poster'}.${ext}`, caption: cap },
      convertedFrom: `${media.mimetype}->document`, outMimetype: media.mimetype, outBytes: media.data.length,
    };
  }
}
// Poster send: sirf sendMessage resolve hona delivery nahi hai
// (2026-12-31 21:05 PKT: result 'sent' record, poster customer ko
// nahi mila). Message id + receipt track karo; LID chat par
// delivery receipt na aye aur PN alt JID mojood ho to ek dafa
// PN par dobara bhejo. Duplicate poster khamoshi se behtar hai.
async function sendMediaTracked(sock, from, altJid, media, caption) {
  const cap = String(caption || '').slice(0, 1000);
  handlerDiag.lastMediaBytes = media.data?.length || media.bytes || null;
  handlerDiag.lastMediaMimetype = media.mimetype || null;
  handlerDiag.lastMediaMagic = media.magic || null;
  handlerDiag.lastMediaCaptionLen = cap.length;
  handlerDiag.lastMediaJidType = jidType(from);
  handlerDiag.lastMediaAltJidType = jidType(altJid);
  handlerDiag.lastMediaReceiptStatus = null;
  handlerDiag.lastMediaReceiptLabel = null;
  handlerDiag.lastMediaReceiptAt = null;
  handlerDiag.lastMediaRetriedTo = null;
  handlerDiag.lastMediaDelivery = 'waiting';
  handlerDiag.lastMediaAttempts = [];
  mediaAttemptIds.clear();

  let payload;
  if (media.kind === 'video') {
    payload = { video: media.data, mimetype: media.mimetype, caption: cap };
    handlerDiag.lastMediaConvertedFrom = null;
    handlerDiag.lastMediaOutMimetype = media.mimetype;
    handlerDiag.lastMediaOutBytes = media.data?.length || null;
  } else {
    const prepared = await prepareImagePayload(media, cap);
    payload = prepared.payload;
    handlerDiag.lastMediaConvertedFrom = prepared.convertedFrom;
    handlerDiag.lastMediaOutMimetype = prepared.outMimetype;
    handlerDiag.lastMediaOutBytes = prepared.outBytes;
  }

  const attempts = [{ jid: from, label: jidType(from) || 'primary', payload }];
  if (jidType(from) === 'lid' && altJid && jidType(altJid) === 'pn') {
    attempts.push({ jid: altJid, label: 'pn', payload });
  }
  // Aakhri koshish document ke tor par asal chat par: image drop
  // ho rahi ho to file phir bhi pohanch jati hai.
  if (media.kind !== 'video' && !payload.document) {
    const ext = handlerDiag.lastMediaOutMimetype === 'image/jpeg' ? 'jpg' : String(media.mimetype || '').split('/')[1] || 'jpg';
    attempts.push({
      jid: from, label: 'document',
      payload: { document: payload.image, mimetype: handlerDiag.lastMediaOutMimetype, fileName: `${String(media.name || 'poster').replace(/[^\w\- ]+/g, '').trim() || 'poster'}.${ext}`, caption: cap },
    });
  }

  let lastSent = null;
  for (const attempt of attempts) {
    if (attempt.label === 'pn') handlerDiag.lastMediaRetriedTo = 'pn';
    if (attempt.label === 'document') handlerDiag.lastMediaRetriedTo = 'document';
    const sent = await withTimeout(sock.sendMessage(attempt.jid, attempt.payload), 20000, `media send ${attempt.label}`);
    const msgId = sent?.key?.id || null;
    if (!msgId) throw new Error('media send returned no message id');
    lastSent = sent;
    handlerDiag.lastMediaMessageId = msgId;
    mediaAttemptIds.add(msgId);
    handlerDiag.lastMediaAttempts.push(attempt.label);
    // Delivery sirf DELIVERY_ACK (>=3) hai; SERVER_ACK (2) par
    // 'sent' kehna jhoot tha, poster customer ko nahi mila tha.
    const delivered = await waitDeliveryAck(msgId, 10000);
    if (delivered) { handlerDiag.lastMediaDelivery = 'delivered'; return sent; }
    console.warn(`🖼️ Media delivery ack nahi aya (${attempt.label}), agli koshish:`, media.name);
  }
  handlerDiag.lastMediaDelivery = handlerDiag.lastMediaReceiptStatus === 2 ? 'server-ack-only' : 'no-ack';
  // Caller honest sorry text bhejega (text usi chat mein deliver
  // hota hai) — khamoshi aur jhoota 'sent' dono nahi.
  throw new Error(`media delivery ack not received (${handlerDiag.lastMediaDelivery})`);
}
function setStage(stage) { handlerDiag.stage = stage; handlerDiag.stageAt = new Date().toISOString(); }
function mediaHealth() { return { ...handlerDiag }; }
const pendingInit = new Map(); // userId -> Promise (init race: do socket = do jawab)
const inboundGuard = createInboundGuard();
const contactQueue = createContactQueue();
// Track message retry counters to help Baileys decrypt older/stale messages
const msgRetryCounterMap = {};

function sessionPath(userId) {
  const base = process.env.SESSION_PATH || path.resolve(process.cwd(), 'sessions');
  const dir = path.join(base, 'baileys', String(userId));
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function emitUser(io, userId, event, payload) {
  try { io?.to(userId).emit(event, payload); } catch {}
  try {
    const nsps = io?._nsps || io?.server?._nsps || io?.of?.() || new Map();
    if (nsps instanceof Map) {
      nsps.forEach((nsp, name) => {
        if (String(name || '').startsWith('/tenant')) {
          try { nsp.to(userId).emit(event, payload); } catch {}
        }
      });
    }
  } catch {}
}

function clearAuthDir(dir) {
  try {
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      console.warn('🧹 Cleared Baileys auth dir', dir);
    }
  } catch (e) {
    console.warn('Auth dir clear failed:', e?.message || e);
  }
}

function updateAllLoggerLevels(level) {
  try {
    for (const [id, entry] of sessions.entries()) {
      try { if (entry?.logger?.level) entry.logger.level = level; } catch {}
    }
  } catch {}
}


// Ek number, do account: primary woh jis ke paas asal data hai.
// Khaali duplicate claim hi nahi karega (2026-12-27 quality retest:
// kabhi sahi FAQ jawab, kabhi khaali account ka canned/generic).
const primaryCache = new Map(); // ownNumber -> { primaryId, at, detail }
async function resolvePrimaryForNumber(ownNumber, selfId) {
  if (!ownNumber) return { primaryId: selfId, detail: 'no-number' };
  const cached = primaryCache.get(ownNumber);
  if (cached && Date.now() - cached.at < 60_000) return cached;
  const ids = new Set([String(selfId)]);
  try {
    const rows = await Settings.find({ connectedNumber: ownNumber }).select('userId').lean();
    for (const r of rows || []) if (r.userId) ids.add(String(r.userId));
  } catch {}
  for (const [sid, entry] of sessions.entries()) {
    const n = String(entry?.sock?.user?.id || '').split('@')[0].split(':')[0];
    if (n && n === ownNumber) ids.add(String(sid));
  }
  let result = { primaryId: String(selfId), detail: 'single' };
  if (ids.size > 1) {
    const candidates = [];
    for (const uid of ids) {
      let faqCount = 0, productCount = 0, mediaCount = 0, createdAt = null;
      try { faqCount = await FAQ.countDocuments({ userId: uid }); } catch {}
      try { productCount = await Product.countDocuments({ userId: uid }); } catch {}
      try { mediaCount = await ProductMedia.countDocuments({ userId: uid }); } catch {}
      try { const u = await User.findById(uid).select('createdAt').lean(); createdAt = u?.createdAt || null; } catch {}
      candidates.push({ userId: uid, faqCount, productCount, mediaCount, createdAt });
    }
    const primary = choosePrimaryAccount(candidates);
    result = {
      primaryId: primary ? String(primary.userId) : String(selfId),
      detail: candidates.map((c) => `${c.userId}:faq${c.faqCount}/prod${c.productCount}/media${c.mediaCount}`).join(' '),
    };
    console.warn(`⚠️ Duplicate WhatsApp number (…${ownNumber.slice(-4)}): primary=${result.primaryId} candidates ${result.detail}`);
  }
  primaryCache.set(ownNumber, { ...result, at: Date.now() });
  return result;
}

async function initBaileys(userId, io, opts = {}) {
  const key = String(userId);
  if (sessions.get(key)?.sock) return sessions.get(key);
  if (pendingInit.has(key)) return pendingInit.get(key);
  const run = initBaileysInner(userId, io, opts).finally(() => pendingInit.delete(key));
  pendingInit.set(key, run);
  return run;
}

async function initBaileysInner(userId, io, opts = {}) {
  const id = String(userId);
  if (sessions.get(id)?.sock) return sessions.get(id);

  // Auth state lives in MongoDB (not the ephemeral disk), so the session
  // survives server restarts and redeploys.
  const { state, saveCreds } = await useMongoAuthState(id);
  const { version } = await fetchLatestBaileysVersion();

  const logger = pino({ level: getGlobalLogLevel() });
  const sock = makeWASocket({
    version,
    logger,
    auth: state,
    browser: Browsers.appropriate('Chrome'),
    syncFullHistory: false,
    // enable retries for undecryptable messages
    msgRetryCounterMap,
    retryRequestDelayMs: 2500,
  });

  const entry = { sock, status: 'initializing', clearAuth: () => clearMongoAuth(id), logger };
  sessions.set(id, entry);

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    // Ignore events from a stale socket that a newer session has replaced;
    // otherwise the old socket's close handler deletes/clobbers the new session
    // (this was killing pairing codes before they could be entered).
    if (sessions.get(id) !== entry) return;
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      console.info('📷 QR received (not printed). Emitting to UI...', { userId: id });
      emitUser(io, id, 'wa:qr', { userId: id, qr });
    }
    if (connection === 'open') {
      entry.status = 'connected';
      try { const own = String(sock.user?.id || '').split('@')[0].split(':')[0]; if (own) Settings.updateOne({ userId: id }, { $set: { connectedNumber: own } }, { upsert: true }).catch(() => {}); } catch {}
      try { sock.sendPresenceUpdate('available').catch(() => {}); } catch {}
      emitUser(io, id, 'wa:status', { status: 'connected', userId: id });
      console.log('✅ WhatsApp Connected (Baileys) userId=', id);
    } else if (connection === 'close') {
      const info = summarizeError(lastDisconnect?.error);
      const statusCode = info.statusCode;
      console.warn('⚠️ Baileys connection closed', { userId: id, statusCode, message: info.message, details: info.details });
      entry.status = 'disconnected';
      emitUser(io, id, 'wa:status', { status: 'disconnected', userId: id, reason: { statusCode, message: info.message } });

      // Auto-clean on 401 (auth rejection) then reinit to re-emit a fresh QR automatically
      if (Number(statusCode) === 401) {
        try { sock.end?.(); } catch {}
        try { await entry.clearAuth?.(); } catch {}
        sessions.delete(id);
        console.log('🔁 401 auth rejected — cleared session and reinitializing in 1s...');
        setTimeout(() => initBaileys(id, io).catch(() => {}), 1000);
        return;
      }

      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) {
        try { sock.end?.(); } catch {}
        sessions.delete(id);
        console.log('🔄 Reconnecting WhatsApp client (Baileys) in 5s...');
        setTimeout(() => initBaileys(id, io).catch(() => {}), 5000);
      } else {
        console.log('❌ Logged out manually. Please re-scan.');
      }
    } else if (connection) {
      console.info('ℹ️ Connection state update:', { userId: id, connection });
    }
  });

  // Missed WhatsApp call -> one auto message inviting the customer to
  // write here instead (the bot cannot answer calls, only messages).
  sock.ev.on('call', async (calls) => {
    if (sessions.get(id) !== entry) return;
    await handleCallEvents({
      userId: id,
      calls,
      sendText: async (jid, text) => {
        await sock.sendMessage(jid, { text });
        try {
          await connectDB();
          await Message.create({ userId: id, contactId: jid, role: 'assistant', text, source: 'manual' });
        } catch {}
      },
      isPlanActive: async () => {
        try {
          const owner = await User.findById(id).lean();
          return !owner || planStatus(owner).active;
        } catch { return true; }
      },
    });
  });

  sock.ev.on('messages.update', (updates) => {
    for (const u of updates) {
      noteMediaReceipt(u.key?.id, u.update?.status ?? u.status);
      if (u.status === 409 || u.status === 410) {
        // message retry requested/failed
        console.warn('🧩 Message update', { key: u.key, status: u.status });
      }
    }
  });

  try { sock.ev.on('message-receipt.update', (receipts) => {
    for (const r of receipts || []) noteMediaReceipt(r.key?.id, r.receipt?.receiptTimestamp ? 3 : null);
  }); } catch {}
  sock.ev.on('messages.upsert', async (m) => {
    // Zombie socket (reconnect ke baad purana) kabhi jawab na de.
    if (sessions.get(id) !== entry) return;
    // Baileys ek upsert event mein multiple messages de sakta hai.
    // Har message ko apne dedupe + contact queue se process karo;
    // pehle sirf messages[0] chalne se baqi inbound messages kho jate thay.
    const jobs = [];
    const acceptedMessages = claimUpsertMessages({ userId: id, type: m?.type, messages: m?.messages, guard: inboundGuard });
    for (const up of acceptedMessages) {
      const queueKey = `${id}:${up?.key?.remoteJid || ''}`;
      jobs.push(contactQueue.enqueue(queueKey, async () => {
      try {
        if (!up) return;
      if (up?.key?.fromMe) return; // ignore our own messages
      const from = up.key.remoteJid;
      // WhatsApp now hides many numbers behind @lid addresses. Messages
      // deliver fine to a LID, but "typing..." presence often does not, so
      // presence goes to the real phone-number JID (remoteJidAlt) when given.
      const presenceJid = (from && from.endsWith('@lid') && up.key.remoteJidAlt) ? up.key.remoteJidAlt : from;
      const isGroup = from?.endsWith('@g.us');
      if (isGroup) return;
      let text = up.message?.conversation
        || up.message?.extendedTextMessage?.text
        || up.message?.imageMessage?.caption
        || up.message?.videoMessage?.caption
        || '';
      // Payment Screenshot Check: image bina caption ke bhi aage jati hai
      // (customer aksar sirf screenshot bhej deta hai). Faisla neeche
      // context dekh kar hota hai; proof na ho aur caption bhi na ho to
      // purani tarah khamoshi rehti hai.
      const imageMsg = up.message?.imageMessage || null;
      // Voice message: download + transcribe so the bot answers what the
      // customer actually said, instead of staying silent.
      if (!text && up.message?.audioMessage) {
        try { await sock.readMessages([up.key]); } catch {}
        try { await sock.sendPresenceUpdate('available', presenceJid); } catch {}
        try {
          const buf = await withTimeout(downloadMediaMessage(up, 'buffer', {}, {
            logger: entry.logger,
            reuploadRequest: sock.updateMediaMessage,
          }), 12000, 'voice download');
          const transcript = await withTimeout(transcribeAudio(buf, up.message.audioMessage.mimetype), 15000, 'voice transcription');
          text = await withTimeout(toRomanUrdu(transcript), 8000, 'Urdu normalization');
          console.log('🎙️ Voice message transcribed');
        } catch (e) {
          console.warn('Voice transcription failed:', e?.message || e);
          try {
            await sock.sendMessage(from, { text: 'Assalamu Alaikum! Aap ka voice message mil gaya hai, lekin awaz saaf samajh nahi aayi. Meharbani karke apna sawal likh kar bhej dein, main foran jawab dun ga. Shukriya!' });
          } catch {}
          return;
        }
      }
      if (!text && !imageMsg) return;
      // Let the customer see the message was read (blue ticks) and that we
      // are online, like a person opening the chat before replying. (The
      // account's own WhatsApp privacy settings can still hide these.)
      setStage('inbound');
      try { await withTimeout(sock.readMessages([up.key]), 3000, 'read receipt'); } catch {}
      try { await withTimeout(sock.sendPresenceUpdate('available', presenceJid), 3000, 'presence'); } catch {}
      console.log(`📩 Incoming message from userId ${id}`);
      emitUser(io, id, 'wa:incoming', { userId: id, from, text });

      // Persist inbound (bina caption wali image '[Image]' note hoti hai;
      // history filter '[' wale texts pehle hi chhor deta hai)
      try {
        await withTimeout(connectDB(), 8000, 'db connect');
        const ownNumber = String(sock.user?.id || '').split('@')[0].split(':')[0];
        // Duplicate account guard: khaali/purana account claim nahi
        // karega, sahi data wala primary hi jawab dega.
        const primary = await withTimeout(resolvePrimaryForNumber(ownNumber, id), 8000, 'primary resolve');
        if (primary.primaryId !== String(id)) {
          console.log(`♻️ Duplicate-number skip: userId ${id} primary nahi (primary ${primary.primaryId}), claim nahi kiya`);
          return;
        }
        const claimKey = up.key?.id ? `${ownNumber || id}:${up.key.id}` : null;
        await withTimeout(Message.create({ userId: id, contactId: from, role: 'user', text: text || '[Image]', source: null, waMessageId: up.key?.id || null, claimKey }), 8000, 'inbound save');
        await withTimeout(Chat.updateOne(
          { userId: id, contactId: from },
          { $setOnInsert: { counters: { total: 0, faq: 0, ai: 0, manual: 0 } }, $set: { lastMessageAt: new Date() }, $inc: { 'counters.total': 1 } },
          { upsert: true }
        ), 8000, 'chat save');
      } catch (e) {
        if (e && (e.code === 11000 || /duplicate key/i.test(e.message || ''))) {
          console.log('♻️ Duplicate inbound claim — doosra handler jawab de raha hai, skip');
          return;
        }
      }

      // Load settings
      let aiEnabled = true, threshold = 0.42;
      try {
        const s = await withTimeout(Settings.findOne({ userId: id }).lean(), 5000, 'settings');
        if (s) { aiEnabled = !!s.aiEnabled; if (typeof s.faqThreshold === 'number') threshold = s.faqThreshold; }
      } catch {}

      // Plan lock: an expired trial/plan stops auto-replies silently (the
      // seller can still read and reply manually). Admins and legacy
      // accounts without a stored expiry are never locked.
      let isOwnerAccount = false;
      try {
        const owner = await withTimeout(User.findById(id).lean(), 5000, 'owner');
        if (owner) isOwnerAccount = planStatus(owner).isAdmin;
        if (owner && !planStatus(owner).active) {
          console.log(`🔒 Plan expired for userId ${id} — auto-reply skipped`);
          return;
        }
      } catch {}

      // Payment Screenshot Check: image payment proof lagti hai (caption/
      // context mein payment ka zikr, ya order flow ke doran/baad) to bot
      // shukriya keh kar note kar leta hai aur seller ko alert karta hai.
      // Payment bot KABHI confirm nahi karta — seller dashboard se karta
      // hai. Proof na ho to caption wala purana flow chalta hai; bina
      // caption wali aam image par khamoshi rehti hai (purana behavior).
      if (imageMsg) {
        let handled = false;
        try {
          const ctx = await checkPaymentContext({ userId: id, contactId: from, caption: text });
          if (ctx.intent) {
            let imageBuffer = null;
            try {
              imageBuffer = await downloadMediaMessage(up, 'buffer', {}, {
                logger: entry.logger,
                reuploadRequest: sock.updateMediaMessage,
              });
            } catch (e) {
              console.warn('Payment screenshot download failed:', e?.message || e);
            }
            const result = await recordPaymentProof({
              userId: id,
              contactId: from,
              caption: text,
              imageBuffer,
              mimetype: imageMsg.mimetype || 'image/jpeg',
              order: ctx.order,
              sendRaw,
            });
            await sendTypingAndReply(id, from, result.reply, presenceJid);
            console.log('🧾 Payment screenshot noted (seller confirm karega)');
            sendVoiceNoteLater(sock, from, result.reply);
            emitUser(io, id, 'wa:reply', { userId: id, to: from, text: result.reply, source: 'payment-proof' });
            try {
              await Message.create({ userId: id, contactId: from, role: 'assistant', text: result.reply, source: 'manual' });
              await Chat.updateOne({ userId: id, contactId: from }, { $set: { lastMessageAt: new Date() }, $inc: { 'counters.total': 1 } }, { upsert: true });
            } catch {}
            handled = true;
          }
        } catch (e) {
          console.warn('Payment screenshot check failed:', e?.message || e);
        }
        if (handled) return;
        if (!text) return; // aam image, caption nahi — purani khamoshi
      }

      // Welcome hook: on the customer's first message of the day (PKT),
      // send a short AI-written hook from the business's own knowledge
      // FIRST, then continue with the normal reply below.
      // Ek inbound = ek text jawab. Hook alag message nahi bhejta;
      // jo bhi ek jawab jaye ga, hook usi ki shuruaat mein jud jaye ga.
      let hookSentText = null;
      try {
        hookSentText = await withTimeout(maybeWelcomeHook(id, from, text), 8000, 'welcome hook');
      } catch (e) {
        console.warn('Welcome hook failed:', e?.message || e);
      }
      let hookPending = hookSentText;
      const withHook = (t) => {
        if (!hookPending) return t;
        const out = hookPending + '\n\n' + t;
        hookPending = null;
        return out;
      };

      // Naam/memory HAR path se pehle: pehle naam sirf smart-reply
      // path mein save hota tha, order flow mein "Wahab" business
      // naam ban kar reh jata tha aur bot naam bhool jata tha
      // (Nasir 2026-12-29: male/female pehchanta nahi, memory theek
      // nahi). Ab naam Chat mein save + har jawab mein izzat wala
      // address (Wahab bhai / Nadia sister / ambiguous neutral).
      let customerAddressEarly = '';
      let pendingIntentToReplay = '';
      let chatDoc = null;
      try {
        chatDoc = await withTimeout(Chat.findOne({ userId: id, contactId: from }).select('customerName addressPref nameAskedAt orderState pendingCustomerIntent').lean(), 5000, 'name chat');
        const correction = extractAddressCorrection(text);
        const storedName = recoverCustomerName(chatDoc);
        const askedName = (!!chatDoc?.nameAskedAt || ['name', 'business'].includes(chatDoc?.orderState?.step)) && !storedName;
        let name = extractCustomerName(text, { asked: askedName });
        // If the customer replies with a product choice instead of their
        // name, never save that product as the person's name.
        if (name && chatDoc?.pendingCustomerIntent) {
          try {
            const sellerProducts = await withTimeout(Product.find({ userId: id }).limit(500).lean(), 5000, 'name/product check');
            if (matchProduct(name, sellerProducts || [])) name = '';
          } catch {}
        }
        const set = {};
        if (name) {
          set.customerName = name;
          if (chatDoc?.pendingCustomerIntent) {
            pendingIntentToReplay = String(chatDoc.pendingCustomerIntent);
            set.pendingCustomerIntent = null;
          }
        } else if (chatDoc?.customerName && !storedName) set.customerName = ''; // purana ghalat naam (Hi) saaf
        if (correction) set.addressPref = correction;
        if (Object.keys(set).length) await Chat.updateOne({ userId: id, contactId: from }, { $set: set }, { upsert: true });
        customerAddressEarly = addressFor(name || storedName || '', correction || chatDoc?.addressPref || '');
      } catch {}

      // Name-first onboarding: do not combine the first name question with
      // product/service questions. Preserve the original customer intent,
      // then replay it once their name is captured on a later message.
      const nameAskedAtMs = chatDoc?.nameAskedAt ? new Date(chatDoc.nameAskedAt).getTime() : 0;
      const namePromptJustIssued = !customerAddressEarly && !pendingIntentToReplay &&
        (/naam kya hai/i.test(String(hookSentText || '')) ||
          (nameAskedAtMs > 0 && Date.now() - nameAskedAtMs < 15000) ||
          shouldAskNameFirst(chatDoc, todayPKT()));
      // Demo/picture maang naam wale gate par kabhi na ruke
      // (2026-12-31 "Kali website ka demo bhej de" par poster nahi
      // aya, media diag par koi attempt bhi record nahi hua).
      // Poster pehle, naam baad mein poochha ja sakta hai.
      if (namePromptJustIssued && !wantsMedia(text)) {
        const greetingOnly = /^(hi|hello|hey|salam|assalamualaikum|assalamu alaikum|aoa|ok|okay|theek|theek hai|ji|haan|han|thanks|shukriya)[.! ]*$/i.test(String(text || '').trim());
        if (!greetingOnly) {
          try { await Chat.updateOne({ userId: id, contactId: from }, { $set: { pendingCustomerIntent: String(text).slice(0, 500) } }, { upsert: true }); } catch {}
        }
        const askName = hookSentText || 'Assalamu Alaikum! Aap ka naam kya hai? Taake main aap ko naam se bula sakoon 😊';
        try { await Chat.updateOne({ userId: id, contactId: from }, { $set: { nameAskedAt: new Date() } }, { upsert: true }); } catch {}
        try { await sendTypingAndReply(id, from, askName, presenceJid); }
        catch { try { await withTimeout(sock.sendMessage(from, { text: askName }), 15000, 'welcome text fallback'); } catch {} }
        emitUser(io, id, 'wa:reply', { userId: id, to: from, text: askName, source: 'welcome' });
        try {
          await Message.create({ userId: id, contactId: from, role: 'assistant', text: askName, source: 'welcome' });
          await Chat.updateOne({ userId: id, contactId: from }, { $set: { lastMessageAt: new Date() }, $inc: { 'counters.total': 1 } }, { upsert: true });
        } catch {}
        return;
      }
      if (pendingIntentToReplay) text = pendingIntentToReplay;
      const withAddress = (t) => humanFirst(t, customerAddressEarly);
      if (customerAddressEarly && hookPending) {
        hookPending = hookPending.replace(/\nWaise, aap ka naam kya hai\?[^\n]*/i, '').trim();
      }

      // Welcome voice alag se NAHI bhejte (ek inbound = ek jawab +
      // usi jawab ki voice note). Pehle hook + welcome voice + jawab
      // + TTS = 3-4 messages ban jate thay (2026-12-27 live bug).

      // Product media: a customer asking for a product picture/video gets
      // the seller's uploaded media for that product, if one matches.
      try {
        // Generic demo/picture maang mein chalti baat ka product
        // context poster chunta hai; caption ke saath flow resume.
        let mediaContext = '';
        let mediaResume = '';
        try {
          const chatDoc = await withTimeout(Chat.findOne({ userId: id, contactId: from }).select('orderState productContext').lean(), 5000, 'media context');
          mediaContext = chatDoc?.orderState?.product || chatDoc?.orderState?.lastProduct || chatDoc?.productContext?.product || '';
          mediaResume = resumePrompt(chatDoc?.orderState || null);
        } catch {}
        let historyText = '';
        try {
          const recent = await withTimeout(Message.find({ userId: id, contactId: from }).sort({ createdAt: -1 }).limit(8).lean(), 5000, 'media history');
          // Har message alag segment (newline) taake pickMedia sab
          // se taza topic pehchan sakay; slice(-1500) naye messages
          // rakhta hai, slice(0,...) purane rakh kar naye kaat deta tha.
          historyText = recent.reverse().map((m) => m.text || '').join('\n').slice(-1500);
        } catch {}
        if (wantsMedia(text)) { setStage('media-lookup'); handlerDiag.lastMediaAt = new Date().toISOString(); handlerDiag.lastMediaResult = 'lookup'; handlerDiag.lastMediaError = null; }
        const media = await withTimeout(findMediaForMessage(id, text, mediaContext, historyText), 10000, 'media lookup');
        if (media) {
          handlerDiag.lastMediaPicked = media.name;
          setStage('media-send');
          try { await withTimeout(sock.presenceSubscribe(presenceJid), 3000, 'presence'); } catch {}
          try { await withTimeout(sock.sendPresenceUpdate('composing', presenceJid), 3000, 'presence'); } catch {}
          const mediaCaption = withHook(withAddress(`${media.caption || media.name}${mediaResume ? '\n' + mediaResume : ''}`));
          // Media send latak jaye to customer khamoshi mein na rahe:
          // 20s timeout ke baad catch honest text bhejega.
          await sendMediaTracked(sock, from, presenceJid !== from ? presenceJid : null, media, mediaCaption);
          handlerDiag.lastMediaResult = 'sent';
          console.log(`🖼️ Product media sent: ${media.name} (${media.kind})`);
          emitUser(io, id, 'wa:reply', { userId: id, to: from, text: `[${media.kind}] ${media.name}`, source: 'media' });
          try {
            await Message.create({ userId: id, contactId: from, role: 'assistant', text: `[${media.kind}] ${media.name}`, source: 'media' });
            await Chat.updateOne(
              { userId: id, contactId: from },
              { $set: { lastMessageAt: new Date() }, $inc: { 'counters.total': 1 } },
              { upsert: true }
            );
          } catch {}
          return;
        }
        if (wantsMedia(text)) {
          handlerDiag.lastMediaResult = 'not-matched';
          // Media maang par khamoshi kabhi nahi: poster na mile to
          // saaf batao + konsi picture poochho, ek hi jawab.
          console.warn('Product media not matched for:', text.slice(0, 80), 'context:', mediaContext || '(history)');
          const ask = withHook(withAddress(mediaContext
            ? `Maazrat, ${mediaContext} ki matching picture abhi available nahi hai. Aap kis product ya service ki picture chahte hain?${mediaResume ? ' ' + mediaResume : ''}`
            : 'Ji bilkul, konsi cheez ki picture chahiye? Naam ya product bata dein.'));
          try { await sendTypingAndReply(id, from, ask, presenceJid); }
          catch { try { await withTimeout(sock.sendMessage(from, { text: ask }), 15000, 'media fallback'); } catch {} }
          try { await Message.create({ userId: id, contactId: from, role: 'assistant', text: ask, source: 'media' }); } catch {}
          return;
        }
      } catch (e) {
        console.error('Product media send failed:', e?.message || e);
        handlerDiag.lastMediaResult = 'send-failed';
        handlerDiag.lastMediaError = String(e?.message || e).slice(0, 200);
        if (wantsMedia(text)) {
          try {
            const sorry = 'Maazrat, picture abhi bhejne mein masla aya. Thori dair baad dobara likh dein, main bhej dunga.';
            // Sorry seedha text, typing delay nahi — customer pehle
            // hi intezaar kar chuka hai, khamoshi aur na barhe.
            try { await withTimeout(sock.sendMessage(from, { text: sorry }), 15000, 'media sorry'); }
            catch { try { await sendTypingAndReply(id, from, sorry, presenceJid); } catch {} }
            await Message.create({ userId: id, contactId: from, role: 'assistant', text: sorry, source: 'media' });
          } catch {}
          return;
        }
      }


      // Human handover / order tracking / product search + live stock.
      try {
        const care = await handleCustomerCare({ userId: id, contactId: from, text });
        if (care?.silent) return; // human is handling this chat
        if (care?.reply) {
          care.reply = withHook(care.reply);
          await sendTypingAndReply(id, from, care.reply, presenceJid);
          sendVoiceNoteLater(sock, from, care.reply);
          emitUser(io, id, 'wa:reply', { userId: id, to: from, text: care.reply, source: 'care' });
          try {
            await Message.create({ userId: id, contactId: from, role: 'assistant', text: care.reply, source: 'care' });
            await Chat.updateOne({ userId: id, contactId: from }, { $set: { lastMessageAt: new Date() }, $inc: { 'counters.total': 1 } }, { upsert: true });
          } catch {}
          if (care.handover) {
            alertSeller({ userId: id, contactId: from, reason: 'Customer insan se baat karna chahta hai. Bot 2 ghantay ke liye chup ho gaya hai, aap khud jawab dein.', customerText: text, sendRaw, force: true, ownNumber: sock.user?.id }).catch(() => {});
          }
          return;
        }
      } catch (e) {
        console.warn('Customer care failed:', e?.message || e);
      }

      // Seller alert: upset customer / asking for a human.
      if (needsHuman(text)) {
        alertSeller({ userId: id, contactId: from, reason: 'Customer naraz hai ya insan se baat karna chahta hai.', customerText: text, sendRaw, ownNumber: sock.user?.id }).catch(() => {});
      }

      // Order booking: step-by-step product/name/address collection.
      try {
        const flow = await handleOrderFlow({ userId: id, contactId: from, text, senderPhone: presenceJid, ownPhone: sock.user?.id || '' });
        if (flow) {
          const out = withHook(withAddress(typeof flow === 'string' ? flow : flow.reply));
          if (flow.media) {
            // Demo/picture poster + resume caption, ek hi message.
            try { await withTimeout(sock.presenceSubscribe(presenceJid), 3000, 'presence'); } catch {}
            try { await withTimeout(sock.sendPresenceUpdate('composing', presenceJid), 3000, 'presence'); } catch {}
            try {
              await sendMediaTracked(sock, from, presenceJid !== from ? presenceJid : null, flow.media, out);
            } catch (mediaError) {
              console.warn('Order-flow media send failed:', mediaError?.message || mediaError);
              const fallback = 'Maazrat, media abhi send nahi ho saki. Aap kis product ya service ki picture chahte hain?';
              try { await sendTypingAndReply(id, from, fallback, presenceJid); }
              catch { try { await withTimeout(sock.sendMessage(from, { text: fallback }), 15000, 'order media fallback'); } catch {} }
              emitUser(io, id, 'wa:reply', { userId: id, to: from, text: fallback, source: 'media' });
              try { await Message.create({ userId: id, contactId: from, role: 'assistant', text: fallback, source: 'media' }); } catch {}
              return;
            }
            console.log(`🖼️ Order-flow media sent: ${flow.media.name}`);
            emitUser(io, id, 'wa:reply', { userId: id, to: from, text: `[${flow.media.kind}] ${flow.media.name}`, source: 'media' });
            try {
              await Message.create({ userId: id, contactId: from, role: 'assistant', text: `[${flow.media.kind}] ${flow.media.name}`, source: 'media' });
              await Chat.updateOne({ userId: id, contactId: from }, { $set: { lastMessageAt: new Date() }, $inc: { 'counters.total': 1 } }, { upsert: true });
            } catch {}
            return;
          }
          await sendTypingAndReply(id, from, out, presenceJid);
          console.log('🛒 Order flow reply sent');
          sendVoiceNoteLater(sock, from, out);
          emitUser(io, id, 'wa:reply', { userId: id, to: from, text: out, source: 'order' });
          try {
            await Message.create({ userId: id, contactId: from, role: 'assistant', text: out, source: 'order' });
            await Chat.updateOne({ userId: id, contactId: from }, { $set: { lastMessageAt: new Date() }, $inc: { 'counters.total': 1 } }, { upsert: true });
          } catch {}
          if (flow.order) {
            const o = flow.order;
            alertSeller({ userId: id, contactId: from, reason: `Naya order ${o.orderNumber || ''}! ${o.product} x ${o.quantity || 1}${o.total ? ` — Rs. ${o.total}` : ''} — ${o.customerName}, ${o.phone || ''}, ${o.address}`, customerText: text, sendRaw, force: true, ownNumber: sock.user?.id }).catch(() => {});
          }
          if (flow.escalate) {
            alertSeller({ userId: id, contactId: from, reason: flow.escalate, customerText: text, sendRaw, force: true, ownNumber: sock.user?.id }).catch(() => {});
          }
          return;
        }
      } catch (e) {
        console.warn('Order flow failed:', e?.message || e);
      }

      // Business links: a customer asking for a website / page / store link
      // gets the seller's saved link for it, if one matches.
      try {
        const link = await findLinkForMessage(id, text);
        if (link) {
          const out = withHook(`Ye raha ${link.label} ka link:\n${link.url}`);
          await sendTypingAndReply(id, from, out, presenceJid);
          console.log(`🔗 Business link sent: ${link.label}`);
          emitUser(io, id, 'wa:reply', { userId: id, to: from, text: out, source: 'link' });
          try {
            await Message.create({ userId: id, contactId: from, role: 'assistant', text: out, source: 'link' });
            await Chat.updateOne(
              { userId: id, contactId: from },
              { $set: { lastMessageAt: new Date() }, $inc: { 'counters.total': 1 } },
              { upsert: true }
            );
          } catch {}
          return;
        }
      } catch (e) {
        console.warn('Business link failed:', e?.message || e);
      }

      // Media guard (defense in depth): demo/picture maang FAQ/smart
      // reply ko kabhi na jaye — poster na mile to bhi honest text,
      // FAQ ka rate wala jawab demo maang ka jawab nahi hai.
      if (wantsMedia(text)) {
        let resume = '';
        try {
          const chatDoc = await Chat.findOne({ userId: id, contactId: from }).select('orderState').lean();
          resume = resumePrompt(chatDoc?.orderState || null);
        } catch {}
        const ask = withHook(withAddress(`Maazrat, is ki picture abhi mere paas available nahi hai.${resume ? ' ' + resume : ' Konsi cheez ki picture chahiye, naam likh dein.'}`));
        try { await sendTypingAndReply(id, from, ask, presenceJid); }
        catch { try { await withTimeout(sock.sendMessage(from, { text: ask }), 15000, 'media guard fallback'); } catch {} }
        try { await Message.create({ userId: id, contactId: from, role: 'assistant', text: ask, source: 'media' }); } catch {}
        return;
      }

      // Smart-reply pipeline: FAQ -> AI
      console.log('🔹 Using user FAQ for smart reply');
      emitUser(io, id, 'wa:typing', { userId: id, to: from, typing: true });
      try { await withTimeout(sock.presenceSubscribe(presenceJid), 3000, 'presence'); } catch {}
      try { await withTimeout(sock.sendPresenceUpdate('composing', presenceJid), 3000, 'presence'); } catch {}
      // Conversation memory: load this customer's recent messages so the
      // bot remembers what was already said (name, product, follow-ups
      // like "aur iski price?") instead of treating every message as new.
      let history = [];
      try {
        const recent = await Message.find({ userId: id, contactId: from })
          .sort({ createdAt: -1 })
          .limit(9)
          .lean();
        history = recent
          .reverse()
          .slice(0, -1) // drop the current inbound message, just saved above
          .filter((m) => m.text && !m.text.startsWith('[') && !['hook', 'media', 'link', 'welcome', 'welcome-voice', 'care'].includes(m.source))
          .map((m) => ({ role: m.role, text: String(m.text).slice(0, 500) }));
      } catch {}
      // Welcome hook ja chuka hai to smart reply ko history mein dikhao,
      // warna woh pehla message samajh kar dobara salam/welcome bhejta
      // hai aur customer ko welcome do dafa milta hai (2026-12-26).
      // Naam/address: customer naam bataye ya correction de to Chat
      // mein save (conversation history aur naam dataset replace se
      // kabhi delete nahi hote — sirf FAQ knowledge+cache badalta hai).
      let customerAddress = '';
      try {
        const chatDoc = await Chat.findOne({ userId: id, contactId: from }).select('customerName addressPref nameAskedAt').lean();
        const correction = extractAddressCorrection(text);
        const name = extractCustomerName(text, { asked: !!chatDoc?.nameAskedAt && !chatDoc?.customerName });
        const set = {};
        if (name) set.customerName = name;
        else if (storedName && chatDoc?.customerName !== storedName) set.customerName = storedName; // orderState se recover / ghalat naam (Hi) theek
        if (correction) set.addressPref = correction;
        if (Object.keys(set).length) await Chat.updateOne({ userId: id, contactId: from }, { $set: set }, { upsert: true });
        customerAddress = customerAddressEarly || addressFor(name || recoverCustomerName(chatDoc) || '', correction || chatDoc?.addressPref || '');
      } catch {}
      let reply;
      try {
        reply = await withTimeout(
          smartReply({ userId: id, text, history, aiEnabled, threshold, customerAddress }),
          20000,
          'smart reply'
        );
      } catch (e) {
        console.warn('Smart reply timed out/failed; using text fallback:', e?.message || e);
        const { fallbackReply } = require('../utils/fallbackReply');
        reply = { source: 'fallback', text: humanFirst(fallbackReply(text, history), customerAddress) };
      }
      if (reply.provider) console.log('🧠 AI provider:', reply.provider);
      const label = reply.source || '';
      // Naam abhi tak unknown aur aaj ka welcome hook naam wali line
      // ke baghair gaya (aaj pehle poochha tha, 30-min re-ask gate
      // band) to jawab ke aakhir mein ek dafa naam poochh lo
      // (2026-12-31 college retest: naam kabhi poochha hi nahi gaya
      // customer ki nazar mein). Hook roz ek dafa, is liye ye bhi
      // roz zyada se zyada ek dafa.
      if (!customerAddressEarly && hookPending && !/naam kya hai/i.test(hookPending)
          && !/naam kya hai/i.test(reply.text || '')) {
        reply.text = `${reply.text}\n\nWaise, aap ka naam kya hai? Taake main aap ko izzat se naam le kar bula sakoon 😊`;
        try { await Chat.updateOne({ userId: id, contactId: from }, { $set: { nameAskedAt: new Date() } }, { upsert: true }); } catch {}
      }
      const outText = withHook(reply.text);
      reply.text = outText;
      await sendTypingAndReply(id, from, outText, presenceJid);
      console.log(`📤 AI Reply sent (${label}) userId=${id} score=${typeof reply.score === 'number' ? reply.score.toFixed(2) : '-'} faq="${reply.faqQuestion || ''}"`);
      // Seller alert: bot had no answer for this customer.
      if (/team.*(confirm|tafseel|rabta|bata)|maloomat nahi|information nahi/i.test(reply.text || '')) {
        alertSeller({ userId: id, contactId: from, reason: 'Bot ko is sawal ka jawab nahi mila.', customerText: text, sendRaw, ownNumber: sock.user?.id }).catch(() => {});
      }
      // Try to send TTS voice note (PTT)
      sendVoiceNoteLater(sock, from, reply.text);
      emitUser(io, id, 'wa:reply', { userId: id, to: from, text: reply.text, source: reply.source, provider: reply.provider });

      // Persist outbound
      try {
        await Message.create({
          userId: id, contactId: from, role: 'assistant', text: reply.text,
          source: reply.source || null,
          score: typeof reply.score === 'number' ? reply.score : null,
          faqId: reply.faqId || null,
          faqQuestion: reply.faqQuestion || '',
        });
        const inc = { 'counters.total': 1 };
        if (reply.source === 'faq') inc['counters.faq'] = 1;
        else if (reply.source === 'ai') inc['counters.ai'] = 1;
        else if (reply.source === 'manual' || reply.source === 'fallback') inc['counters.manual'] = 1;
        await Chat.updateOne(
          { userId: id, contactId: from },
          { $set: { lastMessageAt: new Date() }, $inc: inc },
          { upsert: true }
        );
      } catch {}
    } catch (e) {
      console.error('messages.upsert error:', e?.message || e);
      } finally {
        const key0 = up?.key;
        const pausedJid = (key0?.remoteJid && key0.remoteJid.endsWith('@lid') && key0.remoteJidAlt) ? key0.remoteJidAlt : key0?.remoteJid;
        // Bina timeout ke ye presence latke to contact queue ruk
        // jati thi aur agli message (demo) par khamoshi hoti thi.
        try { await withTimeout(sock.sendPresenceUpdate('paused', pausedJid), 3000, 'presence paused'); } catch {}
        setStage('idle');
        emitUser(io, id, 'wa:typing', { userId: id, to: key0?.remoteJid, typing: false });
      }
      }));
    }
    await Promise.all(jobs);
  });

  return entry;
}

// Voice note best-effort hai, jawab ka raasta kabhi nahi rokegi:
// pehle TTS handler ke andar await hota tha aur us ke fetch par
// timeout nahi tha — TTS latka to contact queue ruk gayi aur
// customer ki agli message (demo maang) par khamoshi ho gayi
// (2026-12-29 retest, summary/booking ke baad demo silence).
function sendVoiceNoteLater(sock, jid, text) {
  if (!sock || !text) return;
  (async () => {
    try {
      const audio = await withTimeout(synthesizeTTSAudio(text), 25000, 'tts');
      await withTimeout(sock.sendMessage(jid, { audio, ptt: true, mimetype: 'audio/ogg; codecs=opus' }), 15000, 'voice send');
    } catch (e) {
      console.warn('Voice note skipped:', e?.message || e);
    }
  })();
}

async function sendTypingAndReply(userId, jid, text, presenceJid) {
  const id = String(userId);
  const sock = sessions.get(id)?.sock;
  if (!sock) throw new Error('No socket');
  const pj = presenceJid || jid;
  try { await withTimeout(sock.presenceSubscribe(pj), 3000, 'presence'); } catch {}
  try { await withTimeout(sock.sendPresenceUpdate('composing', pj), 3000, 'presence'); } catch {}
  await new Promise((r) => setTimeout(r, 2500));
  await withTimeout(sock.sendMessage(jid, { text }), 15000, 'text send');
  try { await withTimeout(sock.sendPresenceUpdate('paused', pj), 3000, 'presence'); } catch {}
}

async function requestPairing(userId, phone, io) {
  const id = String(userId);
  const num = String(phone || '').replace(/\D/g, '');
  if (!num) throw new Error('phone required');
  // End any existing session and wipe its auth so a fresh, unregistered
  // pairing socket starts (pairing codes only work for unregistered creds).
  const existing = sessions.get(id);
  if (existing?.sock) {
    try { existing.sock.end?.(); } catch {}
    sessions.delete(id);
    // Let the old socket's close events settle before starting the new one
    await new Promise((r) => setTimeout(r, 1500));
  }
  await clearMongoAuth(id);
  clearAuthDir(sessionPath(id)); // legacy on-disk session, if any
  const entry = await initBaileys(id, io);
  const sock = entry.sock;
  if (!sock) throw new Error('socket not created');
  // Give the socket a moment to start connecting before requesting the code
  await new Promise((r) => setTimeout(r, 3000));
  const raw = await sock.requestPairingCode(num);
  if (!raw) throw new Error('no pairing code returned');
  const code = String(raw).replace(/(.{4})(?=.)/g, '$1-');
  entry.status = 'pairing';
  try { io && emitUser(io, id, 'wa:status', { status: 'pairing', userId: id }); } catch {}
  return { code };
}

function getStatus(userId) {
  const s = sessions.get(String(userId));
  return s?.status || 'not_initialized';
}

// On server boot: bring back every WhatsApp session whose credentials are
// stored in the database, so bots reconnect by themselves after a restart
// instead of waiting for someone to open the dashboard.
async function restoreAllSessions(io) {
  try {
    const ids = await listStoredUserIds();
    for (const uid of ids) {
      try { await initBaileys(uid, io); } catch (e) { console.warn('restore session failed', uid, e?.message); }
    }
    if (ids.length) console.log(`♻️ Restored ${ids.length} WhatsApp session(s) from database`);
  } catch (e) {
    console.warn('restoreAllSessions failed:', e?.message);
  }
}

async function sendRaw(userId, jid, text) {
  const sock = sessions.get(String(userId))?.sock;
  if (!sock || !jid) return false;
  try { await sock.sendMessage(jid, { text }); return true; } catch { return false; }
}

module.exports = { initBaileys, getStatus, sendTypingAndReply, setGlobalLogLevel, getGlobalLogLevel, requestPairing, restoreAllSessions, sendRaw, mediaHealth };
