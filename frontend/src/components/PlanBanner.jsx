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
  const [payFile, setPayFile] = useState(null)
  const [payAmount, setPayAmount] = useState('999')
  const [payMethod, setPayMethod] = useState('jazzcash')
  const [payTxn, setPayTxn] = useState('')
  const [payMsg, setPayMsg] = useState('')
  const [myPayments, setMyPayments] = useState([])
  const [adminPayments, setAdminPayments] = useState([])
  const [payImages, setPayImages] = useState({})
  const [uploading, setUploading] = useState(false)
  const [deciding, setDeciding] = useState('') // `${id}:${decision}` while waiting

  const loadMe = async () => {
    try { const { data } = await api.get('/auth/me'); setMe(data.user) } catch {}
  }
  const loadUsers = async () => {
    try { const { data } = await api.get('/admin/users'); setUsers(data.users || []) } catch {}
  }
  const loadMyPayments = async () => {
    try { const { data } = await api.get('/subscription/payments'); setMyPayments(data.payments || []) } catch {}
  }
  const loadAdminPayments = async () => {
    try { const { data } = await api.get('/admin/subscription-payments'); setAdminPayments(data.payments || []) } catch {}
  }
  useEffect(() => { loadMe() }, [])
  useEffect(() => { if (me?.isAdmin) { loadUsers(); loadAdminPayments() } }, [me])
  useEffect(() => { if (me && !me.isAdmin) loadMyPayments() }, [me])

  const uploadPayment = async () => {
    if (uploading) return // double-click guard: one upload at a time
    if (!payFile) { setPayMsg('Pehle payment screenshot select karein.'); return }
    setUploading(true); setPayMsg('Screenshot bhej raha hai, intezaar karein…')
    try {
      const form = new FormData()
      form.append('file', payFile)
      form.append('amount', payAmount)
      form.append('method', payMethod)
      if (payTxn.trim()) form.append('transactionId', payTxn.trim())
      const { data } = await api.post('/subscription/payments', form)
      setPayMsg(data.payment?.warning
        ? `Screenshot record ho gaya hai (pending). Note: ${data.payment.warning}`
        : 'Screenshot record ho gaya hai — confirm hote hi account 30 din ke liye active ho jayega.')
      setPayFile(null); setPayTxn('')
      await loadMyPayments()
    } catch (e) { setPayMsg(e?.response?.data?.error || 'Upload fail ho gaya, dobara try karein.') }
    finally { setUploading(false) }
  }

  const decidePayment = async (id, decision) => {
    if (deciding) return // double-click guard: Confirm twice must not add 60 days
    setDeciding(`${id}:${decision}`)
    try {
      await api.post(`/admin/subscription-payments/${id}/${decision}`)
      setAdminMsg(decision === 'confirm' ? 'Payment confirm — seller 30 din ke liye active ho gaya.' : 'Payment reject kar di gayi.')
      await loadAdminPayments(); await loadUsers()
    } catch { setAdminMsg('Action fail ho gaya.') }
    finally { setDeciding('') }
  }

  const viewPaymentImage = async (id) => {
    try {
      const { data } = await api.get(`/admin/subscription-payments/${id}/image`, { responseType: 'blob' })
      setPayImages(prev => ({ ...prev, [id]: URL.createObjectURL(data) }))
    } catch { setAdminMsg('Screenshot load nahi hua.') }
  }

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
      <div className="text-xs text-gray-600">Payment ke baad screenshot yahin upload karein — ye aap ke account ke saath record ho jayega. Confirm hote hi account 30 din ke liye activate ho jayega.</div>
      <div className="space-y-2 border rounded p-2 bg-gray-50">
        <div className="text-sm font-medium">Payment screenshot upload karein</div>
        <input type="file" accept="image/*" disabled={uploading} onChange={e => setPayFile(e.target.files?.[0] || null)} className="text-sm w-full" />
        <div className="flex gap-2 flex-wrap">
          <input type="number" value={payAmount} onChange={e => setPayAmount(e.target.value)} placeholder="Amount (Rs.)" className="border rounded px-2 py-1 text-sm w-32" />
          <select value={payMethod} onChange={e => setPayMethod(e.target.value)} className="border rounded px-2 py-1 text-sm">
            <option value="jazzcash">JazzCash</option>
            <option value="sadapay">SadaPay</option>
            <option value="other">Other</option>
          </select>
          <input value={payTxn} onChange={e => setPayTxn(e.target.value)} placeholder="Transaction ID (optional)" className="border rounded px-2 py-1 text-sm flex-1 min-w-40" />
        </div>
        <button onClick={uploadPayment} disabled={uploading} aria-busy={uploading} className="px-3 py-1.5 bg-green-600 hover:bg-green-500 active:bg-green-700 text-white text-sm rounded">
          {uploading ? <><span className="btn-spinner" />Bhej raha hai…</> : 'Screenshot Bhejein'}
        </button>
        {payMsg && <div className="text-xs text-gray-700">{payMsg}</div>}
        {myPayments.length > 0 && (
          <div className="space-y-1">
            {myPayments.map(p => (
              <div key={p.id} className="text-xs border rounded px-2 py-1 bg-white">
                {new Date(p.createdAt).toLocaleDateString()} · Rs.{p.amountClaimed ?? '—'} · {p.method} · <b>{p.status}</b>
                {p.status === 'confirmed' && p.activatedUntil ? ` · active till ${new Date(p.activatedUntil).toLocaleDateString()}` : ''}
              </div>
            ))}
          </div>
        )}
      </div>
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
          <div className="font-semibold pt-2">Subscription Payments (Rs.999)</div>
          <div className="text-xs text-gray-600">Seller ke bheje hue payment screenshots. Screenshot dekh kar Confirm karein — seller 30 din ke liye active ho jayega aur record save rahega.</div>
          <div className="space-y-1">
            {adminPayments.map(p => (
              <div key={p.id} className="text-sm border rounded px-2 py-1 bg-white space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex-1 min-w-0">
                    <span className="font-medium">{p.email}</span>
                    <span className="text-xs text-gray-500"> · Rs.{p.amountClaimed ?? '—'} · {p.method}{p.transactionId ? ` · Txn ${p.transactionId}` : ''} · {new Date(p.createdAt).toLocaleString()} · <b>{p.status}</b></span>
                  </div>
                  <button onClick={() => viewPaymentImage(p.id)} className="px-2 py-1 text-xs bg-gray-600 text-white rounded">Screenshot Dekhein</button>
                  {p.status === 'pending' && <button onClick={() => decidePayment(p.id, 'confirm')} disabled={!!deciding} aria-busy={deciding === `${p.id}:confirm`} className="px-2 py-1 text-xs bg-green-600 hover:bg-green-500 active:bg-green-700 text-white rounded">{deciding === `${p.id}:confirm` ? <><span className="btn-spinner" />Confirm ho raha hai…</> : 'Confirm — 30 din'}</button>}
                  {p.status === 'pending' && <button onClick={() => decidePayment(p.id, 'reject')} disabled={!!deciding} aria-busy={deciding === `${p.id}:reject`} className="px-2 py-1 text-xs bg-red-600 hover:bg-red-500 active:bg-red-700 text-white rounded">{deciding === `${p.id}:reject` ? <><span className="btn-spinner" />Reject ho raha hai…</> : 'Reject'}</button>}
                </div>
                {p.warning && <div className="text-xs text-amber-700">⚠️ {p.warning}</div>}
                {payImages[p.id] && <img src={payImages[p.id]} alt="Payment screenshot" className="max-w-full rounded border" />}
              </div>
            ))}
            {adminPayments.length === 0 && <div className="text-xs text-gray-500">Abhi koi subscription payment nahi ayi.</div>}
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
          <button onClick={() => setShowUpgrade(s => !s)} className="px-3 py-1.5 bg-indigo-600 text-white text-sm rounded">{me.plan === 'trial' ? 'Upgrade Now' : 'Pro'}</button>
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
