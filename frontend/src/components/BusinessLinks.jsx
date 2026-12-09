import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

export default function BusinessLinks() {
  const { api, user } = useAuth()
  const [items, setItems] = useState([])
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  const [keywords, setKeywords] = useState('')
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)

  const load = async () => {
    try {
      const { data } = await api.get(`/links/${user.id}`)
      setItems(data.items || [])
    } catch { setItems([]) }
  }

  const add = async () => {
    if (!label.trim()) { setStatus('Link name is required'); return }
    if (!url.trim()) { setStatus('Paste the link (URL) first'); return }
    setLoading(true)
    setStatus('Saving…')
    try {
      await api.post(`/links/${user.id}`, { label: label.trim(), url: url.trim(), keywords: keywords.trim() })
      setLabel(''); setUrl(''); setKeywords('')
      setStatus('Saved. Customers asking for this link will now get it automatically.')
      await load()
    } catch (e) { setStatus(e?.response?.data?.error || 'Save failed') }
    finally { setLoading(false) }
  }

  const del = async (id) => {
    try { await api.delete(`/links/${user.id}/${id}`); await load() } catch {}
  }

  useEffect(()=>{ load() }, [])

  return (
    <div className="p-4 border rounded bg-white space-y-2">
      <div className="font-semibold">Business Links (Website / Pages)</div>
      <div className="text-xs text-gray-600">Save your website, Facebook page, Daraz store or shop location links. When a customer asks on WhatsApp — e.g. "website ka link bhejo" — the bot sends the matching link automatically. Tip: add the words customers actually use as keywords (e.g. order, buy, location).</div>
      <input className="border rounded px-2 py-1 w-full" placeholder="Link name (e.g. Website, Facebook Page, Daraz Store)" value={label} onChange={e=>setLabel(e.target.value)} />
      <input className="border rounded px-2 py-1 w-full" placeholder="Link / URL (e.g. https://yourshop.com)" value={url} onChange={e=>setUrl(e.target.value)} />
      <input className="border rounded px-2 py-1 w-full" placeholder="Keywords, comma separated (e.g. order, buy, shop)" value={keywords} onChange={e=>setKeywords(e.target.value)} />
      <button onClick={add} disabled={loading} className="px-3 py-2 bg-indigo-600 text-white rounded disabled:opacity-50">{loading ? 'Saving…' : 'Save Link'}</button>
      {status && <div className="text-xs text-gray-600">{status}</div>}
      <div className="space-y-1">
        {items.length === 0 && <div className="text-xs text-gray-500">No links saved yet.</div>}
        {items.map(it => (
          <div key={it._id} className="flex items-center gap-2 text-sm border rounded px-2 py-1">
            <div className="flex-1 min-w-0">
              <span className="font-medium">{it.label}</span>
              <div className="text-xs text-indigo-700 break-all">{it.url}</div>
              {it.keywords?.length > 0 && <div className="text-[10px] text-gray-500">{it.keywords.join(', ')}</div>}
            </div>
            <button onClick={()=>del(it._id)} className="px-2 py-1 text-xs bg-red-50 text-red-700 border border-red-200 rounded">Delete</button>
          </div>
        ))}
      </div>
    </div>
  )
}
