// PDF/TXT FAQ extraction with an honest report (PR #67 corrections,
// 2026-12-26). Seller ki PDF har layout mein ati hai: Q:/A: blocks,
// Sawal:/Jawab:, numbered sawal, "?" wala paragraph + jawab paragraph,
// bullet sawal. Jo pakka na mile woh gin kar report hota hai —
// extracted / rejected / ambiguous / duplicates — aur unreliable
// extraction par caller purana FAQ replace NAHI karta.

const clean = (s) => String(s || '')
  .replace(/[ \t]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const Q_PREFIX = /^(?:q(?:uestion)?|sawal)\s*[:\-\.]\s*/i;
const A_PREFIX = /^(?:a(?:nswer)?|jawab)\s*[:\-\.]\s*/i;
const NUMBERED_Q = /^(?:\d{1,4}[\).]\s*)(.+\?)\s*$/;

function extractQAWithReport(text) {
  const raw = String(text || '');
  const report = { items: [], extracted: 0, rejected: 0, ambiguous: 0, duplicates: 0, reliable: false, reasons: [] };

  // Empty / scanned-image PDF: text hi nahi mila.
  const letters = (raw.match(/\p{L}/gu) || []).length;
  if (raw.trim().length < 20 || letters < 15) {
    report.reasons.push('no-readable-text');
    return report;
  }
  // Gibberish extraction (broken encoding): haroof bohat kam.
  const nonSpace = raw.replace(/\s/g, '').length || 1;
  if (letters / nonSpace < 0.45) {
    report.reasons.push('garbled-text');
    return report;
  }

  const lines = raw.split(/\r?\n/)
    .map((l) => clean(l))
    .filter((l) => !/^--\s*\d+\s*of\s*\d+\s*--$/.test(l) && !/^\d+\s*\/\s*\d+$/.test(l));

  const pairs = [];
  const seen = new Map(); // normalized question -> answer
  const pushPair = (q, a) => {
    const Q = clean(q).replace(Q_PREFIX, '').replace(/^\d{1,4}[\).]\s*/, '').replace(/^[-•]\s*/, '');
    const A = clean(a).replace(A_PREFIX, '');
    if (Q.length <= 2 || A.length <= 1) { report.rejected++; return; }
    // Jawab khud sawal lagta hai to ye jora pakka nahi.
    if (/\?$/.test(A) && A.length < 120) { report.ambiguous++; return; }
    const key = Q.toLowerCase();
    if (seen.has(key)) {
      if (seen.get(key).toLowerCase() === A.toLowerCase()) report.duplicates++;
      else report.ambiguous++; // ek sawal, do mukhtalif jawab
      return;
    }
    seen.set(key, A);
    pairs.push({ question: Q, answer: A });
  };

  // Pass 1: Q:/A: (ya Sawal:/Jawab:) blocks, wrapped lines joined.
  // Ye sab se pakka layout hai; is ke baad baqi lines heuristic ke
  // liye nahi chhortay taake wohi jora do dafa na bane.
  let usedBlockLayout = false;
  {
    let curQ = null; let curA = []; let inAnswer = false;
    const flush = () => {
      if (curQ && curA.length) pushPair(curQ, curA.join(' '));
      else if (curQ) report.rejected++; // sawal mila, jawab nahi
      curQ = null; curA = []; inAnswer = false;
    };
    for (const l of lines) {
      if (!l) continue;
      if (Q_PREFIX.test(l)) { usedBlockLayout = true; flush(); curQ = l; }
      else if (A_PREFIX.test(l)) {
        usedBlockLayout = true;
        if (curQ) { inAnswer = true; curA.push(l); }
        else report.ambiguous++; // jawab bina sawal ke
      } else if (curQ && inAnswer) curA.push(l);
      else if (curQ) curQ += ' ' + l;
    }
    flush();
  }

  if (!usedBlockLayout) {
    // Pass 2: paragraph layout — "?" par khatam paragraph sawal,
    // agla paragraph jawab. Numbered/bullet sawal bhi yahin.
    const paras = [];
    let buf = [];
    for (const l of lines) {
      if (!l) { if (buf.length) { paras.push(clean(buf.join(' '))); buf = []; } }
      else buf.push(l);
    }
    if (buf.length) paras.push(clean(buf.join(' ')));
    // pdf-parse aksar blank lines kha jata hai: paragraph sirf ek
    // bane to lines ko hi units samjho (sawal line, agli line jawab).
    const units = paras.length > 1 ? paras : lines.filter(Boolean);

    let i = 0;
    while (i < units.length) {
      const cur = units[i];
      const numbered = cur.match(NUMBERED_Q);
      const isQuestion = /[?؟]\s*$/.test(cur) || Boolean(numbered);
      if (isQuestion) {
        const nxt = units[i + 1];
        if (nxt && !/[?؟]\s*$/.test(nxt)) { pushPair(numbered ? numbered[1] : cur, nxt); i += 2; continue; }
        report.rejected++; // sawal akela reh gaya
        i += 1; continue;
      }
      // Bina sawal ke paragraph: pehla heading ho sakta hai, baqi
      // ambiguous hain — gin kar batao, chup chaap niglo mat.
      if (i > 0 || units.length > 2) report.ambiguous++;
      i += 1;
    }
  }

  report.items = pairs.slice(0, 1000);
  report.extracted = report.items.length;
  if (pairs.length > 1000) report.reasons.push('truncated-to-1000');

  // Reliability gate: replace sirf tab jab extraction pakki ho.
  // Ambiguous/rejected extracted se zyada hon to file ka layout
  // samajh nahi aya — purana data mehfooz rakho.
  const bad = report.ambiguous + report.rejected;
  report.reliable = report.extracted > 0 && bad <= report.extracted;
  if (!report.reliable && report.extracted > 0) report.reasons.push('too-many-ambiguous-or-rejected');
  if (report.extracted === 0) report.reasons.push('no-qa-pairs-found');
  return report;
}

// Back-compat: purana naam, sirf items.
function extractQA(text) {
  return extractQAWithReport(text).items;
}

module.exports = { extractQA, extractQAWithReport };
