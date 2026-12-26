// Run: node backend/tests/v11Guard.test.js
// v11: B2 hallucination guard + B1 empty/unknown-topic fallback.
// Live test (2026-12-26) ke do bug: invented discount, suit par
// hotel jawab repeat. DB/AI stub, asal code.
const assert=require('assert');const Module=require('module');const orig=Module._load;
Module._load=function(req,...r){if(req.includes('models/'))return{find:()=>({limit:()=>({lean:async()=>[]})}),findOne:()=>({lean:async()=>null}),findById:()=>({select:()=>({lean:async()=>null})})};return orig.call(this,req,...r);};
const {smartReply}=require('../services/smartReply');
const {checkHallucination}=require('../utils/hallucinationGuard');
const {unknownTopicWords,rankFAQItems}=require('../services/faq');
let pass=0;const ok=(n,c)=>{assert(c,n);pass++;console.log('PASS',n);};
const items=[
 {question:'Hotel ki website ki price kya hai?',answer:'Hotel website discount mein sirf Rs. 9,999 mein banegi.'},
 {question:'College ki website ki price kya hai?',answer:'College website Rs. 9,999 mein banegi.'},
 {question:'Advance kitna dena hoga?',answer:'Aadha advance dena hoga. Payment JazzCash/SadaPay se hogi.'}];
const base={identity:{businessName:'Nasir Website Service',sellerName:'Rauf'},products:[],loadFAQs:async()=>items};
(async()=>{
 // B2 unit
 ok('guard invented pehle-5-customers reject',!checkHallucination('pehle 5 customers khaas discount','Hotel Rs 9999 discount').ok);
 ok('guard sahi price pass',checkHallucination('Hotel Rs. 9,999 discount mein','Hotel Rs 9999 discount').ok);
 ok('guard aadha advance derived pass',checkHallucination('advance takreeban Rs 5,000','Rs 9999 aadha advance').ok);
 ok('guard invented free reject',!checkHallucination('bilkul free hai','Rs 9999').ok);
 // B2 integration: AI hallucinate kare to verbatim multi-fact fallback
 const h=await smartReply({userId:'A',text:'Bhai rate batao hotel ka',history:[],deps:{...base,askAI:async()=>({text:'Hotel website Rs. 9,999 mein banegi aur pehle 5 customers ke liye khaas discount bhi hai. Naam bhej dein.'})}});
 ok('hallucinated jawab reject, fallback mein discount claim nahi',h.source==='faq'&&!h.text.includes('5 customers')&&h.text.includes('9,999'));
 // B1 root cause saboot: suit unknown topic, context hotel rank nahi karta
 ok('suit unknown topic hai',unknownTopicWords(items,'Suit ki price').includes('suit'));
 const hist=[{role:'user',content:'Bhai rate batao hotel ka'},{role:'assistant',content:'Hotel Rs 9,999'}];
 const ranked=rankFAQItems(items,'Suit ki price',{history:hist});
 ok('context hotel ko top nahi karta',!ranked.length||ranked[0].score<0.45);
 // B1 integration: kamyab turn ke baad ajnabi sawal = polite fallback, repeat nahi
 const s=await smartReply({userId:'A',text:'Suit ki price',history:hist,deps:{...base,askAI:async()=>({text:'Hotel website Rs. 9,999 mein banegi.'})}});
 ok('suit par polite maloomat-nahi, hotel repeat nahi',s.text.includes('maloomat nahi')&&!s.text.includes('9,999'));
 // Smart jawab barqarar
 const c=await smartReply({userId:'A',text:'College ke liye banvani hai',history:hist,deps:{...base,askAI:async()=>({text:'College website Rs. 9,999 mein banegi, admission details shamil hongi. College ka naam aur sheher bhej dein.'})}});
 ok('college smart jawab barqarar',c.text.includes('9,999')&&c.source!=='fallback');
 console.log(`\n${pass}/${pass} PASS`);
})().catch(e=>{console.error(e);process.exit(1);});
