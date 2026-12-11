import React from 'react'
import { Link } from 'react-router-dom'
import SEO from '../components/SEO'
import { useAuth } from '../contexts/AuthContext'

const GREEN = '#25D366'

function Icon({ d, className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={d} />
    </svg>
  )
}

const WA_LINK = 'https://wa.me/923115276781?text=' + encodeURIComponent('Assalam-o-Alaikum! Mujhe Wrap AI ke baare mein maloomat chahiye.')

function WhatsAppFloat() {
  return (
    <a
      href={WA_LINK}
      target="_blank"
      rel="noreferrer"
      aria-label="WhatsApp par baat karein"
      className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full py-3 pl-3 pr-4 font-semibold text-white shadow-xl transition hover:shadow-2xl"
      style={{ background: GREEN }}
    >
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6" aria-hidden="true">
        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
      </svg>
      <span className="text-sm">WhatsApp par baat karein</span>
    </a>
  )
}

const ICONS = {
  chat: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
  zap: 'M13 2L3 14h9l-1 8 10-12h-9l1-8z',
  mic: 'M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z M19 10v2a7 7 0 0 1-14 0v-2 M12 19v4 M8 23h8',
  image: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h18a2 2 0 0 1 2 2z M8.5 10a1.5 1.5 0 1 0 0.01 0 M21 15l-5-5L5 21',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M9 13h6 M9 17h6',
  chart: 'M12 20V10 M18 20V4 M6 20v-4',
  check: 'M20 6L9 17l-5-5',
}

function PhoneMockup() {
  return (
    <div className="mx-auto w-full max-w-sm rounded-[2rem] border-[10px] border-gray-900 bg-[#ECE5DD] shadow-2xl overflow-hidden">
      <div className="bg-[#075E54] text-white px-4 py-3 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center font-bold">S</div>
        <div className="flex-1">
          <div className="font-semibold text-sm leading-tight">Apki Dukaan</div>
          <div className="text-[11px] text-green-100">online</div>
        </div>
        <div className="text-[11px] bg-white/15 rounded px-2 py-1">Wrap AI ON</div>
      </div>
      <div className="p-3 space-y-2 text-[13px] leading-snug min-h-[380px]">
        <div className="max-w-[80%] bg-white rounded-lg rounded-tl-none p-2 shadow-sm">
          Payment kaisa karon?
          <div className="text-right text-[10px] text-gray-400 mt-1">9:41 PM</div>
        </div>
        <div className="max-w-[60%] bg-white rounded-lg rounded-tl-none px-3 py-2 shadow-sm flex gap-1 items-center">
          <span className="w-2 h-2 rounded-full bg-gray-400 animate-bounce" />
          <span className="w-2 h-2 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: '0.15s' }} />
          <span className="w-2 h-2 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: '0.3s' }} />
          <span className="text-[11px] text-gray-500 ml-1">typing…</span>
        </div>
        <div className="max-w-[85%] ml-auto bg-[#DCF8C6] rounded-lg rounded-tr-none p-2 shadow-sm">
          Ji bilkul! Aap Cash on Delivery par payment kar sakte hain — parcel milne par paise dein. JazzCash aur EasyPaisa se advance payment bhi ho jati hai. Mein aap ka order confirm kar dun?
          <div className="text-right text-[10px] text-gray-500 mt-1">9:41 PM <span className="text-sky-500 font-bold">✓✓</span></div>
        </div>
        <div className="max-w-[70%] ml-auto bg-[#DCF8C6] rounded-lg rounded-tr-none p-2 shadow-sm flex items-center gap-2">
          <span className="w-8 h-8 rounded-full bg-[#25D366] text-white flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
          </span>
          <span className="flex items-end gap-[2px]">
            {[10, 16, 8, 14, 20, 9, 15, 11, 17, 7, 13, 10].map((h, i) => (
              <span key={i} className="w-[3px] bg-gray-500/70 rounded" style={{ height: h }} />
            ))}
          </span>
          <span className="text-[11px] text-gray-500">0:12</span>
        </div>
        <div className="max-w-[80%] bg-white rounded-lg rounded-tl-none p-2 shadow-sm">
          A9 Camera ki picture bhejo
          <div className="text-right text-[10px] text-gray-400 mt-1">9:42 PM</div>
        </div>
        <div className="max-w-[75%] ml-auto bg-[#DCF8C6] rounded-lg rounded-tr-none p-1.5 shadow-sm">
          <div className="h-32 rounded-md bg-gradient-to-br from-emerald-200 via-teal-200 to-green-300 flex flex-col items-center justify-center text-emerald-900">
            <Icon d={ICONS.image} className="w-8 h-8" />
            <div className="text-[11px] font-medium mt-1">Product photo</div>
          </div>
          <div className="px-1 pt-1">A9 Mini Camera — Rs. 1,025 · 14 din easy return</div>
          <div className="text-right text-[10px] text-gray-500 px-1">9:42 PM <span className="text-sky-500 font-bold">✓✓</span></div>
        </div>
      </div>
    </div>
  )
}

