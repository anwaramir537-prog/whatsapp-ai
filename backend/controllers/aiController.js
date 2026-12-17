const { smartReply } = require('../services/smartReply');
const { sanitizeHistory } = require('../utils/chatHistory');

exports.ask = async (req, res) => {
  try {
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const { text, history } = req.body || {};
    if (!text) return res.status(400).json({ error: 'text required' });
    // Chat Test sends its session messages so follow-ups have context,
    // same as the WhatsApp path. Sanitized + capped; absent = old behavior.
    const reply = await smartReply({ userId, text, history: sanitizeHistory(history) });
    res.json({ ok: true, ...reply });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'ask failed' });
  }
};
