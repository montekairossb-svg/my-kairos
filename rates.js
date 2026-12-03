/* My Kairos · valute: cambi salvati sul dispositivo, aggiornati da internet quando c'è rete (BCE) */
(function(){
"use strict";
// unità di valuta per 1 euro (valori indicativi di partenza, sostituiti dall'aggiornamento online)
const BASE={date:"2026-11-28",src:"indicativi",r:{EUR:1,USD:1.08,GBP:0.85,CHF:0.94,JPY:162,CNY:7.8,CAD:1.5,AUD:1.65,SEK:11.4,NOK:11.7,DKK:7.46,PLN:4.3,CZK:25.2,HUF:395,RON:4.98,BGN:1.956,TRY:37,AED:3.97,MAD:10.8,TND:3.35,EGP:53,THB:37.5,INR:91,BRL:6.2,MXN:20.5,ZAR:19.6,ISK:150,HRK:7.53,SGD:1.45,HKD:8.4,KRW:1500,NZD:1.8,ILS:4.0,ALL:100,RSD:117}};
const NAMES={EUR:"Euro",USD:"Dollaro USA",GBP:"Sterlina",CHF:"Franco svizzero",JPY:"Yen",CNY:"Yuan",CAD:"Dollaro canadese",AUD:"Dollaro australiano",SEK:"Corona svedese",NOK:"Corona norvegese",DKK:"Corona danese",PLN:"Zloty",CZK:"Corona ceca",HUF:"Fiorino",RON:"Leu",BGN:"Lev",TRY:"Lira turca",AED:"Dirham EAU",MAD:"Dirham marocchino",TND:"Dinaro tunisino",EGP:"Sterlina egiziana",THB:"Baht",INR:"Rupia",BRL:"Real",MXN:"Peso messicano",ZAR:"Rand",ISK:"Corona islandese",SGD:"Dollaro Singapore",HKD:"Dollaro HK",KRW:"Won",NZD:"Dollaro NZ",ILS:"Shekel",ALL:"Lek",RSD:"Dinaro serbo"};
const KEY="mk-rates";
let cur=null;
function load(){ if(cur) return cur; try{ const j=JSON.parse(localStorage.getItem(KEY)||"null"); if(j&&j.r) cur=j; }catch(_){} if(!cur) cur=JSON.parse(JSON.stringify(BASE)); return cur; }
function rate(code){ const r=load().r; return r[String(code||"EUR").toUpperCase()]||null; }
function toEur(amount, code){ const r=rate(code); return r ? Math.round(amount/r*100)/100 : null; }
async function update(){
  if(!navigator.onLine) return false;
  try{ const res=await fetch("https://api.frankfurter.app/latest?from=EUR",{cache:"no-store"}); if(!res.ok) return false; const j=await res.json();
    if(j&&j.rates){ const r=Object.assign({},load().r,j.rates,{EUR:1}); cur={date:j.date,src:"BCE",r}; try{ localStorage.setItem(KEY,JSON.stringify(cur)); }catch(_){} return true; } }catch(_){}
  return false;
}
// cambio del giorno dello scontrino: online lo chiede alla BCE (e lo ricorda), offline usa l'ultimo salvato
async function toEurAt(amount, code, date){
  code=String(code||"EUR").toUpperCase(); if(code==="EUR") return {eur:Math.round(amount*100)/100, cambio:1, data:date, fonte:"EUR"};
  let hist={}; try{ hist=JSON.parse(localStorage.getItem("mk-rates-hist")||"{}"); }catch(_){}
  const k=date+":"+code;
  if(!hist[k] && navigator.onLine && /^\d{4}-\d{2}-\d{2}$/.test(date||"")){
    try{ const res=await fetch("https://api.frankfurter.app/"+date+"?from=EUR&to="+code,{cache:"force-cache"}); if(res.ok){ const j=await res.json(); if(j&&j.rates&&j.rates[code]){ hist[k]={r:j.rates[code],d:j.date}; try{ localStorage.setItem("mk-rates-hist",JSON.stringify(hist)); }catch(_){} } } }catch(_){}
  }
  if(hist[k]) return {eur:Math.round(amount/hist[k].r*100)/100, cambio:hist[k].r, data:hist[k].d, fonte:"BCE del giorno"};
  const r=rate(code); if(!r) return null;
  return {eur:Math.round(amount/r*100)/100, cambio:r, data:load().date, fonte:load().src==="BCE"?"BCE ultimo salvato":"indicativo"};
}
window.KairosRates={ rate, toEur, toEurAt, update, info:()=>({data:load().date, fonte:load().src}), codes:()=>Object.keys(NAMES), name:c=>NAMES[c]||c };
setTimeout(()=>{ const i=load(); if(i.date!==new Date().toISOString().slice(0,10)) update(); }, 3000);
})();
