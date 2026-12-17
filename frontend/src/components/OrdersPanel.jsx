import React, { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

const STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'pending_contact']

const money = (v) => (v == null || v === '' ? '—' : `Rs. ${Number(v).toLocaleString()}`)
const when = (v) => (v ? new Date(v).toLocaleString() : '—')

function DetailRow({ label, children }) {
  return (
    <div className="flex gap-2">
      <div className="w-28 shrink-0 text-gray-500">{label}</div>
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}

export default function OrdersPanel() {
  const { api, user } = useAuth()
  const [orders, setOrders] = useState([])
  const [msg, setMsg] = useState('')
  const [expandedId, setExpandedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const expandedRef = useRef(null)

  const load = async () => {
    try {
      const { data } = await api.get(`/orders/${user.id}`)
      setOrders(data.orders || [])
    } catch {}
  }
  useEffect(() => { load() }, [])

  const setStatus = async (id, status) => {
    try {
      await api.put(`/orders/${user.id}/${id}`, { status })
      setOrders((os) => os.map((o) => (o._id === id ? { ...o, status } : o)))
      setDetail((d) => (d && d._id === id ? { ...d, status } : d))
    } catch (e) {
      setMsg(e?.response?.data?.error || 'Update failed')
    }
  }

  // Expand a row into its full detail. Fetches the single order fresh from
  // the API; if that fails, falls back to the list data already on screen.
  const toggleDetail = async (o) => {
    if (expandedId === o._id) {
      expandedRef.current = null
      setExpandedId(null)
      setDetail(null)
      return
    }
    expandedRef.current = o._id
    setExpandedId(o._id)
    setDetail(o)
    setDetailLoading(true)
    try {
      const { data } = await api.get(`/orders/${user.id}/${o._id}`)
      if (data.order) {
        if (expandedRef.current === o._id) setDetail(data.order)
        setOrders((os) => os.map((x) => (x._id === o._id ? data.order : x)))
      }
    } catch {
      // List data stays visible — detail is still useful without a refresh.
    } finally {
      if (expandedRef.current === o._id) setDetailLoading(false)
    }
  }

  const renderDetail = (o) => {
    const d = detail && detail._id === o._id ? detail : o
    const phone = d.phone || String(d.contactId || '').split('@')[0]
    return (
      <div className="mt-2 border-t pt-2 space-y-1">
        {detailLoading && <div className="text-xs text-gray-500">Detail load ho rahi hai…</div>}
        <DetailRow label="Order No.">{d.orderNumber || '—'}</DetailRow>
        <DetailRow label="Customer">{d.customerName || '—'}</DetailRow>
        <DetailRow label="Phone">{phone || '—'}</DetailRow>
        <DetailRow label="Address">{d.address || '—'}</DetailRow>
        <DetailRow label="Product">{d.product || '—'}</DetailRow>
        <DetailRow label="Quantity">{d.quantity ?? 1}</DetailRow>
        <DetailRow label="Unit price">{money(d.unitPrice)}</DetailRow>
        <DetailRow label="Total">{money(d.total)}</DetailRow>
        {/* Payment status only when the order actually carries the field. */}
        {d.paymentStatus ? <DetailRow label="Payment">{d.paymentStatus}</DetailRow> : null}
        <DetailRow label="Status">
          <select value={d.status} onChange={(e) => setStatus(d._id, e.target.value)} className="border rounded px-2 py-1">
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </DetailRow>
        {d.notes ? <DetailRow label="Notes">{d.notes}</DetailRow> : null}
        {Array.isArray(d.history) && d.history.length > 0 && (
          <DetailRow label="History">
            <div className="space-y-0.5">
              {d.history.map((h, i) => (
                <div key={i} className="text-xs text-gray-600">
                  {typeof h === 'string' ? h : `${h.status || h.event || ''} ${h.at || h.createdAt ? `· ${when(h.at || h.createdAt)}` : ''}`}
                </div>
              ))}
            </div>
          </DetailRow>
        )}
        <DetailRow label="Order date">{when(d.createdAt)}</DetailRow>
        <DetailRow label="Last updated">{when(d.updatedAt)}</DetailRow>
      </div>
    )
  }

  return (
    <div className="p-4 border rounded bg-white space-y-3">
      <div className="flex items-center justify-between">
        <div className="font-semibold">Orders ({orders.length})</div>
        <button onClick={load} className="text-sm text-indigo-600 underline">Refresh</button>
      </div>
      {orders.length === 0 && (
        <div className="text-sm text-gray-600">Abhi koi order nahi. Jab customer WhatsApp par "order karna hai" likhega, bot naam/address le kar order yahan save kar dega.</div>
      )}
      {orders.map((o) => (
        <div key={o._id} className="border rounded p-3 text-sm space-y-1">
          <div className="font-medium">
            {o.product}
            {o.orderNumber ? <span className="text-gray-500 font-normal"> · {o.orderNumber}</span> : null}
            {o.total != null ? <span className="text-gray-500 font-normal"> · {money(o.total)}</span> : null}
          </div>
          <div>{o.customerName} · {String(o.contactId || '').split('@')[0]}</div>
          <div className="text-gray-600">{o.address}</div>
          <div className="text-xs text-gray-500">{new Date(o.createdAt).toLocaleString()}</div>
          <div className="text-xs">
            {o.paymentStatus === 'paid' && <span className="text-emerald-700 font-medium">✅ Payment confirm (paid)</span>}
            {o.paymentStatus === 'pending_verification' && <span className="text-amber-600 font-medium">🧾 Payment screenshot pending — upar confirm/reject karein</span>}
            {(!o.paymentStatus || o.paymentStatus === 'unpaid') && <span className="text-gray-500">Payment: unpaid</span>}
          </div>
          <div className="flex items-center gap-3">
            <select value={o.status} onChange={(e) => setStatus(o._id, e.target.value)} className="border rounded px-2 py-1">
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button onClick={() => toggleDetail(o)} className="text-sm text-indigo-600 underline">
              {expandedId === o._id ? 'Detail band karein' : 'Detail dekhein'}
            </button>
          </div>
          {expandedId === o._id && renderDetail(o)}
        </div>
      ))}
      {msg && <div className="text-xs text-red-600">{msg}</div>}
    </div>
  )
}
