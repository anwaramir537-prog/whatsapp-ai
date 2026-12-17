import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

// Honest analytics (2026-12-17): every number here is a real database
// count from GET /chat/analytics/:userId. No invented percentages — a
// share always shows its denominator, and "—" when there is no data.
const SOURCE_LABELS = [
  ['faq', 'FAQ se jawab'],
  ['ai', 'AI jawab'],
  ['fallback', 'Fallback jawab (is update ke baad se alag ginti)'],
  ['manual', 'Purane manual/system jawab (alag alag record nahi tha)'],
  ['order', 'Order flow jawab'],
  ['care', 'Customer care / handover jawab'],
  ['media', 'Product photo/video'],
  ['link', 'Business link'],
  ['hook', 'Welcome hook'],
  ['welcome-voice', 'Welcome voice note'],
  ['unknown', 'Source record nahi (purana data)'],
]

const STATUS_LABELS = [
  ['new', 'Naye (pending)'],
  ['confirmed', 'Confirmed'],
  ['shipped', 'Shipped'],
  ['delivered', 'Delivered'],
  ['cancelled', 'Cancelled'],
]

function shareText(share) {
  if (!share || share.percent === null || share.percent === undefined) return '—'
  return `${share.percent}% (${share.numerator} / ${share.denominator} bot jawab)`
}

export default function AnalyticsPanel() {
  const { api, user } = useAuth()
  const [data, setData] = useState(null)
  const [days, setDays] = useState(7)
  const [err, setErr] = useState('')

  const load = async () => {
    try {
      const { data } = await api.get(`/chat/analytics/${user.id}`)
      setData(data)
      setErr('')
    } catch (e) {
      setErr(e?.response?.data?.error || 'Analytics load nahi hua, dobara try karein')
    }
  }
  useEffect(() => { load() }, [])

  const w = data?.windows?.[days] || data?.windows?.[String(days)]
  const m = w?.messages
  const o = w?.orders
  const lowData = !m || m.totalMessages < 10

  const card = (icon, label, value, hint) => (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
      <div className="text-lg mb-1">{icon}</div>
      <div className="text-2xl font-bold text-gray-900">{value}</div>
      <div className="text-sm font-medium text-gray-700">{label}</div>
      {hint && <div className="text-[11px] text-gray-400 mt-0.5">{hint}</div>}
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div className="font-semibold">Analytics — asal numbers</div>
            <div className="text-xs text-gray-500">Ye sab aap ke asal record ki ginti hai, andaza nahi.</div>
          </div>
          <div className="flex items-center gap-2">
            {[7, 30].map((d) => (
              <button
                key={d}
                onClick={() => setDays(d)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${days === d ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700'}`}
              >
                Pichhle {d} din
              </button>
            ))}
            <button onClick={load} className="text-sm text-indigo-600 underline">Refresh</button>
          </div>
        </div>
        {err && <div className="text-sm text-red-600 mt-3">{err}</div>}
        {!data && !err && <div className="text-sm text-gray-500 mt-3">Load ho raha hai…</div>}
        {data && lowData && (
          <div className="mt-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2 text-sm">
            Abhi data kam hai — pichhle {days} din mein sirf {m?.totalMessages || 0} messages record hue hain.
            Jaise jaise customers ayenge, ye numbers khud barhte jayenge.
          </div>
        )}
      </div>

      {w && (
        <>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            {card('💬', 'Total Messages', m.totalMessages, `pichhle ${days} din · customer + bot`)}
            {card('🧑', 'Customer Messages', m.customerMessages, `pichhle ${days} din`)}
            {card('🤖', 'Bot Jawab', m.botReplies, `pichhle ${days} din · auto-reply`)}
            {card('👥', 'Customers', w.uniqueCustomers, `pichhle ${days} din mein likhne wale`)}
            {card('❓', 'FAQ Jawab', m.faqMatched, `bot jawab ka ${shareText(m.faqShareOfBotReplies)}`)}
            {card('🧠', 'AI Jawab', m.aiReplies, `pichhle ${days} din`)}
            {card('↩️', 'Fallback Jawab', m.fallbackReplies, `bot jawab ka ${shareText(m.fallbackShareOfBotReplies)}`)}
            {card('🛒', 'Total Orders', o.totalOrders, `pichhle ${days} din mein bane`)}
            {card('✅', 'Confirmed Orders', o.confirmedOrders, 'abhi confirmed status par')}
            {card('💰', 'Confirmed Revenue', `Rs. ${Number(o.confirmedRevenue || 0).toLocaleString('en-US')}`,
              'sirf confirmed orders ka total — shipped/delivered shamil nahi')}
          </div>
          {o.confirmedWithoutTotal > 0 && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2 text-sm">
              {o.confirmedWithoutTotal} confirmed order(s) ka total record nahi hai, is liye wo revenue mein shamil nahi.
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
              <div className="font-semibold mb-2">Bot jawab kis kisam ke? (pichhle {days} din)</div>
              <div className="text-sm space-y-1">
                {SOURCE_LABELS.filter(([k]) => (m.bySource?.[k] || 0) > 0).map(([k, label]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <span className="text-gray-600">{label}</span>
                    <b>{m.bySource[k]}</b>
                  </div>
                ))}
                {m.botReplies === 0 && <div className="text-gray-500">Abhi bot ne koi jawab record nahi kiya.</div>}
              </div>
              <div className="text-[11px] text-gray-400 mt-3">
                Fallback, order aur care ki alag ginti is update ke baad se shuru hai; purane jawab
                "purane manual/system" mein hain kyun ke us waqt alag record nahi hota tha.
              </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
              <div className="font-semibold mb-2">Orders ki halat (pichhle {days} din mein bane)</div>
              <div className="text-sm space-y-1">
                {STATUS_LABELS.map(([k, label]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <span className="text-gray-600">{label}</span>
                    <b>{o.byStatus?.[k] || 0}</b>
                  </div>
                ))}
              </div>
              <div className="font-semibold mt-4 mb-2">Bot ne jin FAQ sawalon se sab se zyada jawab diya</div>
              {(w.topFaqQuestions || []).length === 0 ? (
                <div className="text-sm text-gray-500">
                  Abhi ye ginti shuru hui hai — jab bot FAQ se jawab dega, sawal yahan ana shuru ho jayenge.
                </div>
              ) : (
                <div className="text-sm space-y-1">
                  {w.topFaqQuestions.map((t) => (
                    <div key={t.question} className="flex justify-between gap-3">
                      <span className="text-gray-600">{t.question}</span>
                      <b>{t.count}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
