import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

const STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled']

export default function OrdersPanel() {
  const { api, user } = useAuth()
  const [orders, setOrders] = useState([])
  const [msg, setMsg] = useState('')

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
    } catch (e) {
      setMsg(e?.response?.data?.error || 'Update failed')
    }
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
          <div className="font-medium">{o.product}</div>
          <div>{o.customerName} · {String(o.contactId || '').split('@')[0]}</div>
          <div className="text-gray-600">{o.address}</div>
          <div className="text-xs text-gray-500">{new Date(o.createdAt).toLocaleString()}</div>
          <select value={o.status} onChange={(e) => setStatus(o._id, e.target.value)} className="border rounded px-2 py-1">
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      ))}
      {msg && <div className="text-xs text-red-600">{msg}</div>}
    </div>
  )
}
