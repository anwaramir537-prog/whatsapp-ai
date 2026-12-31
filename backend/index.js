require('dotenv').config();
// Fail fast: no JWT_SECRET (or too short) = server refuses to start.
// There is deliberately no fallback secret (security fix, 2026-12-17).
require('./utils/jwtSecret').getJwtSecret();
const express = require('express');
const http = require('http');
const cors = require('cors');
const morgan = require('morgan');
const { Server } = require('socket.io');
const { connectWhatsApp, getStatus, resetWhatsApp, sendMessage, requestPairing } = require('./controllers/whatsappBaileysController');
const { uploadMiddleware, uploadBatchMiddleware, uploadFAQ, uploadFAQBatch, listFAQ, importFAQCSV, createFAQ, updateFAQ, deleteFAQ } = require('./controllers/faqController');
const { register, login, me } = require('./controllers/authController');
const { listUsers, activateUser } = require('./controllers/adminController');
const { subscriptionUploadMiddleware, createSubscriptionPayment, listMySubscriptionPayments, listAdminSubscriptionPayments, getSubscriptionPaymentImage, confirmSubscriptionPayment, rejectSubscriptionPayment } = require('./controllers/subscriptionController');
const { socketAuth } = require('./middleware/auth');
const authMiddleware = require('./middleware/authMiddleware');
const { history, analytics } = require('./controllers/chatController');
const { getSettings, updateSettings } = require('./controllers/settingsController');
const { getLogLevel, setLogLevel } = require('./controllers/configController');
const { ask } = require('./controllers/aiController');
const { mediaUploadMiddleware, uploadMedia, listMedia, deleteMedia } = require('./controllers/mediaController');
const { createLink, listLinks, deleteLink } = require('./controllers/linksController');
const { connectDB } = require('./db');
const { restoreAllSessions, sendRaw } = require('./services/whatsappBaileys');
const { listOrders, getOrder, updateOrderStatus } = require('./controllers/ordersController');
const { getAgent } = require('./controllers/agentController');
const { listPaymentProofs, confirmPaymentProof, rejectPaymentProof } = require('./controllers/paymentProofsController');
const { startFollowUps } = require('./services/followUp');
const { listUdhaar, createUdhaar, updateUdhaar, deleteUdhaar, remindNow } = require('./controllers/udhaarController');
const { startUdhaarReminders } = require('./services/udhaarReminders');
const { listProducts, createProduct, updateProduct, deleteProduct, productImportUpload, previewProductImport, importProducts } = require('./controllers/productsController');
const { chatSummary } = require('./controllers/summaryController');

const app = express();

// Disable ETag to prevent 304 noise on GET endpoints
app.set('etag', false);

app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*', credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(morgan('tiny'));

// Health
app.get('/healthz', (_req, res) => { let ai=null, media=null; try { ai = require('./services/ai').aiHealth(); } catch {} try { media = require('./services/whatsappBaileys').mediaHealth(); } catch {} res.json({ ok: true, commit: process.env.RENDER_GIT_COMMIT || null, ai, media }); });
app.get('/', (_req, res) => res.send('🚀 WhatsApp Backend (Baileys) running'));

// Auth
app.post('/api/auth/register', register);
app.post('/api/auth/login', login);
app.get('/api/auth/me', authMiddleware, me);

// Admin routes (plan activation)
app.get('/api/admin/users', authMiddleware, listUsers);
app.post('/api/admin/activate', authMiddleware, activateUser);

// Subscription payment (Rs.999 screenshot upload + admin confirm).
// Auth only, NO plan gate — expired seller bhi screenshot upload kar
// sakta hai taake payment record ghayab na ho (Nasir, 2026-12-18).
app.post('/api/subscription/payments', authMiddleware, subscriptionUploadMiddleware, createSubscriptionPayment);
app.get('/api/subscription/payments', authMiddleware, listMySubscriptionPayments);
app.get('/api/admin/subscription-payments', authMiddleware, listAdminSubscriptionPayments);
app.get('/api/admin/subscription-payments/:id/image', authMiddleware, getSubscriptionPaymentImage);
app.post('/api/admin/subscription-payments/:id/confirm', authMiddleware, confirmSubscriptionPayment);
app.post('/api/admin/subscription-payments/:id/reject', authMiddleware, rejectSubscriptionPayment);

// WhatsApp routes (Baileys) — all authenticated + ownership-checked in
// the controller (security fix, 2026-12-17: connect/pairing were open,
// and pairing clears the existing WhatsApp session).
app.post('/api/whatsapp/connect/:userId', authMiddleware, connectWhatsApp);
app.post('/api/whatsapp/pairing/:userId', authMiddleware, requestPairing);
app.get('/api/whatsapp/status/:userId', authMiddleware, getStatus);
app.post('/api/whatsapp/reset/:userId', authMiddleware, resetWhatsApp);
app.post('/api/whatsapp/send/:userId', authMiddleware, sendMessage);

