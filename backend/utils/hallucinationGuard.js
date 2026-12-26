// Hallucination guard (v11, live test 2026-12-26): prompt-level
// "fact invent mat karo" kafi nahi nikla — live jawab mein
// "pehle 5 customers khaas discount" aya jo FAQ mein tha hi nahi.
// Ab code check karta hai: AI jawab ke numbers/prices/percentages/
// dates/offer-words retrieved knowledge pack mein hone chahiyein,
// warna composed jawab reject aur verbatim multi-fact fallback.
function normText(s){return String(s||'').toLowerCase().replace(/,/g,'').replace(/\s+/g,' ');}
function numbersIn(s){
  const out=new Set();
  for(const m of normText(s).matchAll(/\d+(?:\.\d+)?/g)) out.add(String(parseFloat(m[0])));
  return out;
}
const OFFER_WORDS=['discount','chhoot','chhut','offer','free','sale','muft'];
function checkHallucination(reply, packText, userText=''){
  const r=normText(reply), pack=normText(packText), user=normText(userText);
  const rejected=[];
  // Offer phrase: "pehle 5 customers" jaisi shart pack mein exact honi chahiye
  for(const m of r.matchAll(/pehle\s+\d+\s+(?:customers?|gahak|orders?)/g)){
    if(!pack.includes(m[0])) rejected.push(m[0]);
  }
  for(const w of OFFER_WORDS){
    if(new RegExp(`\\b${w}\\b`).test(r) && !new RegExp(`\\b${w}\\b`).test(pack) && !new RegExp(`\\b${w}\\b`).test(user)) rejected.push(w);
  }
  const packNums=numbersIn(pack), userNums=numbersIn(user);
  for(const m of r.matchAll(/(?:rs\.?|pkr|rupees?)?\s*(\d+(?:\.\d+)?)\s*(%|percent|din|days?|saal|years?|mahine|months?)?/g)){
    const n=parseFloat(m[1]); const key=String(n);
    if(packNums.has(key)||userNums.has(key)) continue;
    // Aadha advance jaisa hisaab: pack ki rakam ka aadha (round) jaiz hai
    let derived=false;
    for(const p of packNums){ const pv=parseFloat(p); if(Math.abs(pv/2-n)<=1||Math.abs(Math.round(pv/2/100)*100-n)<=1){derived=true;break;} }
    if(!derived) rejected.push(m[0].trim());
  }
  const uniq=[...new Set(rejected)];
  if(uniq.length) console.warn('hallucination_guard: rejected, token:', uniq.join(', '));
  return {ok:uniq.length===0, rejectedTokens:uniq};
}
module.exports={checkHallucination};
