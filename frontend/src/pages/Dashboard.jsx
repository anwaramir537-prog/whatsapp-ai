import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useNavigate } from 'react-router-dom'
import WhatsAppConnect from '../components/WhatsAppConnect'
import ChatWindow from '../components/ChatWindow'
import FAQUpload from '../components/FAQUpload'
import SettingsPanel from '../components/SettingsPanel'
import OrdersPanel from '../components/OrdersPanel'
import ProductsPanel from '../components/ProductsPanel'
import AIChat from '../components/AIChat'
import FAQManager from '../components/FAQManager'
import ProductMedia from '../components/ProductMedia'
import BusinessLinks from '../components/BusinessLinks'
import PlanBanner from '../components/PlanBanner'
import SEO from '../components/SEO'

const TABS = [
  { id: 'overview', label: '🏠 Overview' },
  { id: 'orders', label: '🛒 Orders' },
  { id: 'products', label: '📦 Products' },
  { id: 'faq', label: '❓ FAQ' },
  { id: 'media', label: '🎬 Media & Links' },
  { id: 'chat', label: '💬 Chat Test' },
  { id: 'settings', label: '⚙️ Settings' },
]

export default function Dashboard() {
  const { api, user, logout } = useAuth()
  const nav = useNavigate()
  const [analytics, setAnalytics] = useState({ total: 0, faq: 0, ai: 0, manual: 0 })
  const [tab, setTab] = useState('overview')

  useEffect(() => {
    const check = async () => {
      try {
        const { data } = await api.get(`/whatsapp/status/${user.id}`)
        if (data?.status !== 'connected') nav('/link-whatsapp')
      } catch (_) {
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
    }
    load()
    const interval = setInterval(load, 10000)
    return () => clearInterval(interval)
  }, [])

  const stat = (label, value, color, hint) => (
    <div className="bg-white rounded-2xl shadow-sm border p-4 text-center">
      <div className={`text-3xl font-bold ${color}`}>{value}</div>
      <div className="text-xs text-gray-500 mt-1">{label}</div>
      {hint && <div className="text-[11px] text-gray-400 mt-0.5">{hint}</div>}
    </div>
  )

  return (
    <div className="max-w-5xl mx-auto space-y-4 pb-10">
      <SEO title="Dashboard — Wrap AI" description="Manage FAQs, WhatsApp sessions, AI settings and analytics." />

      <div className="bg-gradient-to-r from-emerald-700 to-teal-600 rounded-2xl text-white p-5 shadow">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xl font-bold">Wrap AI Dashboard</div>
            <div className="text-sm text-emerald-100">Welcome, {user?.name} · WhatsApp connected ✅</div>
          </div>
          <button onClick={logout} className="px-3 py-2 bg-white/15 hover:bg-white/25 rounded-lg text-sm">Logout</button>
        </div>
      </div>

      <PlanBanner />

      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`whitespace-nowrap px-4 py-2 rounded-full text-sm font-medium border transition ${
              tab === t.id
                ? 'bg-emerald-600 text-white border-emerald-600 shadow'
                : 'bg-white text-gray-700 border-gray-200 hover:border-emerald-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {stat('Total Messages', analytics.total, 'text-gray-900', 'customer + bot sab messages')}
            {stat('FAQ Jawab', analytics.faq, 'text-emerald-600', 'aap ki FAQ se diye gaye')}
            {stat('AI Jawab', analytics.ai, 'text-indigo-600', 'AI ne khud banaye')}
            {stat('Manual', analytics.manual, 'text-amber-600', 'order/alert system jawab')}
          </div>
          <div className="bg-white rounded-2xl shadow-sm border p-5">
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

      {tab === 'orders' && <OrdersPanel />}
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
    </div>
  )
}