const FEATURES = [
  { icon: ICONS.zap, title: '24/7 FAQ Auto-Reply', desc: 'Your own questions and answers reply instantly — din ho ya raat 3 bajay. Late reply ki wajah se order miss nahi hoga.' },
  { icon: ICONS.chat, title: 'Smart Reply', desc: 'Customer jaisi bhi spelling likhe — "kaisa karon" ya "kaise karun" — Wrap AI samajh kar natural, dostana jawab deta hai. Copy-paste nahi.' },
  { icon: ICONS.mic, title: 'Voice Note Replies', desc: 'Har jawab text ke sath natural voice note mein bhi jata hai — bilkul aise jaise aap ne khud bheja ho. (Standard plan)' },
  { icon: ICONS.image, title: 'Product Photos & Videos', desc: 'Customer kahe "picture bhejo" to Wrap AI aap ke product ki photo ya video khud bhej deta hai.' },
  { icon: ICONS.file, title: 'Easy FAQ Upload', desc: 'Apne sawal-jawab ki simple PDF ya CSV file upload karein. Dashboard se kabhi bhi edit karein.' },
  { icon: ICONS.chart, title: 'Live Analytics', desc: 'Dashboard par dekhein kitne customers aye, AI ne kya jawab diya, aur kis sawal ka jawab behtar karna hai.' },
]

const STEPS = [
  { step: '1', title: 'Account banayein', desc: 'Free signup — sirf 2 minute. Koi card nahi chahiye.' },
  { step: '2', title: 'WhatsApp connect karein', desc: 'Apna maujooda WhatsApp number QR ya pairing code se link karein. Number wahi rehta hai.' },
  { step: '3', title: 'FAQs upload — live ho jayein', desc: 'Apne sawal-jawab upload karein, bas. Wrap AI usi waqt se jawab dena shuru kar deta hai.' },
]

const PLANS = [
  {
    name: 'Free Trial', price: 'Rs. 0', per: '7 days', popular: false,
    points: ['All features unlocked', 'WhatsApp auto-reply', 'Smart replies + voice notes', 'Product photos & videos', 'Dashboard & analytics'],
    cta: 'Start Free Trial',
  },
  {
    name: 'Standard', price: 'Rs. 999', per: '/month', popular: true,
    points: ['All features unlocked', '24/7 AI replies', 'Smart replies + voice notes', 'Product photos & videos', 'Business links', 'Dashboard & analytics'],
    cta: 'Choose Standard',
  },
]

const FAQS = [
  { q: 'Kya mujhe technical knowledge chahiye?', a: 'Bilkul nahi. Signup karein, WhatsApp connect karein, apne sawal-jawab upload karein — dashboard bohat simple hai, aur setup mein hum aap ki madad karte hain.' },
  { q: 'Kya mera WhatsApp number change hoga?', a: 'Nahi. Aap apna maujooda business number hi use karte hain — wahi number jis par customers pehle se message karte hain.' },
  { q: 'AI jawab kahan se deta hai?', a: 'Sirf aap ke diye hue FAQs se. Prices, delivery charges, return policy — jo aap likhein ge, AI usi ko samajh kar natural alfaz mein jawab deta hai. Apni taraf se rates invent nahi karta.' },
  { q: 'Payment kaise karun ga?', a: 'JazzCash ya SadaPay — monthly advance. Koi card nahi chahiye.' },
  { q: 'Trial ke baad kya hota hai?', a: '7 din ke free trial mein sab features khulay hote hain. Trial khatam honay par auto-reply ruk jati hai — Standard package (Rs. 999/month) activate karte hi sab dobara chal parta hai.' },
  { q: 'Kya main FAQs baad mein badal sakta hoon?', a: 'Ji haan, kabhi bhi. Dashboard ke FAQ Manager se sawal-jawab add, edit ya delete karein — tabdeeli foran live ho jati hai.' },
]

