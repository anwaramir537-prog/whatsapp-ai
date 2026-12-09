import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

// Payment instructions shown on the Upgrade screen. The seller sets this
// in Vercel (VITE_PAYMENT_DETAILS), e.g. "JazzCash / SadaPay: 03xx-xxxxxxx
// (Account Title)". It is never hardcoded in the code.
const PAYMENT_DETAILS = import.meta.env.VITE_PAYMENT_DETAILS || ''

export default function PlanBanner() {
  const { api } = useAuth()
  const [me, setMe] = useState(null)
  const [showUpgrade, setShowUpgrade] = useState(false)
  const [users, setUsers] = useState(null)
  const [adminMsg, setAdminMsg] = useState('')

  const loadMe = async () => {
    try { const { data } = await api.get('/auth/me'); setMe(data.user) } catch {}
  }
  const loadUsers = async () => {
    try { const { data } = await api.get('/admin/users'); setUsers(data.users || []) } catch {}
  }
  useEffect(() => { loadMe() }, [])
  useEffect(() => { if (me?.isAdmin) loadUsers() }, [me])

  const activate = async (id) => {
    try {
      await api.post('/admin/activate', { userId: id })
      setAdminMsg('Account activated for 30 days.')
      await loadUsers()
    } catch { setAdminMsg('Activation failed') }
  }

  if (!me) return null

  const upgradePanel = showUpgrade && (
    <div className="mt-2 border rounded p-3 bg-white space-y-2">
      <div className="font-semibold">Standard — Rs. 999/month</div>
      <div className="text-sm text-gray-700">Sab features: 24/7 smart auto-replies, voice notes, product photos/videos aur business links.</div>
      {PAYMENT_DETAILS
        ? <div className="text-sm border rounded p-2 bg-gray-50 whitespace-pre-line">{PAYMENT_DETAILS}</div>
        : <div className="text-sm text-gray-700">Payment (JazzCash / SadaPay) ki tafseel ke liye WhatsApp par rabta karein.</div>}
      <div className="text-xs text-gray-600">Payment ke baad apni payment ki screenshot WhatsApp par bhej dein — aap ka account 30 din ke liye activate kar diya jayega.</div>
    </div>
  )

  return (
    <div className="space-y-2">
      {me.isAdmin && (
        <div className="p-4 border rounded bg-indigo-50 space-y-2">
          <div className="font-semibold">Admin — Plan Management</div>
          <div className="text-xs text-gray-600">Aap ka apna account admin hai — is par kabhi lock nahi lage ga. Payment milne par kisi bhi customer ko yahan se 30 din ke liye activate karein.</div>
          {adminMsg && <div className="text-xs text-indigo-700">{adminMsg}</div>}
          <div className="space-y-1">
            {(users || []).map(u => (
              <div key={u.id} className="flex items-center gap-2 text-sm border rounded px-2 py-1 bg-white">
                <div className="flex-1 min-w-0">
                  <span className="font-medium">{u.email}</span>
                  <span className="text-xs text-gray-500"> · {u.plan}{u.isAdmin ? ' · admin' : ''} · {u.active ? (u.daysLeft === null ? 'no expiry' : `${u.daysLeft} din baqi`) : 'EXPIRED'}</span>
                </div>
                {!u.isAdmin && <button onClick={() => activate(u.id)} className="px-2 py-1 text-xs bg-indigo-600 text-white rounded">Activate 30 days</button>}
              </div>
            ))}
            {users && users.length === 0 && <div className="text-xs text-gray-500">No users yet.</div>}
          </div>
        </div>
      )}

      {!me.isAdmin && me.planActive && me.daysLeft !== null && (
        <div className="p-3 border rounded bg-amber-50 flex items-center gap-2 flex-wrap">
          <div className="text-sm flex-1">
            {me.plan === 'trial'
              ? <>⏳ <b>Free trial</b> chal raha hai — <b>{me.daysLeft} din</b> baqi hain. Sab features khulay hain.</>
              : <>✅ <b>Standard</b> active hai — <b>{me.daysLeft} din</b> baqi hain.</>}
          </div>
          <button onClick={() => setShowUpgrade(s => !s)} className="px-3 py-1.5 bg-indigo-600 text-white text-sm rounded">Upgrade Now</button>
          {upgradePanel}
        </div>
      )}

      {!me.isAdmin && !me.planActive && (
        <div className="p-4 border-2 border-red-300 rounded bg-red-50 space-y-2">
          <div className="font-semibold text-red-800">🔒 Aap ka free trial khatam ho gaya hai</div>
          <div className="text-sm text-red-700">Auto-replies ruki hui hain — customers ko jawab nahi ja raha. Standard package (Rs. 999/month) activate karte hi sab dobara chal pare ga.</div>
          <button onClick={() => setShowUpgrade(s => !s)} className="px-3 py-2 bg-red-600 text-white text-sm rounded">Upgrade Now — Rs. 999/month</button>
          {upgradePanel}
        </div>
      )}
    </div>
  )
}
