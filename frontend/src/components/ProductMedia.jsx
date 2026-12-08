import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

export default function ProductMedia() {
  const { api, user } = useAuth()
  const [items, setItems] = useState([])
  const [name, setName] = useState('')
  const [keywords, setKeywords] = useState('')
  const [caption, setCaption] = useState('')
  const [file, setFile] = useState(null)
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)

  const load = async () => {
    try {
      const { data } = await api.get(`/media/${user.id}`)
      setItems(data.items || [])
    } catch { setItems([]) }
  }

  const upload = async () => {
    if (!name.trim()) { setStatus('Product name is required'); return }
    if (!file) { setStatus('Choose a photo or video first'); return }
    const form = new FormData()
    form.append('file', file)
    form.append('name', name.trim())
    form.append('keywords', keywords.trim())
    form.append('caption', caption.trim())
    setLoading(true)
    setStatus('Uploading…')
    try {
      await api.post(`/media/${user.id}`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
      setName(''); setKeywords(''); setCaption(''); setFile(null)
      setStatus('Uploaded. Customers asking for this product will now get the media automatically.')
      await load()
    } catch (e) { setStatus(e?.response?.data?.error || 'Upload failed') }
    finally { setLoading(false) }
  }

  const del = async (id) => {
    try { await api.delete(`/media/${user.id}/${id}`); await load() } catch {}
  }

  useEffect(()=>{ load() }, [])

  return (
    <div className="p-4 border rounded bg-white space-y-2">
      <div className="font-semibold">Product Media (Photos / Videos)</div>
      <div className="text-xs text-gray-600">Upload a product photo or short video. When a customer asks for it on WhatsApp — e.g. "A9 Camera ki picture bhejo" — the bot sends it automatically. Tip: add the short words customers actually use as keywords (e.g. camera, sneakers).</div>
      <input className="border rounded px-2 py-1 w-full" placeholder="Product name (e.g. A9 Camera)" value={name} onChange={e=>setName(e.target.value)} />
      <input className="border rounded px-2 py-1 w-full" placeholder="Extra keywords, comma separated (optional)" value={keywords} onChange={e=>setKeywords(e.target.value)} />
      <input className="border rounded px-2 py-1 w-full" placeholder="Caption sent with the media (optional)" value={caption} onChange={e=>setCaption(e.target.value)} />
      <div className="text-xs text-gray-600">Photo or video (max 12 MB): <input type="file" accept="image/*,video/*" onChange={e=>setFile(e.target.files?.[0] || null)} /></div>
      <button onClick={upload} disabled={loading} className="px-3 py-2 bg-indigo-600 text-white rounded disabled:opacity-50">{loading ? 'Uploading…' : 'Upload Media'}</button>
      {status && <div className="text-xs text-gray-700">{status}</div>}
      <div className="divide-y">
        {items.map(it => (
          <div key={it._id} className="py-2 flex items-center gap-2 text-sm">
            <span className="text-xs px-2 py-1 border rounded">{it.kind === 'video' ? 'Video' : 'Photo'}</span>
            <span className="flex-1">{it.name} <span className="text-xs text-gray-500">({Math.max(1, Math.round((it.size || 0) / 1024))} KB)</span></span>
            <button onClick={()=>del(it._id)} className="px-2 py-1 border rounded text-red-600">Delete</button>
          </div>
        ))}
        {items.length === 0 && <div className="text-xs text-gray-500">No product media yet.</div>}
      </div>
    </div>
  )
}