export default function Marketing() {
  const { user } = useAuth()
  // Already logged in? CTAs go straight to the dashboard instead of
  // asking for login/signup details again.
  const ctaTo = user ? '/dashboard' : '/signup'
  const title = 'Wrap AI — Your WhatsApp. Your Knowledge. Your AI Assistant.'
  const desc = 'Wrap AI turns your WhatsApp into a 24/7 AI assistant that answers customers from your own FAQs — with smart natural replies, voice notes and product photos. Built for online sellers in Pakistan and worldwide.'

  const orgJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Wrap AI',
    url: typeof window !== 'undefined' ? window.location.origin : undefined,
    logo: '/og-image.png',
  }
  const productJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Wrap AI',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    description: desc,
  }

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <SEO title={title} description={desc} jsonLd={[orgJsonLd, productJsonLd]} />

      <header className="sticky top-0 bg-white/85 backdrop-blur z-20 border-b">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl flex items-center justify-center text-white" style={{ background: GREEN }}>
              <Icon d={ICONS.chat} className="w-5 h-5" />
            </span>
            <span className="font-bold text-xl tracking-tight">Wrap AI</span>
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <a href="#features" className="hover:text-green-600">Features</a>
            <a href="#how-it-works" className="hover:text-green-600">How it works</a>
            <a href="#pricing" className="hover:text-green-600">Pricing</a>
            <a href="#faq" className="hover:text-green-600">FAQ</a>
          </nav>
          <div className="flex items-center gap-3">
            {user
              ? <Link to="/dashboard" className="text-sm font-medium">Dashboard</Link>
              : <Link to="/login" className="text-sm font-medium">Login</Link>}
            <Link to={ctaTo} className="px-4 py-2 text-sm font-semibold rounded-full text-white shadow-sm" style={{ background: GREEN }}>{user ? 'Open Dashboard' : 'Get Started'}</Link>
          </div>
        </div>
      </header>

      <section className="bg-gradient-to-b from-green-50 via-white to-white overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 pt-14 pb-16 grid md:grid-cols-2 gap-12 items-center">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold bg-green-100 text-green-800 rounded-full px-3 py-1">
              <span className="w-2 h-2 rounded-full bg-green-500" /> WhatsApp AI Auto-Reply for Sellers
            </div>
            <h1 className="mt-5 text-4xl md:text-[3.4rem] font-extrabold leading-[1.08] tracking-tight">
              Your WhatsApp.<br />
              <span className="text-green-600">Your Knowledge.</span><br />
              Your AI Assistant.
            </h1>
            <p className="mt-5 text-lg text-gray-600 leading-relaxed">
              Wrap AI aap ke customers ko foran jawab deta hai — din ho ya raat — aap ke apne FAQs se,
              natural alfaz mein, voice note aur product photo ke sath. Late reply ki wajah se ab koi order miss nahi hoga.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to={ctaTo} className="px-6 py-3 rounded-full text-white font-semibold shadow-md hover:shadow-lg transition" style={{ background: GREEN }}>
                Start 7-Day Free Trial
              </Link>
              <a href="#how-it-works" className="px-6 py-3 rounded-full border font-semibold hover:bg-gray-50 transition">See how it works</a>
            </div>
            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray-500">
              <span className="inline-flex items-center gap-1"><Icon d={ICONS.check} className="w-4 h-4 text-green-600" /> No credit card</span>
              <span className="inline-flex items-center gap-1"><Icon d={ICONS.check} className="w-4 h-4 text-green-600" /> Setup in minutes</span>
              <span className="inline-flex items-center gap-1"><Icon d={ICONS.check} className="w-4 h-4 text-green-600" /> Apna maujooda number</span>
            </div>
          </div>
          <PhoneMockup />
        </div>
        <div className="border-y bg-white">
          <div className="max-w-6xl mx-auto px-4 py-4 text-center text-sm text-gray-500">
            Built for <span className="font-medium text-gray-700">online sellers · home businesses · mobile & electronics shops · restaurants · clinics · tuition centers</span>
          </div>
        </div>
      </section>

      <section id="features" className="max-w-6xl mx-auto px-4 py-16 md:py-20">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight">Sab kuch jo ek seller ko chahiye</h2>
          <p className="mt-3 text-gray-600">Ek hi assistant jo sawal ka jawab bhi deta hai, voice note bhi bhejta hai, aur product ki photo bhi.</p>
        </div>
        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map((f) => (
            <div key={f.title} className="border rounded-2xl p-6 bg-white shadow-sm hover:shadow-md transition">
              <span className="w-11 h-11 rounded-xl bg-green-100 text-green-700 flex items-center justify-center">
                <Icon d={f.icon} />
              </span>
              <div className="font-semibold text-lg mt-4">{f.title}</div>
              <div className="text-sm text-gray-600 mt-1.5 leading-relaxed">{f.desc}</div>
            </div>
          ))}
        </div>
      </section>

      <section id="how-it-works" className="bg-green-50/70 border-y">
        <div className="max-w-6xl mx-auto px-4 py-16 md:py-20">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight">Sirf 3 steps mein live</h2>
            <p className="mt-3 text-gray-600">Technical knowledge ki zaroorat nahi — aaj hi shuru karein.</p>
          </div>
          <div className="mt-10 grid md:grid-cols-3 gap-5">
            {STEPS.map((s) => (
              <div key={s.step} className="relative border rounded-2xl p-6 bg-white shadow-sm">
                <div className="text-5xl font-extrabold text-green-100 absolute top-4 right-5 select-none">{s.step}</div>
                <div className="text-green-600 text-sm font-bold">STEP {s.step}</div>
                <div className="font-semibold text-lg mt-1.5">{s.title}</div>
                <div className="text-sm text-gray-600 mt-1.5 leading-relaxed">{s.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="pricing" className="max-w-6xl mx-auto px-4 py-16 md:py-20">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight">Saaf aur simple pricing</h2>
          <p className="mt-3 text-gray-600">Pehle 7 din bilkul free try karein. Payment JazzCash, EasyPaisa, Raast ya bank se — koi card nahi chahiye.</p>
        </div>
        <div className="mt-10 grid md:grid-cols-3 gap-5 items-stretch">
          {PLANS.map((p) => (
            <div key={p.name} className={`relative border rounded-2xl p-6 bg-white flex flex-col ${p.popular ? 'border-green-500 shadow-lg ring-1 ring-green-500' : 'shadow-sm'}`}>
              {p.popular && <div className="absolute -top-3 left-1/2 -translate-x-1/2 text-xs font-bold text-white rounded-full px-3 py-1" style={{ background: GREEN }}>MOST POPULAR</div>}
              <div className="font-bold text-lg">{p.name}</div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-3xl font-extrabold">{p.price}</span>
                <span className="text-gray-500 text-sm">{p.per}</span>
              </div>
              {p.badge && <div className="mt-3 text-xs font-semibold bg-amber-100 text-amber-800 rounded-full px-3 py-1 self-start">{p.badge}</div>}
              <ul className="mt-5 space-y-2 text-sm text-gray-700 flex-1">
                {p.points.map((n) => (
                  <li key={n} className="flex gap-2"><Icon d={ICONS.check} className="w-4 h-4 text-green-600 shrink-0 mt-0.5" /> {n}</li>
                ))}
              </ul>
              <Link to={ctaTo} className={`mt-6 text-center px-4 py-2.5 rounded-full font-semibold ${p.popular ? 'text-white shadow-md' : 'border hover:bg-gray-50'}`} style={p.popular ? { background: GREEN } : undefined}>
                {p.cta}
              </Link>
            </div>
          ))}
        </div>
      </section>

      <section id="faq" className="bg-gray-50 border-y">
        <div className="max-w-6xl mx-auto px-4 py-16 md:py-20">
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-center">Aksar pooche jane wale sawal</h2>
          <div className="mt-10 grid md:grid-cols-2 gap-5 text-[15px]">
            {FAQS.map((f) => (
              <div key={f.q} className="border rounded-2xl p-5 bg-white shadow-sm">
                <div className="font-semibold">{f.q}</div>
                <p className="text-gray-600 mt-1.5 leading-relaxed">{f.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-4 py-16">
        <div className="rounded-3xl px-6 py-12 md:p-14 text-center text-white shadow-lg" style={{ background: 'linear-gradient(135deg,#128C7E,#25D366)' }}>
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight">Late replies aap ke orders kha rahe hain</h2>
          <p className="mt-3 text-green-50 max-w-xl mx-auto">Aaj raat se hi Wrap AI ko jawab dene dein — aap sirf orders pack karein. Pehle 7 din bilkul free.</p>
          <Link to={ctaTo} className="inline-block mt-7 px-7 py-3 rounded-full bg-white text-green-700 font-bold shadow hover:shadow-md transition">
            Start Free Trial
          </Link>
        </div>
      </section>

      <footer className="border-t">
        <div className="max-w-6xl mx-auto px-4 py-10 text-sm text-gray-600 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg flex items-center justify-center text-white" style={{ background: GREEN }}>
              <Icon d={ICONS.chat} className="w-4 h-4" />
            </span>
            <span><span className="font-semibold text-gray-800">Wrap AI</span> — Your WhatsApp. Your Knowledge. Your AI Assistant.</span>
          </div>
          <div className="flex gap-5 font-medium">
            <a href="#features" className="hover:text-green-600">Features</a>
            <a href="#pricing" className="hover:text-green-600">Pricing</a>
            <a href="#faq" className="hover:text-green-600">FAQ</a>
            <Link to="/login" className="hover:text-green-600">Login</Link>
          </div>
          <div>© {new Date().getFullYear()} Wrap AI</div>
        </div>
      </footer>

      <WhatsAppFloat />
    </div>
  )
}
