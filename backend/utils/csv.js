// FAQ CSV parsing — har seller apni file lata hai, format ek jaisa
// nahi hota (2026-12-26 universal FAQ master prompt):
// - Excel BOM, semicolon/tab/comma delimiter
// - Header ke mukhtalif naam: question/answer, q/a, sawal/jawab
// - Bina header wali 2-column file (pehli do columns)
// - Quoted fields, commas/newlines inside quotes, "" escape
// Rejected rows gin kar report hoti hain, chup chaap ghayab nahi.

function detectDelimiter(firstLine) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (const c of String(firstLine || '')) {
    if (c === '"') inQuotes = !inQuotes;
    else if (!inQuotes && c in counts) counts[c]++;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function parseCSVRows(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const s = String(text || '').replace(/^﻿/, '');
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
    } else if (c === delimiter) {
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

const QUESTION_HEADERS = ['question', 'q', 'sawal', 'questions', 'query', 'customer question'];
const ANSWER_HEADERS = ['answer', 'a', 'jawab', 'answers', 'reply', 'response'];

// Returns { items, rejected, duplicates } — caller report kare.
function parseFAQCSVWithReport(buf) {
  const text = (Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf || '')).replace(/^﻿/, '');
  if (!text.trim()) return { items: [], rejected: 0, duplicates: 0, headerMapping: null };
  const delimiter = detectDelimiter(text.split(/\r?\n/)[0]);
  const rows = parseCSVRows(text, delimiter);
  if (!rows.length) return { items: [], rejected: 0, duplicates: 0, headerMapping: null };

  const header = rows[0].map((h) => String(h).trim().toLowerCase());
  let qi = header.findIndex((h) => QUESTION_HEADERS.includes(h));
  let ai = header.findIndex((h) => ANSWER_HEADERS.includes(h));
  let startRow = 1;
  if (qi === -1 || ai === -1) {
    // Header nahi mila: agar pehli row ke 2+ columns hain to use
    // data samjho (seller aksar bina header file bhejta hai).
    if (rows[0].length >= 2 && rows[0][0].trim() && rows[0][1].trim()) {
      qi = 0; ai = 1; startRow = 0;
    } else {
      return { items: [], rejected: rows.length, duplicates: 0, headerMapping: { question: null, answer: null, detectedHeaders: header } };
    }
  }

  const items = [];
  const seen = new Set();
  let rejected = 0;
  let duplicates = 0;
  for (let i = startRow; i < rows.length; i++) {
    const q = String(rows[i][qi] || '').trim();
    const a = String(rows[i][ai] || '').trim();
    if (!q || !a) { rejected++; continue; }
    const key = q.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    items.push({ question: q, answer: a });
  }
  return { items, rejected, duplicates, headerMapping: startRow === 1 ? { question: header[qi], answer: header[ai], headerRow: true } : { question: null, answer: null, headerRow: false, columns: [qi, ai] } };
}

function parseFAQCSV(buf) {
  try {
    return parseFAQCSVWithReport(buf).items;
  } catch {
    return [];
  }
}

module.exports = { parseCSVRows, parseFAQCSV, parseFAQCSVWithReport, detectDelimiter };
