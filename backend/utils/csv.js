// Minimal CSV parsing for FAQ import (security/robustness fix, 2026-12-17).
// Handles quoted fields, commas inside quotes, escaped double-quotes ("")
// and newlines inside quoted fields — the old split(',') parser broke on
// answers like "Delivery 2 din, cash on delivery available hai".

function parseCSVRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else {
      field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

// FAQ CSV: header row with Question,Answer (or Q,A) columns.
function parseFAQCSV(buf) {
  try {
    const text = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf || '');
    const rows = parseCSVRows(text);
    if (!rows.length) return [];
    const header = rows[0].map((h) => String(h).trim().toLowerCase());
    const qi = header.findIndex((h) => h === 'question' || h === 'q');
    const ai = header.findIndex((h) => h === 'answer' || h === 'a');
    if (qi === -1 || ai === -1) return [];
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const q = String(rows[i][qi] || '').trim();
      const a = String(rows[i][ai] || '').trim();
      if (q && a) out.push({ question: q, answer: a });
    }
    return out;
  } catch {
    return [];
  }
}

module.exports = { parseCSVRows, parseFAQCSV };
