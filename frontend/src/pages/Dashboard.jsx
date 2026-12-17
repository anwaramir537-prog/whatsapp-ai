import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useNavigate } from 'react-router-dom'
import WhatsAppConnect from '../components/WhatsAppConnect'
import ChatWindow from '../components/ChatWindow'
import FAQUpload from '../components/FAQUpload'
import SettingsPanel from '../components/SettingsPanel'
import OrdersPanel from '../components/OrdersPanel'
import AgentPanel from '../components/AgentPanel'
import PaymentProofsPanel from '../components/PaymentProofsPanel'
import AnalyticsPanel from '../components/AnalyticsPanel'
import UdhaarPanel from '../components/UdhaarPanel'
import ProductsPanel from '../components/ProductsPanel'
import AIChat from '../components/AIChat'
import FAQManager from '../components/FAQManager'
import ProductMedia from '../components/ProductMedia'
import BusinessLinks from '../components/BusinessLinks'
import PlanBanner from '../components/PlanBanner'
import SEO from '../components/SEO'

const TABS = [
  { id: 'overview', label: 'Overview', icon: '🏠' },
  { id: 'analytics', label: 'Analytics', icon: '📊' },
  { id: 'agent', label: 'Agent', icon: '🤖' },
  { id: 'orders', label: 'Orders', icon: '🛒' },
  { id: 'udhaar', label: 'Udhaar', icon: '💸' },
  { id: 'products', label: 'Products', icon: '📦' },
  { id: 'faq', label: 'FAQ', icon: '❓' },
  { id: 'media', label: 'Media & Links', icon: '🎬' },
  { id: 'chat', label: 'Chat Test', icon: '💬' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
]

export default function Dashboard() {
  const { api, user, logout } = useAuth()
  const nav = useNavigate()
  const [analytics, setAnalytics] = useState({ total: 0, faq: 0, ai: 0, manual: 0 })
  const [counts, setCounts] = useState({ orders: 0, pending: 0, products: 0, paymentPending: 0 })
  const [waStatus, setWaStatus] = useState('checking')
  const [tab, setTab] = useState('overview')

  useEffect(() => {
    const check = async () => {
      try {
        const { data } = await api.get(`/whatsapp/status/${user.id}`)
        setWaStatus(data?.status || 'disconnected')
        if (data?.status !== 'connected') nav('/link-whatsapp')
      } catch (_) {
        setWaStatus('disconnected')
        nav('/link-whatsapp')
      }
    }
    check()
  }, [])

  useEffect(() => {
    const load = async () => {
      try {
        const { data } = await api.get(`/chat/analytics/${user.id}`)
        setAnalytics(data?.totals || { total: 0, faq: 0, ai: 0, manual: 0 })
      } catch {}
      try {
        const { data } = await api.get(`/orders/${user.id}`)
        const orders = data?.orders || []
        setCounts((c) => ({ ...c, orders: orders.length, pending: orders.filter((o) => o.status === 'new').length }))
      } catch {}
      try {
        const { data } = await api.get(`/payment-proofs/${user.id}`, { params: { status: 'pending' } })
        setCounts((c) => ({ ...c, paymentPending: (data?.proofs || []).length }))
      } catch {}
      try {
        const { data } = await api.get(`/products/${user.id}`)
        setCounts((c) => ({ ...c, products: (data?.products || []).length }))
      } catch {}
    }
    load()
    const interval = setInterval(load, 15000)
    return () => clearInterval(interval)
  }, [])

  const card = (icon, label, value, hint, gradient, target) => (
    <div onClick={target ? () => setTab(target) : undefined} className={`bg-white rounded-2xl shadow-sm border border-gray-100 p-4 hover:shadow-md transition ${target ? 'cursor-pointer active:scale-[0.98]' : ''}`}>
      <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} text-white flex items-center justify-center text-lg mb-2`}>{icon}</div>
      <div className="text-3xl font-bold text-gray-900">{value}</div>
      <div className="text-sm font-medium text-gray-700">{label}</div>
      {hint && <div className="text-[11px] text-gray-400 mt-0.5">{hint}</div>}
    </div>
  )

  const navBtn = (t, mobile) => (
    <button
      key={t.id}
      onClick={() => setTab(t.id)}
      className={
        mobile
          ? `flex flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium border-t-2 ${tab === t.id ? 'text-emerald-600 border-emerald-600 bg-emerald-50' : 'text-gray-500 border-transparent'}`
          : `w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-left transition ${
              tab === t.id ? 'bg-emerald-600 text-white shadow' : 'text-gray-700 hover:bg-emerald-50'
            }`
      }
    >
      <span className={mobile ? 'text-xl' : 'text-lg'}>{t.icon}</span>
      <span>{t.label}</span>
    </button>
  )

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50/60 to-white">
      <SEO title="Dashboard — Wrap AI" description="Manage FAQs, WhatsApp sessions, AI settings and analytics." />
      <div className="max-w-7xl mx-auto flex gap-5 px-3 sm:px-5 py-4 pb-32 lg:pb-8">
        <aside className="hidden lg:flex flex-col w-60 shrink-0">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sticky top-4">
            <div className="font-bold text-lg text-emerald-700">WRAP AI</div>
            <div className="text-[11px] text-gray-400 mb-4">Powered by NOORVIA ENTERPRISE</div>
            <nav className="space-y-1">{TABS.map((t) => navBtn(t, false))}</nav>
          </div>
        </aside>

        <main className="flex-1 min-w-0 space-y-4">
          <div className="bg-gradient-to-r from-emerald-700 via-teal-600 to-emerald-500 rounded-2xl text-white p-5 shadow">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xl font-bold">Wrap AI Dashboard</div>
                <div className="text-sm text-emerald-100">Welcome, {user?.name}</div>
                <div className="mt-2 inline-flex items-center gap-2 bg-white/15 rounded-full px-3 py-1 text-xs">
                  <span className={`w-2 h-2 rounded-full ${waStatus === 'connected' ? 'bg-green-300' : 'bg-red-300'}`} />
                  WhatsApp {waStatus === 'connected' ? 'Connected' : waStatus}
                </div>
              </div>
              <button onClick={logout} className="px-3 py-2 bg-white/15 hover:bg-white/25 rounded-lg text-sm">Logout</button>
            </div>
          </div>

          <PlanBanner />

          {tab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                {card('💬', 'Total Messages', analytics.total, 'pichhle 7 din · customer + bot', 'from-emerald-500 to-teal-500', 'chat')}
                {card('❓', 'FAQ Jawab', analytics.faq, 'pichhle 7 din · aap ki FAQ se', 'from-teal-500 to-cyan-500', 'faq')}
                {card('🤖', 'AI Jawab', analytics.ai, 'pichhle 7 din · AI ne khud banaye', 'from-indigo-500 to-violet-500', 'chat')}
                {card('🖐️', 'System Jawab', analytics.manual, 'pichhle 7 din · order/fallback/system', 'from-amber-500 to-orange-500', 'analytics')}
                {card('🛒', 'Total Orders', counts.orders, 'bot se book hue order', 'from-emerald-600 to-green-500', 'orders')}
                {card('⏳', 'Pending Orders', counts.pending, 'naye order, confirm karein', 'from-rose-500 to-red-500', 'orders')}
                {card('📦', 'Active Products', counts.products, 'stock ke saath products', 'from-sky-500 to-blue-500', 'products')}
                {card('🧾', 'Payment Screenshots', counts.paymentPending, 'pending — confirm/reject karein', 'from-amber-500 to-yellow-500', 'orders')}
                {card('📱', 'WhatsApp', waStatus === 'connected' ? 'ON' : 'OFF', 'connection status', 'from-green-500 to-emerald-600', 'settings')}
              </div>
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
                <div className="font-semibold mb-2">Quick Start</div>
                <div className="text-sm text-gray-600 space-y-1">
                  <div>1. <b>FAQ</b> tab mein apne business ke sawal-jawab dal dein</div>
                  <div>2. <b>Products</b> tab mein product aur stock dal dein</div>
                  <div>3. <b>Settings</b> mein apna Seller Alert number dal dein</div>
                  <div>4. <b>Orders</b> tab mein customer ke order dekhein</div>
                </div>
              </div>
              <WhatsAppConnect />
            </div>
          )}

          {tab === 'analytics' && <AnalyticsPanel />}
          {tab === 'agent' && <AgentPanel goOrders={() => setTab('orders')} />}
          {tab === 'orders' && (
            <div className="space-y-4">
              <PaymentProofsPanel />
              <OrdersPanel />
            </div>
          )}
          {tab === 'udhaar' && <UdhaarPanel />}
          {tab === 'products' && <ProductsPanel />}
          {tab === 'faq' && (
            <div className="space-y-4">
              <FAQUpload />
              <FAQManager />
            </div>
          )}
          {tab === 'media' && (
            <div className="space-y-4">
              <ProductMedia />
              <BusinessLinks />
            </div>
          )}
          {tab === 'chat' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <AIChat />
              <ChatWindow />
            </div>
          )}
          {tab === 'settings' && (
            <div className="space-y-4">
              <SettingsPanel />
              <WhatsAppConnect />
              <a href="/link-whatsapp" className="text-sm text-indigo-600 underline">Open linking screen</a>
            </div>
          )}
        </main>
      </div>

      <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-white border-t shadow-[0_-2px_12px_rgba(0,0,0,0.08)] z-40">
        <div className="grid grid-cols-10">
          {TABS.map((t) => navBtn(t, true))}
        </div>
      </nav>
    </div>
  )
}
