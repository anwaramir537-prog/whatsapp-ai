// Run: node backend/tests/v12UnknownTopic.test.js
// v12: asal WhatsApp live fail — "Website banvani hai iski price
// kya hai demo banakar do" par unknownTopicWords ne 'iski' +
// 'banakar' ko ajnabi topic samjha aur bot ne "maloomat nahi"
// bhej diya. Aam customer alfaaz unknown kabhi nahi; unknown sirf
// tab jab jumla asal mein ajnabi topic ka ho (suit barqarar).
const assert=require('assert');const Module=require('module');const orig=Module._load;
Module._load=function(req,...r){if(req.includes('models/'))return{find:()=>({limit:()=>({lean:async()=>[]})}),findOne:()=>({lean:async()=>null}),findById:()=>({select:()=>({lean:async()=>null})})};return orig.call(this,req,...r);};
const {smartReply}=require('../services/smartReply');
const {unknownTopicWords}=require('../services/faq');
let pass=0;const ok=(n,c)=>{assert(c,n);pass++;console.log('PASS',n);};
const items=[
 {question:'Website banwani hai',answer:'Zaroor, pehle demo bana kar dikhayenge, pasand aye to paisay dein.'},
 {question:'Price batao',answer:'Website Rs. 4,999 se shuru hai, business type bata dein.'},
 {question:'Hotel ki website ki price kya hai?',answer:'Hotel website discount mein sirf Rs. 9,999 mein banegi.'},
 {question:'College ki website ki price kya hai?',answer:'College website Rs. 9,999 mein banegi.'},
 {question:'Advance kitna dena hoga?',answer:'Aadha advance dena hoga. Payment JazzCash/SadaPay se hogi.'}];
const base={identity:{businessName:'Nasir Website Service',sellerName:'Rauf'},products:[],loadFAQs:async()=>items};
(async()=>{
 const exact='Website banvani hai iski price kya hai demo banakar do';
 ok('exact jumla unknown nahi (iski/banakar generic)',unknownTopicWords(items,exact).length===0);
 ok('suit unknown barqarar',unknownTopicWords(items,'Suit ki price').includes('suit'));
 ok('college unknown nahi',unknownTopicWords(items,'College ke liye banvani hai').length===0);
 const w=await smartReply({userId:'A',text:exact,history:[],deps:{...base,askAI:async()=>({text:'Zaroor bhai, website Rs. 4,999 se shuru hai, business type ke hisaab se price hogi. Pehle demo bana kar dikhayenge, pasand aye to paisay dein. Apne business ka naam bhej dein.'})}});
 ok('exact jumla smart jawab price+demo, maloomat-nahi nahi',w.source!=='fallback'&&w.text.includes('4,999')&&/demo/i.test(w.text)&&!w.text.includes('maloomat nahi'));
 const s=await smartReply({userId:'A',text:'Suit ki price',history:[{role:'user',content:'Bhai rate batao hotel ka'}],deps:{...base,askAI:async()=>({text:'Hotel Rs. 9,999'})}});
 ok('suit par maloomat-nahi barqarar',s.text.includes('maloomat nahi')&&!s.text.includes('9,999'));
 const c=await smartReply({userId:'A',text:'College ke liye banvani hai',history:[],deps:{...base,askAI:async()=>({text:'College website Rs. 9,999 mein banegi, admission details shamil hongi. College ka naam bhej dein.'})}});
 ok('college smart barqarar',c.text.includes('9,999')&&c.source!=='fallback');
 console.log(`\n${pass}/${pass} PASS`);
})().catch(e=>{console.error(e);process.exit(1);});
