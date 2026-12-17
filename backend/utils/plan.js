// Plan rules for Wrap AI (Nasir's model, 2026-12-09): ONE paid package —
// Standard, Rs. 999/month — plus a 7-day free trial with every feature
// open. When the trial/plan expires, auto-replies stop (the lock) until
// an admin activates the account again.
//
// Admins (flag on the user, or an email listed in the ADMIN_EMAILS env
// var) are never locked. Legacy accounts created before plans existed
// have no planExpiresAt stored and are never locked either.
const DAY = 24 * 60 * 60 * 1000;
const TRIAL_DAYS = 7;
const PLAN_DAYS = 30;

function adminEmails() {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function isAdminEmail(email) {
  return !!email && adminEmails().includes(String(email).toLowerCase());
}

function planStatus(user) {
  if (!user) return { plan: 'trial', isAdmin: false, active: false, daysLeft: 0, expiresAt: null };
  const isAdmin = !!user.isAdmin || isAdminEmail(user.email);
  const expiresAt = user.planExpiresAt ? new Date(user.planExpiresAt) : null;
  if (isAdmin) return { plan: user.plan || 'standard', isAdmin: true, active: true, daysLeft: null, expiresAt };
  if (!expiresAt) {
    // Legacy account: no expiry stored — never locked.
    return { plan: user.plan || 'trial', isAdmin: false, active: true, daysLeft: null, expiresAt: null };
  }
  const ms = expiresAt.getTime() - Date.now();
  return {
    plan: user.plan || 'trial',
    isAdmin: false,
    active: ms > 0,
    daysLeft: Math.max(0, Math.ceil(ms / DAY)),
    expiresAt,
  };
}

// Scheduled automatic messages (follow-ups, Udhaar reminders) must stop
// when the trial/plan expires — same lock as auto-replies
// (security/subscription fix, 2026-12-17). Admins and legacy accounts
// are handled inside planStatus; a missing owner never sends.
function shouldSendScheduled(owner) {
  return planStatus(owner).active;
}

module.exports = { planStatus, isAdminEmail, shouldSendScheduled, TRIAL_DAYS, PLAN_DAYS, DAY };
