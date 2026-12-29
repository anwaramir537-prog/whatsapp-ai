// Koi bhi bahar wali call (TTS, presence, DB media lookup, welcome
// AI) latak jaye to customer ki agli message queue mein phans kar
// khamoshi ban jati thi (2026-12-29 demo retest: summary ke baad
// demo maang par koi jawab nahi — TTS fetch par timeout hi nahi tha
// aur wohi handler contact queue ko roke hue tha).
function withTimeout(promise, ms, label = 'operation') {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timeout after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
module.exports = { withTimeout };
