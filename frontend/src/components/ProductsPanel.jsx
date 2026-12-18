import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

export default function ProductsPanel() {
  const { api, user } = useAuth()
  const [products, setProducts] = useState([])
  const [form, setForm] = useState({ name: '', price: '', stock: '', category: '', keywords: '' })
  const [msg, setMsg] = useState('')
  const [importFile, setImportFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [importResult, setImportResult] = useState(null)
  const [importing, setImporting] = useState(false)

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

  const downloadTemplate = () => {
    const csv = 'Product Name,Price,Description,Category,Stock,Product Image URL\nKale Suit,2500,"Cotton suit, black colour",Kapray,10,https://example.com/kale-suit.jpg\nSafed Kurta,1800,,Kapray,5,\n'
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'wrapai-products-template.csv'; a.click()
    URL.revokeObjectURL(url)
  }
  const doPreview = async (file) => {
    setImportFile(file); setPreview(null); setImportResult(null)
    if (!file) return
    try {
      const fd = new FormData(); fd.append('file', file)
      const { data } = await api.post(`/products/${user.id}/import/preview`, fd)
      setPreview(data)
    } catch (e) { setMsg(e?.response?.data?.error || 'Preview failed') }
  }
  const doImport = async () => {
    if (!importFile) return
    setImporting(true)
    try {
      const fd = new FormData(); fd.append('file', importFile)
      const { data } = await api.post(`/products/${user.id}/import`, fd)
      setImportResult(data); setPreview(null); setImportFile(null); load()
    } catch (e) { setMsg(e?.response?.data?.error || 'Import failed') }
    setImporting(false)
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
      <div className="border-t pt-3 space-y-2">
        <div className="font-medium text-sm">Excel / CSV se Products Import</div>
        <div className="text-xs text-gray-500">.csv ya .xlsx file dein (zyada se zyada 2 MB, 1000 products). Duplicate products skip ho jayenge, purane products overwrite nahi honge.</div>
        <div className="flex flex-wrap gap-2">
          <label className="px-3 py-2 bg-emerald-600 text-white rounded cursor-pointer text-sm">
            Import Products
            <input type="file" accept=".csv,.xlsx" className="hidden" onChange={(e) => doPreview(e.target.files?.[0])} />
          </label>
          <button onClick={downloadTemplate} className="px-3 py-2 border rounded text-sm">Sample Template Download</button>
        </div>
        {preview && (
          <div className="text-sm space-y-2">
            <div>{preview.validCount} products import ke liye tayyar hain (kul {preview.total} rows).</div>
            {preview.preview.length > 0 && (
              <div className="overflow-x-auto border rounded">
                <table className="w-full text-xs">
                  <thead><tr className="bg-gray-100 text-left"><th className="p-1">Product Name</th><th className="p-1">Price</th><th className="p-1">Category</th><th className="p-1">Stock</th></tr></thead>
                  <tbody>{preview.preview.map((p) => (
                    <tr key={p.row} className="border-t"><td className="p-1">{p.name}</td><td className="p-1">Rs. {p.price}</td><td className="p-1">{p.category}</td><td className="p-1">{p.stock}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            {preview.errors.map((e, i) => <div key={'e' + i} className="text-xs text-red-600">Row {e.row}: {e.error}</div>)}
            {preview.duplicates.map((e, i) => <div key={'d' + i} className="text-xs text-amber-600">Row {e.row}: {e.name} — {e.error}</div>)}
            <button onClick={doImport} disabled={importing || preview.validCount === 0} className="px-3 py-2 bg-indigo-600 text-white rounded disabled:opacity-50">
              {importing ? 'Import ho raha hai…' : `${preview.validCount} Products Import Karein`}
            </button>
          </div>
        )}
        {importResult && (
          <div className="text-sm text-emerald-700">
            Import mukammal: {importResult.inserted} add hue, {importResult.skipped} duplicate skip, {importResult.failed} fail.
          </div>
        )}
      </div>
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
