const { connectDB } = require('../db');
const User = require('../models/User');
const { planStatus, PLAN_DAYS, DAY } = require('../utils/plan');

// Admin-only plan management: list every account with its plan status and
// activate/renew Standard after a JazzCash/SadaPay payment is received.
async function requireAdmin(req, res) {
  await connectDB();
  const me = await User.findById(req.user?.id);
  if (!me || !planStatus(me).isAdmin) {
    res.status(403).json({ error: 'admin only' });
    return null;
  }
  return me;
}

exports.listUsers = async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const users = await User.find({}).sort({ createdAt: -1 }).lean();
    res.json({
      users: users.map((u) => {
        const st = planStatus(u);
        return {
          id: u._id.toString(),
          email: u.email,
          name: u.name,
          plan: st.plan,
          isAdmin: st.isAdmin,
          active: st.active,
          daysLeft: st.daysLeft,
          planExpiresAt: st.expiresAt,
          createdAt: u.createdAt,
        };
      }),
    });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'list failed' });
  }
};

exports.activateUser = async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const target = await User.findById(req.body?.userId);
    if (!target) return res.status(404).json({ error: 'user not found' });
    // Renewals stack: extend from the current expiry when it is still ahead.
    const now = Date.now();
    const current = target.planExpiresAt ? new Date(target.planExpiresAt).getTime() : 0;
    target.plan = 'standard';
    target.planExpiresAt = new Date(Math.max(now, current) + PLAN_DAYS * DAY);
    await target.save();
    res.json({ ok: true, planExpiresAt: target.planExpiresAt });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'activation failed' });
  }
};
