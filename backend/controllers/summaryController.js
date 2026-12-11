const { connectDB } = require('../db');
const Message = require('../models/Message');
const { askAI } = require('../services/ai');

// Conversation Summary: seller gets a short Roman Urdu summary of a chat.
exports.chatSummary = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const contactId = String(req.params.contactId || '');
    const msgs = await Message.find({ userId, contactId }).sort({ createdAt: -1 }).limit(40).lean();
    if (!msgs.length) return res.json({ summary: 'Is customer ke saath abhi koi chat nahi hui.' });
    const transcript = msgs.reverse()
      .map((m) => `${m.role === 'user' ? 'Customer' : 'Bot'}: ${String(m.text || '').slice(0, 300)}`)
      .join('\n');
    const summary = await askAI({
      prompt: `Is WhatsApp chat ka short summary Roman Urdu mein dein (3-4 lines): customer kya chahta hai, kya decide hua, aur seller ko kya karna hai.\n\n${transcript}`,
      system: 'You summarize business chats briefly in Roman Urdu. No Hindi, no Devanagari.',
    });
    res.json({ summary });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'summary failed' });
  }
};
