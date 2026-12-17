const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { connectDB } = require('../db');
const User = require('../models/User');
const { planStatus, isAdminEmail, TRIAL_DAYS, DAY } = require('../utils/plan');
const { getJwtSecret } = require('../utils/jwtSecret');

function sign(user) {
  const payload = { id: user._id.toString(), email: user.email };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '7d' });
}

function publicUser(user) {
  const st = planStatus(user);
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    plan: st.plan,
    isAdmin: st.isAdmin,
    planActive: st.active,
    daysLeft: st.daysLeft,
    planExpiresAt: st.expiresAt ? st.expiresAt.toISOString() : null,
  };
}

exports.register = async (req, res) => {
  try {
    await connectDB();
    const { email, password, name } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'email and password required' });
    const exists = await User.findOne({ email });
    if (exists) return res.status(409).json({ error: 'email exists' });
    const passwordHash = await bcrypt.hash(password, 10);
    const admin = isAdminEmail(email);
    const user = await User.create({
      email,
      passwordHash,
      name,
      plan: admin ? 'standard' : 'trial',
      planExpiresAt: admin ? null : new Date(Date.now() + TRIAL_DAYS * DAY),
      isAdmin: admin,
    });
    const token = sign(user);
    res.json({ token, user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'register failed' });
  }
};

exports.login = async (req, res) => {
  try {
    await connectDB();
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'email and password required' });
    const user = await User.findOne({ email });
    if (!user) return res.status(401).json({ error: 'invalid credentials' });
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ error: 'invalid credentials' });
    // An email on the ADMIN_EMAILS list becomes admin on login (never locked).
    if (isAdminEmail(user.email) && !user.isAdmin) {
      try {
        user.isAdmin = true;
        user.plan = 'standard';
        user.planExpiresAt = null;
        await user.save();
      } catch {}
    }
    const token = sign(user);
    res.json({ token, user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'login failed' });
  }
};

exports.me = async (req, res) => {
  try {
    await connectDB();
    const user = await User.findById(req.user?.id);
    if (!user) return res.status(404).json({ error: 'user not found' });
    res.json({ user: publicUser(user) });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'me failed' });
  }
};
