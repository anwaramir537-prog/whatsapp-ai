import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

export default function UdhaarPanel() {
  const { api, user } = useAuth()
  const [entries, setEntries] = useState([])
  const [total, setTotal] = useState(0)
  const [msg, setMsg] = useState('')
  const [form, setForm] = useState({ customerName: '', phone: '', amount: '', note: '', dueDate: '' })

  const load = async () => {
    try {
      const { data } = await api.get(`/udhaar/${user.id}`)
      setEntries(data.entries || [])
      setTotal(data.totalPending || 0)
    } catch {}
  }
  useEffect(() => { load() }, [])

  const add = async () => {
    try {
      await api.post(`/udhaar/${user.id}`, form)
      setForm({ customerName: '', phone: '', amount: '', note: '', dueDate: '' })
      setMsg('Udhaar save ho gaya. Due date par bot khud reminder bhejega.')
      load()
    } catch (e) { setMsg(e?.response?.data?.error || 'Save failed') }
  }

  const act = async (fn, okMsg) => {
    try { await fn(); setMsg(okMsg); load() }
    catch (e) { setMsg(e?.response?.data?.error || 'Failed') }
  }

  const input = 'border rounded px-3 py-2 w-full text-sm'
  return (
    <div className="p-4 border rounded bg-white space-y-4">
      <div className="flex items-center justify-between">
        <div className="font-semibold">💸 Udhaar Wasooli</div>
        <div className="text-sm text-rose-600 font-medium">Total baqi: Rs. {Number(total).toLocaleString()}</div>
      </div>
      <div className="text-sm text-gray-600">
        Customer ka udhaar yahan likhein. Due date par bot polite WhatsApp reminder bhejega,
        phir har 3 din baad (max 5 dafa). Ada ho jaye to "Ada ho gaya" dabayein.
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input className={input} placeholder="Customer ka naam" value={form.customerName}
          onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
        <input className={input} placeholder="Mobile number (03xx-xxxxxxx)" value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <input className={input} placeholder="Raqam (Rs.)" type="number" value={form.amount}
          onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        <input className={input} type="date" value={form.dueDate}
          onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
        <input className={input} placeholder="Note (maslan: kapray, dawai)" value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })} />
        <button onClick={add} className="bg-emerald-600 text-white rounded px-4 py-2 text-sm font-medium">
          Udhaar Add Karein
        </button>
      </div>
      {msg && <div className="text-sm text-emerald-700">{msg}</div>}
      {entries.length === 0 && <div className="text-sm text-gray-500">Abhi koi udhaar nahi likha.</div>}
      {entries.map((e) => (
        <div key={e._id} className={`border rounded p-3 text-sm space-y-1 ${e.status === 'paid' ? 'opacity-50' : ''}`}>
          <div className="flex justify-between">
            <span className="font-medium">{e.customerName}</span>
            <span className="font-semibold">Rs. {Number(e.amount).toLocaleString()}</span>
          </div>
          <div className="text-gray-600">
            {e.phone} · Due: {new Date(e.dueDate).toLocaleDateString()} · Reminders: {e.remindersSent}/5
            {e.note ? ` · ${e.note}` : ''}
          </div>
          {e.status === 'pending' ? (
            <div className="flex gap-2 pt-1">
              <button className="bg-emerald-600 text-white rounded px-3 py-1 text-xs"
                onClick={() => act(() => api.put(`/udhaar/${user.id}/${e._id}`, { status: 'paid' }), 'Ada shuda mark ho gaya')}>
                Ada ho gaya
              </button>
              <button className="bg-amber-500 text-white rounded px-3 py-1 text-xs"
                onClick={() => act(() => api.post(`/udhaar/${user.id}/${e._id}/remind`), 'Reminder bhej diya')}>
                Abhi reminder bhejo
              </button>
              <button className="bg-gray-200 rounded px-3 py-1 text-xs"
                onClick={() => act(() => api.delete(`/udhaar/${user.id}/${e._id}`), 'Delete ho gaya')}>
                Delete
              </button>
            </div>
          ) : (
            <div className="text-xs text-emerald-700">✅ Ada ho gaya {e.paidAt ? new Date(e.paidAt).toLocaleDateString() : ''}</div>
          )}
        </div>
      ))}
    </div>
  )
}
