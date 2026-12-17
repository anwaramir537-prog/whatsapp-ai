import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

// Payment Screenshot Check: customer payment ka screenshot bhejta hai to
// bot sirf note karke yahan pending list mein dal deta hai. Payment bot
// khud confirm nahi karta — Confirm/Reject seller yahan se karta hai.
// Confirm par linked order 'paid' ho jata hai.
export default function PaymentProofsPanel() {
  const { api, user } = useAuth()
  const [proofs, setProofs] = useState([])
  const [msg, setMsg] = useState('')
  const [busyId, setBusyId] = useState(null)

  const load = async () => {
    try {
      const { data } = await api.get(`/payment-proofs/${user.id}`, { params: { status: 'pending' } })
      setProofs(data.proofs || [])
    } catch {}
  }
  useEffect(() => { load() }, [])

  const decide = async (id, action) => {
    setBusyId(id)
    try {
      await api.post(`/payment-proofs/${user.id}/${id}/${action}`)
      setProofs((ps) => ps.filter((p) => p._id !== id))
      setMsg(action === 'confirm'
        ? 'Payment confirm ho gayi, order paid mark kar diya hai.'
        : 'Screenshot reject kar diya hai, order paid nahi hua.')
    } catch (e) {
      setMsg(e?.response?.data?.error || 'Update failed')
      load()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="p-4 border rounded bg-white space-y-3">
      <div className="flex items-center justify-between">
        <div className="font-semibold">🧾 Payment Screenshots ({proofs.length} pending)</div>
        <button onClick={load} className="text-sm text-indigo-600 underline">Refresh</button>
      </div>
      <div className="text-sm text-gray-600">
        Customer JazzCash/SadaPay ka screenshot bhejta hai to bot note karke yahan dal deta hai.
        Bot payment khud confirm nahi karta — screenshot apni WhatsApp chat mein dekh kar
        aap Confirm ya Reject karein. Confirm par order paid mark ho jayega.
      </div>
      {proofs.length === 0 && (
        <div className="text-sm text-gray-600">Abhi koi pending payment screenshot nahi hai.</div>
      )}
      {proofs.map((p) => (
        <div key={p._id} className="border rounded p-3 text-sm space-y-1">
          <div className="flex justify-between gap-2">
            <span className="font-medium">{String(p.contactId || '').split('@')[0]}</span>
            <span className="font-semibold">
              {p.amountDetected
                ? `Rs. ${Number(p.amountDetected).toLocaleString()}`
                : 'Amount parha nahi gaya'}
            </span>
          </div>
          <div className="text-gray-600">
            {p.orderNumber ? `Order: ${p.orderNumber} · ` : 'Order link nahi hua · '}
            {p.amountSource === 'vision' && 'Amount screenshot se parha gaya'}
            {p.amountSource === 'caption' && 'Amount customer ne caption mein likha hai'}
            {!p.amountSource && 'Screenshot WhatsApp chat mein check karein'}
            {p.senderNameDetected ? ` · Bhejne wala: ${p.senderNameDetected}` : ''}
          </div>
          {p.caption && <div className="text-gray-600">Caption: "{p.caption}"</div>}
          <div className="text-xs text-gray-500">{new Date(p.createdAt).toLocaleString()}</div>
          <div className="flex gap-2 pt-1">
            <button
              disabled={busyId === p._id}
              className="bg-emerald-600 text-white rounded px-3 py-1 text-xs disabled:opacity-50"
              onClick={() => decide(p._id, 'confirm')}
            >
              Payment Confirm Karein
            </button>
            <button
              disabled={busyId === p._id}
              className="bg-rose-500 text-white rounded px-3 py-1 text-xs disabled:opacity-50"
              onClick={() => decide(p._id, 'reject')}
            >
              Reject
            </button>
          </div>
        </div>
      ))}
      {msg && <div className="text-xs text-emerald-700">{msg}</div>}
    </div>
  )
}
