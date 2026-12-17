// Dashboard Agent tab ke sachay number (2026-12-17): sirf real records
// ginne jate hain, koi andaza nahi. Escalations ginna AgentEscalation
// record shuru honay se hai — us se pehle ka data maujood nahi.
function startOfTodayPKT(now = new Date()) {
  // Pakistan UTC+5, DST nahi. Aaj ki tareekh PKT mein, phir UTC instant.
  const pkt = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  return new Date(Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth(), pkt.getUTCDate()) - 5 * 60 * 60 * 1000);
}

function summarizeAgent({ orders = [], paymentPending = 0, escalations = [], now = new Date() } = {}) {
  const todayStart = startOfTodayPKT(now);
  const isToday = (d) => d && new Date(d) >= todayStart;
  const realOrders = orders.filter((o) => o.status !== 'cancelled');
  return {
    ordersTotal: realOrders.length,
    ordersToday: realOrders.filter((o) => isToday(o.createdAt)).length,
    pendingContact: orders.filter((o) => o.status === 'pending_contact').length,
    paymentPending: Number(paymentPending) || 0,
    escalationsTotal: escalations.length,
    escalationsToday: escalations.filter((e) => isToday(e.createdAt)).length,
  };
}

module.exports = { summarizeAgent, startOfTodayPKT };