// FAQ routes
app.post('/api/faq/upload/:userId', authMiddleware, uploadMiddleware, uploadFAQ);
app.post('/api/faq/upload-batch/:userId', authMiddleware, uploadBatchMiddleware, uploadFAQBatch); // 1-100 PDF = ek dataset, agli batch replace
app.post('/api/faq/import/csv/:userId', authMiddleware, uploadMiddleware, importFAQCSV);
app.get('/api/faq/:userId', authMiddleware, listFAQ);
app.post('/api/faq/:userId', authMiddleware, createFAQ);
app.put('/api/faq/:userId/:id', authMiddleware, updateFAQ);
app.delete('/api/faq/:userId/:id', authMiddleware, deleteFAQ);

// Product media routes
app.post('/api/media/:userId', authMiddleware, mediaUploadMiddleware, uploadMedia);
app.get('/api/media/:userId', authMiddleware, listMedia);
app.delete('/api/media/:userId/:id', authMiddleware, deleteMedia);

// Business link routes
app.post('/api/links/:userId', authMiddleware, createLink);
app.get('/api/links/:userId', authMiddleware, listLinks);
app.delete('/api/links/:userId/:id', authMiddleware, deleteLink);

// Chat routes
app.get('/api/chat/history/:userId', authMiddleware, history);
app.get('/api/chat/analytics/:userId', authMiddleware, analytics);

// Order routes
app.get('/api/agent/:userId', authMiddleware, getAgent);
app.get('/api/orders/:userId', authMiddleware, listOrders);
app.get('/api/orders/:userId/:id', authMiddleware, getOrder);
app.put('/api/orders/:userId/:id', authMiddleware, updateOrderStatus);

// Payment screenshot check routes (seller confirm/reject karta hai)
app.get('/api/payment-proofs/:userId', authMiddleware, listPaymentProofs);
app.post('/api/payment-proofs/:userId/:id/confirm', authMiddleware, confirmPaymentProof);
app.post('/api/payment-proofs/:userId/:id/reject', authMiddleware, rejectPaymentProof);

// Udhaar Wasooli routes
app.get('/api/udhaar/:userId', authMiddleware, listUdhaar);
app.post('/api/udhaar/:userId', authMiddleware, createUdhaar);
app.put('/api/udhaar/:userId/:id', authMiddleware, updateUdhaar);
app.delete('/api/udhaar/:userId/:id', authMiddleware, deleteUdhaar);
app.post('/api/udhaar/:userId/:id/remind', authMiddleware, remindNow);

// Product / stock routes
app.get('/api/products/:userId', authMiddleware, listProducts);
app.post('/api/products/:userId', authMiddleware, createProduct);
app.put('/api/products/:userId/:id', authMiddleware, updateProduct);
app.delete('/api/products/:userId/:id', authMiddleware, deleteProduct);
app.post('/api/products/:userId/import/preview', authMiddleware, productImportUpload, previewProductImport);
app.post('/api/products/:userId/import', authMiddleware, productImportUpload, importProducts);
app.get('/api/chat/summary/:userId/:contactId', authMiddleware, chatSummary);

// Settings routes
app.get('/api/settings/:userId', authMiddleware, getSettings);
app.put('/api/settings/:userId', authMiddleware, updateSettings);

// AI routes
app.post('/api/ai/ask/:userId', authMiddleware, ask);

// Config routes (protected)
app.use('/api/config', authMiddleware);
app.get('/api/config/log-level', getLogLevel);
app.post('/api/config/log-level', setLogLevel);
const PORT = Number(process.env.PORT || 8100);
const HOST = process.env.HOST || '::';
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: process.env.CLIENT_ORIGIN || '*', credentials: true }
});
app.set('io', io);

// Root namespace with JWT auth
io.use(socketAuth);
io.on('connection', (socket) => {
  const userId = socket.data.user?.id;
  if (userId) socket.join(userId);
  socket.emit('connected', { ok: true, userId });
});

// Multi-tenant namespaces: /tenant/<any>
const tenant = io.of(/^\/tenant\/\w+$/);
tenant.use(socketAuth);
tenant.on('connection', (socket) => {
  const userId = socket.data.user?.id;
  if (userId) socket.join(userId);
  socket.emit('connected', { ok: true, userId, ns: socket.nsp.name });
});

// Global guard
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

server.listen(PORT, HOST, async () => {
  await connectDB();
  restoreAllSessions(io).catch(() => {});
  startFollowUps(sendRaw);
  startUdhaarReminders(sendRaw);
  console.log(`Server running on http://${HOST}:${PORT}`);
  console.log('Use /api/whatsapp/connect/:userId then listen for io events: wa:qr, wa:status, wa:incoming');
});
