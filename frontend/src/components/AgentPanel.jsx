import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

// Agent tab (Nasir, 2026-12-17): Order Agent ka control room.
// Har button asal setting hai — ON/OFF foran WhatsApp order flow par
// asar karta hai. Number sirf real records se hain.
export default function AgentPanel({ goOrders }) {
  const { api, user } = useAuth()
  const [agent, setAgent] = useState(null)
  const [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(false)

  const load = async () => {
    try {
      const { data } = await api.get(`/agent/${user.id}`)
      setAgent(data.agent)
    } catch { setMsg('Agent maloomat load nahi hui, dobara try karein.') }
  }
  useEffect(() => { load() }, [])

  const toggle = async (field, value) => {
    setSaving(true); setMsg('')
    try {
      await api.put(`/settings/${user.id}`, { [field]: value })
      setAgent((a) => ({ ...a, [field]: value }))
      setMsg(value ? 'ON kar diya hai.' : 'OFF kar diya hai.')
    } catch { setMsg('Save nahi hua, dobara try karein.') }
    setSaving(false)
  }

  if (!agent) return <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 text-sm text-gray-500">{msg || 'Load ho raha hai…'}</div>
  const st = agent.stats || {}

  const switchRow = (label, hint, field, value) => (
    <div className="flex items-center justify-between gap-3 py-3 border-b border-gray-100 last:border-0">
      <div>
        <div className="font-medium text-gray-900">{label}</div>
        <div className="text-xs text-gray-500">{hint}</div>
      </div>
      <button
        disabled={saving}
        onClick={() => toggle(field, !value)}
        className={`px-4 py-2 rounded-full text-sm font-bold text-white ${value ? 'bg-emerald-600' : 'bg-gray-400'}`}
      >
        {value ? 'ON' : 'OFF'}
      </button>
    </div>
  )

  const stat = (label, value, hint) => (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
      <div className="text-3xl font-bold text-gray-900">{value ?? 0}</div>
      <div className="text-sm font-medium text-gray-700">{label}</div>
      {hint && <div className="text-[11px] text-gray-400 mt-0.5">{hint}</div>}
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
        <div className="font-bold text-lg text-gray-900">🤖 AI Agent</div>
        <div className="text-sm text-gray-500 mb-2">
          {agent.businessName ? `${agent.businessName} ka agent` : 'Aap ki dukaan ka agent'} — customer se baat, order, payment screenshot aur seller alert sambhalta hai.
        </div>
        {switchRow('Order Agent', 'ON ho to bot order leta hai. OFF ho to customer ko team ke rabte ka jawab milta hai, FAQ jawab phir bhi chalta hai.', 'agentEnabled', agent.agentEnabled)}
        {switchRow('AI Jawab', 'Smart FAQ/AI jawab ON/OFF (Settings wali hi setting hai).', 'aiEnabled', agent.aiEnabled)}
        <div className="text-xs text-gray-500 py-2">Voice jawab ElevenLabs Urdu awaz se jata hai. Dukaan ka naam Settings tab se badlein.</div>
        {msg && <div className="text-sm text-emerald-700">{msg}</div>}
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-3 gap-3">
        {stat('Orders liye (kul)', st.ordersTotal, 'agent ke book kiye hue')}
        {stat('Aaj ke orders', st.ordersToday, 'Pakistan time ke mutabiq')}
        {stat('Payment screenshots pending', st.paymentPending, 'Orders tab mein confirm/reject karein')}
        {stat('Seller alerts (kul)', st.escalationsTotal, 'discount/refund/number wali baatein')}
        {stat('Aaj ke seller alerts', st.escalationsToday, 'ginna is feature ke live honay se shuru hai')}
        {stat('Number ke intezaar mein order', st.pendingContact, 'customer ka number nahi mila, aap rabta karein')}
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
        <div className="font-semibold mb-2">Aakhri orders</div>
        {(!agent.lastOrders || agent.lastOrders.length === 0) && <div className="text-sm text-gray-500">Abhi koi order nahi aya.</div>}
        {(agent.lastOrders || []).map((o) => (
          <button key={o._id} onClick={goOrders} className="w-full text-left py-2 border-b border-gray-100 last:border-0 hover:bg-emerald-50 rounded px-2">
            <span className="font-medium">{o.orderNumber || 'Order'}</span>
            <span className="text-gray-600"> — {o.product} x {o.quantity} · {o.customerName} · {o.status}{o.total ? ` · Rs. ${o.total}` : ''}</span>
          </button>
        ))}
        <div className="text-[11px] text-gray-400 mt-2">Order par tap karein, poori detail Orders tab mein khulegi.</div>
      </div>
    </div>
  )
}
