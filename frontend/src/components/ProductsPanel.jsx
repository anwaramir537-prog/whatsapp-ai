import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

export default function ProductsPanel() {
  const { api, user } = useAuth()
  const [products, setProducts] = useState([])
  const [form, setForm] = useState({ name: '', price: '', stock: '', category: '', keywords: '' })
  const [msg, setMsg] = useState('')

  const load = async () => {
    try {
      const { data } = await api.get(`/products/${user.id}`)
      setProducts(data.products || [])
    } catch {}
  }
  useEffect(() => { load() }, [])

  const add = async () => {
    if (!form.name.trim()) return
    try {
      await api.post(`/products/${user.id}`, form)
      setForm({ name: '', price: '', stock: '', category: '', keywords: '' })
      load()
    } catch (e) { setMsg(e?.response?.data?.error || 'Add failed') }
  }
  const setStock = async (p, stock) => {
    try {
      await api.put(`/products/${user.id}/${p._id}`, { stock })
      setProducts((ps) => ps.map((x) => (x._id === p._id ? { ...x, stock } : x)))
    } catch {}
  }
  const remove = async (p) => {
    try { await api.delete(`/products/${user.id}/${p._id}`); load() } catch {}
  }

  const inp = 'border rounded px-2 py-1 w-full text-sm'
  return (
    <div className="p-4 border rounded bg-white space-y-3">
      <div className="font-semibold">Products & Stock ({products.length})</div>
      <div className="text-xs text-gray-500">Yahan product aur stock dal dein. Customer pooche "available hai?" to bot yahin se jawab dega.</div>
      <input className={inp} placeholder="Product naam (e.g. Red Suit)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        <input className={inp} placeholder="Price (Rs.)" type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
        <input className={inp} placeholder="Stock" type="number" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
      </div>
      <input className={inp} placeholder="Category / keywords (e.g. suit, kapray, red)" value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} />
      <button onClick={add} className="px-3 py-2 bg-indigo-600 text-white rounded">Product Add Karein</button>
      {products.map((p) => (
        <div key={p._id} className="border rounded p-3 text-sm flex items-center justify-between gap-2">
          <div>
            <div className="font-medium">{p.name}</div>
            <div className="text-gray-600">Rs. {p.price} · Stock: {p.stock}
              {p.stock === 0 && <span className="ml-2 px-2 py-0.5 rounded bg-red-100 text-red-700 text-xs font-medium">Stock Khatam</span>}
              {p.stock > 0 && p.stock <= 5 && <span className="ml-2 px-2 py-0.5 rounded bg-amber-100 text-amber-700 text-xs font-medium">Low Stock</span>}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => setStock(p, Math.max(0, p.stock - 1))} className="px-2 py-1 border rounded">−</button>
            <button onClick={() => setStock(p, p.stock + 1)} className="px-2 py-1 border rounded">+</button>
            <button onClick={() => remove(p)} className="px-2 py-1 border rounded text-red-600">Delete</button>
          </div>
        </div>
      ))}
      {msg && <div className="text-xs text-red-600">{msg}</div>}
    </div>
  )
}
