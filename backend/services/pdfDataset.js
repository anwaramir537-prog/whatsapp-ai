// PDF batch dataset (Nasir 2026-12-28): seller ek saath 100 PDF bhi
// de to woh sab MIL KAR ek active dataset hai; agli upload/batch
// purane dataset ko replace karti hai, cache saaf. Koi ek PDF bhi
// corrupt/unreliable ho to poori batch rukti hai aur purana working
// data chalta rehta hai (latest SUCCESSFUL batch hi active).
const crypto = require('crypto');
const { replacePdfDataset } = require('./faq');

const MAX_FILES_PER_BATCH = 100;
const MAX_FILES_PER_DAY = 100;

// Seller-wise queue: do batch ek saath race na karein, tartib se chalein.
const _queues = new Map();
const _daily = new Map(); // userId -> { date, files }
const _audit = []; // aakhri uploads ka record (rollback snapshot ke saath)

function todayPKT() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
}
function fileHash(buffer) {
  return crypto.createHash('sha256').update(buffer || Buffer.alloc(0)).digest('hex');
}

function enqueue(userId, job) {
  const id = String(userId);
  const prev = _queues.get(id) || Promise.resolve();
  const run = prev.catch(() => {}).then(job);
  _queues.set(id, run);
  return run;
}

// files: [{ name, buffer }]; parseFile(file) -> { items, reliable, reasons }
// deps injectable taake test bina asal PDF ke chale.
async function uploadPdfBatch(userId, files, deps = {}) {
  const list = Array.isArray(files) ? files : [];
  if (!list.length) throw Object.assign(new Error('koi PDF file nahi mili'), { status: 400 });
  if (list.length > MAX_FILES_PER_BATCH) {
    throw Object.assign(new Error(`ek batch mein zyada se zyada ${MAX_FILES_PER_BATCH} PDF`), { status: 400 });
  }
  return enqueue(userId, async () => {
    const today = todayPKT();
    const daily = _daily.get(String(userId));
    const usedToday = daily && daily.date === today ? daily.files : 0;
    if (usedToday + list.length > MAX_FILES_PER_DAY) {
      throw Object.assign(new Error(`aaj ki hadd ${MAX_FILES_PER_DAY} PDF poori ho gayi, kal dobara koshish karein`), { status: 429 });
    }

    // Same file do dafa batch mein: ek hi dafa ginno.
    const seen = new Set();
    const unique = [];
    let duplicateFiles = 0;
    for (const f of list) {
      const h = fileHash(f.buffer);
      if (seen.has(h)) { duplicateFiles++; continue; }
      seen.add(h);
      unique.push({ ...f, hash: h });
    }
    const datasetId = `pdf-${today}-${[...seen].join('').slice(0, 12)}-${Date.now().toString(36)}`;

    // PEHLE saari PDF parse karo. Ek bhi corrupt/unreliable = poori
    // batch fail, purana dataset bilkul mehfooz (kuch delete nahi).
    const parseFile = deps.parseFile;
    if (!parseFile) throw new Error('parseFile dependency missing');
    const byQuestion = new Map();
    for (const f of unique) {
      let parsed;
      try { parsed = await parseFile(f); } catch (e) {
        throw Object.assign(new Error(`"${f.name}" parhi nahi ja saki, purana data mehfooz hai`), { status: 400, reason: 'pdf-parse-failed', file: f.name });
      }
      if (!parsed || !parsed.reliable || !parsed.items?.length) {
        throw Object.assign(new Error(`"${f.name}" se pakke sawal-jawab nahi mile, purana data mehfooz hai`), { status: 400, reason: (parsed?.reasons || [])[0] || 'unreliable-extraction', file: f.name });
      }
      for (const it of parsed.items) byQuestion.set(String(it.question).trim(), it); // baad wali file jeet-ti hai
    }

    const replace = deps.replacePdfDataset || replacePdfDataset;
    const result = await replace(userId, [...byQuestion.values()], { datasetId, fileHash: [...seen].join(','), model: deps.model });
    _daily.set(String(userId), { date: today, files: usedToday + list.length });
    const audit = { userId: String(userId), datasetId, files: unique.length, duplicateFiles, imported: result.imported, removedOld: result.removedOld, at: new Date().toISOString(), snapshot: result.snapshot || [] };
    _audit.push(audit);
    if (_audit.length > 50) _audit.shift();
    console.log(`[pdf-dataset] seller=${userId} dataset=${datasetId} files=${unique.length} imported=${result.imported} removedOld=${result.removedOld} cacheVersion=${result.cacheVersion}`);
    return { ...result, files: unique.length, duplicateFiles, datasetId };
  });
}

module.exports = { uploadPdfBatch, fileHash, MAX_FILES_PER_BATCH, MAX_FILES_PER_DAY, _audit };
