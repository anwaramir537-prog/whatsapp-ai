# Wrap AI — AI Business Sales & Support Agent: Phased Roadmap (2026-12-28)

Nasir master prompt (55 items) ka honest plan. **Ye PR sirf Phase 1 hai.
Baaki items DONE nahi hain** — har phase apne tests + Nasir ke Go ke
baad hi live hoga. Koi fake result nahi, testing mein real customer
ko message nahi, paid kuch nahi, production deploy bina explicit
permission nahi.

## Architecture jo pehle se hai (inspect kiya)
- Multi-tenant FAQ retrieval + AI compose + hallucination/price guard
  (`smartReply.js`, `faq.js`, `hallucinationGuard.js`)
- Order flow service/physical, demo/picture media, one-reply guard,
  primary-account selection (PR #70–#74)
- Welcome hook/voice, customer care (handover/order tracking),
  seller alert, payment screenshot seller-confirm (auto-confirm nahi)
- Conversation history per contact (Message model), productContext

## Phase 1 — THIS PR (#75, stacked on #74): foundation
- PDF batch dataset: 1–100 PDF = ek active dataset; agli successful
  batch atomic replace + seller cache version bump/invalidate;
  corrupt/unreliable par purana dataset+cache chalta rehta hai;
  same-file hash dedupe, seller queue, 100/day cap, audit+snapshot.
- Manual FAQ mehfooz; customer history + naam kabhi delete nahi —
  sirf FAQ knowledge+cache badalta hai.
- Welcome naam ek dafa; Wahab bhai / Nadia sister, ambiguous neutral,
  correction sab par bhaari; human-first reply, detail sirf active
  seller FAQ se. Koi bhi seller, koi bhi FAQ (AI Seller Brain ki bunyaad:
  seller data upload kare, agent samjhe, per-question config nahi).
- Tests: pdfDatasetName 27 PASS (non-web salon, A→B, corrupt atomic,
  100=1, isolation, naam/correction) + regression 42/17/17 PASS.

## Phase 2 — Intelligence core (agla PR)
- Intent detection: inquiry / purchase / complaint / order-status;
  complaint priority + human escalation, angry customer escalation.
- Language detection Urdu script / Roman Urdu / English, jawab usi mein.
- Context memory mazboot (product, naam, pichla sawal), returning
  customer recognition, human handover on request.
- No-fabrication guard wasee: price/stock/discount/delivery sirf
  active DB se; seller commitment bina authorization nahi.
- Tests: har intent, teeno zabaan, do seller isolation.

## Phase 3 — Sales agent
- Product matching/recommendation/comparison/variants/cart sirf
  active catalogue se; abandoned-cart recovery sirf seller-approved
  + opt-out ke saath; promo bina permission nahi.
- COD, cancel/modify order, accurate order status + follow-up.
- Voice/image samajhna, location, media bhejna.

## Phase 4 — Dashboard / CRM
- CRM, analytics, inventory, daily report, business hours, pause/
  takeover, notifications, search, unanswered-questions report.
- Seller Agent Testing Mode: seller khud test kare, verification
  report (kya pass, kya fail — seedha).

## Phase 5 — Hardening
- Security/isolation audit, duplicate/idempotent har jagah, rate
  limits (DB-backed daily cap), audit log DB mein, fallback paths,
  seller control/opt-out har outbound par.

## Unresolved / honest limits
- Dashboard UI batch-PDF upload abhi nahi (API tayyar hai).
- Daily 100 cap abhi in-memory (multi-instance par DB counter, Phase 5).
- Purane source-less FAQ docs manual samjhe jate hain (safe default);
  pehli PDF batch unhein nahi chhooti.
- Naam se bhai/sister andaza hai, pakka nahi — is liye ambiguous
  neutral + correction override.
- PASS ka matlab: unit tests pass. Asal PASS Nasir ka real-WhatsApp
  retest hai, merge ke baad.
