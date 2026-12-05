/* My Kairos · lettura scontrini offline (Tesseract + regole per scontrini italiani) */
(function(){
"use strict";
const BASE = new URL(".", document.currentScript ? document.currentScript.src : location.href).href;
let workerP = null;

function loadScript(src){ return new Promise((ok,ko)=>{ if(window.Tesseract) return ok(); const s=document.createElement("script"); s.src=src; s.onload=ok; s.onerror=()=>ko(new Error("script "+src)); document.head.appendChild(s); }); }

async function getWorker(onProgress){
  if(!workerP){
    workerP = (async()=>{
      await loadScript(BASE+"vendor/tesseract/tesseract.min.js");
      const w = await Tesseract.createWorker("ita", 1, {
        workerPath: BASE+"vendor/tesseract/worker.min.js",
        corePath: BASE+"vendor/tesseract/",
        langPath: BASE+"vendor/lang",
        gzip: true, cacheMethod: "none",
        logger: m => { try{ onProgress && onProgress(m); }catch(_){} }
      });
      await w.setParameters({ preserve_interword_spaces: "1", user_defined_dpi: "300" });
      return w;
    })();
    workerP.catch(()=>{ workerP=null; });
  }
  return workerP;
}

/* ---------- preparazione immagine: ritaglio scontrino, scala, scala di grigi, contrasto ---------- */
async function toBitmap(blob){ try{ return await createImageBitmap(blob,{imageOrientation:"from-image"}); }catch(_){ return await createImageBitmap(blob); } }

function findPaper(bmp){
  // cerca il rettangolo chiaro (la carta) su una miniatura
  const W=200, H=Math.max(1,Math.round(bmp.height*W/bmp.width));
  const c=document.createElement("canvas"); c.width=W; c.height=H; const g=c.getContext("2d",{willReadFrequently:true});
  g.drawImage(bmp,0,0,W,H); const d=g.getImageData(0,0,W,H).data;
  const lum=new Float32Array(W*H); for(let i=0;i<W*H;i++){ const r=d[i*4],gg=d[i*4+1],b=d[i*4+2]; lum[i]=0.299*r+0.587*gg+0.114*b; }
  // soglia: metà fra mediana e il 95° percentile
  const s=Array.from(lum).sort((a,b)=>a-b); const thr=Math.max(120,(s[Math.floor(s.length*0.5)]+s[Math.floor(s.length*0.95)])/2*0.92);
  const colF=new Float32Array(W), rowF=new Float32Array(H);
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){ if(lum[y*W+x]>=thr){ colF[x]++; rowF[y]++; } }
  const span=(arr,n,len)=>{ let best=[0,len-1,0], st=-1; for(let i=0;i<=len;i++){ const on=i<len && arr[i]/n>0.45; if(on&&st<0) st=i; if(!on&&st>=0){ if(i-st>best[2]) best=[st,i-1,i-st]; st=-1; } } return best; };
  const [y0,y1,hh]=span(rowF,W,H);
  // colonne valutate solo sulle righe della carta
  const colF2=new Float32Array(W); for(let y=y0;y<=y1;y++) for(let x=0;x<W;x++) if(lum[y*W+x]>=thr) colF2[x]++;
  const [x0,x1,ww]=span(colF2,Math.max(1,y1-y0+1),W);
  if(ww<W*0.2||hh<H*0.2) return null;
  const k=bmp.width/W, pad=1;
  // bordi della carta riga per riga (per sbiancare il fondo fuori dallo scontrino)
  const edges=[]; const ok=(y,x)=>lum[y*W+x]>=thr;
  for(let y=y0;y<=y1;y++){ let l=x0, r=x1; while(l<x1 && !(ok(y,l)&&ok(y,l+1)&&ok(y,Math.min(W-1,l+2)))) l++; while(r>l && !(ok(y,r)&&ok(y,r-1)&&ok(y,Math.max(0,r-2)))) r--; edges.push([l,r]); }
  // smussa i bordi con la mediana su 9 righe
  const med=(a)=>a.slice().sort((p,q)=>p-q)[a.length>>1];
  const sm=edges.map((e,i)=>{ const a=edges.slice(Math.max(0,i-4),i+5); return [med(a.map(z=>z[0])),med(a.map(z=>z[1]))]; });
  const x=Math.max(0,(x0-pad)*k), y=Math.max(0,(y0-pad)*k);
  return { x, y, w:Math.min(bmp.width-x,(ww+2*pad)*k), h:Math.min(bmp.height-y,(hh+2*pad)*k), k, y0, edges:sm, tw:W };
}

async function prepare(blob, o){
  o=o||{}; const bmp=(blob instanceof ImageBitmap)?blob:await toBitmap(blob);
  let r=o.nopaper?null:findPaper(bmp); const full={x:0,y:0,w:bmp.width,h:bmp.height};
  if(!r || (r.w*r.h)>0.97*bmp.width*bmp.height) r=full;
  const targetW=o.width||1500; let sc=targetW/r.w; sc=Math.max(0.5,Math.min(sc,3.2));
  const W=Math.round(r.w*sc), H=Math.round(r.h*sc);
  const c=document.createElement("canvas"); c.width=W; c.height=H; const g=c.getContext("2d",{willReadFrequently:true});
  g.imageSmoothingQuality="high"; g.drawImage(bmp,r.x,r.y,r.w,r.h,0,0,W,H);
  const im=g.getImageData(0,0,W,H), d=im.data, n=W*H;
  const L=new Float32Array(n); for(let i=0;i<n;i++) L[i]=0.299*d[i*4]+0.587*d[i*4+1]+0.114*d[i*4+2];
  // normalizzazione locale (toglie ombre e carta grigia): divide per lo sfondo stimato con media su finestra larga
  const ii=new Float64Array((W+1)*(H+1));
  for(let y=0;y<H;y++){ let row=0; for(let x=0;x<W;x++){ row+=L[y*W+x]; ii[(y+1)*(W+1)+x+1]=ii[y*(W+1)+x+1]+row; } }
  const R=Math.round(Math.max(W,H)/40);
  for(let y=0;y<H;y++){ const ya=Math.max(0,y-R), yb=Math.min(H,y+R+1); for(let x=0;x<W;x++){ const xa=Math.max(0,x-R), xb=Math.min(W,x+R+1);
    const m=(ii[yb*(W+1)+xb]-ii[ya*(W+1)+xb]-ii[yb*(W+1)+xa]+ii[ya*(W+1)+xa])/((yb-ya)*(xb-xa));
    let v; if(o.plain){ v=L[y*W+x]; } else { v=L[y*W+x]/(m*1.06+1)*255; v = v>=235?255 : v<=60?0 : (v-60)*255/175; } // contrasto
    const j=(y*W+x)*4; d[j]=d[j+1]=d[j+2]=v; } }
  // fuori dalla carta: bianco
  if(o.mask && r.edges){ const f=sc*r.k, inset=Math.round(f*1.2);
    for(let yy=0;yy<H;yy++){ const ty=Math.min(r.edges.length-1,Math.max(0,Math.floor((yy/sc+r.y)/r.k)-r.y0)); const e=r.edges[ty]; if(!e) continue;
      const L0=Math.round((e[0]*r.k-r.x)*sc)+inset, R0=Math.round(((e[1]+1)*r.k-r.x)*sc)-inset;
      for(let xx=0;xx<W;xx++){ if(xx<L0||xx>R0){ const j=(yy*W+xx)*4; d[j]=d[j+1]=d[j+2]=255; } } } }
  g.putImageData(im,0,0);
  return { canvas:c, crop:r!==full };
}

/* ---------- lettura dei campi ---------- */
const num = s => { if(s==null) return NaN; s=String(s).replace(/[Oo]/g,"0").replace(/\s/g,""); const m=s.match(/-?\d{1,3}(?:[.']\d{3})*[,.]\d{2}(?!\d)|-?\d+[,.]\d{2}(?!\d)/); if(!m) return NaN; let t=m[0]; t=t.replace(/[.'](?=\d{3}[,.])/g,""); return parseFloat(t.replace(",",".")); };
const AMT = /(-?\d{1,3}(?:[.']\d{3})*[,.]\s?\d{2}|-?\d+[,.]\s?\d{2})(?![\d%])/g;
const amountsIn = line => { const out=[]; let m; AMT.lastIndex=0; while((m=AMT.exec(line))) { const v=num(m[1].replace(/\s/g,"")); if(isFinite(v)) out.push(v); } return out; };
const norm = s => String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toUpperCase();

const PROV="AG AL AN AO AP AQ AR AT AV BA BG BI BL BN BO BR BS BT BZ CA CB CE CH CL CN CO CR CS CT CZ EN FC FE FG FI FM FR GE GO GR IM IS KR LC LE LI LO LT LU MB MC ME MI MN MO MS MT NA NO NU OR PA PC PD PE PG PI PN PO PR PT PU PV PZ RA RC RE RG RI RM RN RO SA SI SO SP SR SS SU SV TA TE TN TO TP TR TS TV UD VA VB VC VE VI VR VT VV".split(" ");
// capoluoghi e città frequenti -> provincia e coordinate (servono a mappa e filtri anche offline)
const CITIES={"ROMA":["RM",41.9028,12.4964],"MILANO":["MI",45.4642,9.19],"NAPOLI":["NA",40.8518,14.2681],"TORINO":["TO",45.0703,7.6869],"PALERMO":["PA",38.1157,13.3615],"GENOVA":["GE",44.4056,8.9463],"BOLOGNA":["BO",44.4949,11.3426],"FIRENZE":["FI",43.7696,11.2558],"BARI":["BA",41.1171,16.8719],"CATANIA":["CT",37.5079,15.083],"VENEZIA":["VE",45.4408,12.3155],"VERONA":["VR",45.4384,10.9916],"MESSINA":["ME",38.1938,15.554],"PADOVA":["PD",45.4064,11.8768],"TRIESTE":["TS",45.6495,13.7768],"BRESCIA":["BS",45.5416,10.2118],"TARANTO":["TA",40.4644,17.247],"PRATO":["PO",43.8777,11.1022],"PARMA":["PR",44.8015,10.3279],"MODENA":["MO",44.6471,10.9252],"REGGIO CALABRIA":["RC",38.1113,15.6473],"PERUGIA":["PG",43.1107,12.3908],"LIVORNO":["LI",43.5485,10.3106],"CAGLIARI":["CA",39.2238,9.1217],"FOGGIA":["FG",41.4622,15.5446],"SALERNO":["SA",40.6824,14.7681],"MATERA":["MT",40.6664,16.6043],"POTENZA":["PZ",40.6404,15.8056],"LECCE":["LE",40.3515,18.175],"BRINDISI":["BR",40.6327,17.9418],"COSENZA":["CS",39.2983,16.2537],"CATANZARO":["CZ",38.9098,16.5877],"PESCARA":["PE",42.4618,14.2161],"ANCONA":["AN",43.6158,13.5189],"LATINA":["LT",41.4676,12.9037],"APRILIA":["LT",41.5947,12.6539],"FROSINONE":["FR",41.6396,13.3426],"VITERBO":["VT",42.4207,12.1077],"RIETI":["RI",42.4044,12.8567],"CASERTA":["CE",41.0747,14.3324],"AVELLINO":["AV",40.914,14.7906],"BENEVENTO":["BN",41.1298,14.7826],"ALTAMURA":["BA",40.8268,16.5527],"GRAVINA IN PUGLIA":["BA",40.8203,16.4226],"POLICORO":["MT",40.2128,16.6782],"PISTICCI":["MT",40.3907,16.5592],"MONTESCAGLIOSO":["MT",40.5527,16.6667],"BERGAMO":["BG",45.6983,9.6773],"MONZA":["MB",45.5845,9.2744],"COMO":["CO",45.8081,9.0852],"VARESE":["VA",45.8206,8.8251],"PAVIA":["PV",45.1847,9.1582],"PISA":["PI",43.7228,10.4017],"LUCCA":["LU",43.8429,10.5027],"SIENA":["SI",43.3188,11.3308],"AREZZO":["AR",43.4633,11.8796],"RIMINI":["RN",44.0678,12.5695],"RAVENNA":["RA",44.4184,12.2035],"FERRARA":["FE",44.8381,11.6198],"TRENTO":["TN",46.0748,11.1217],"BOLZANO":["BZ",46.4983,11.3548],"UDINE":["UD",46.0711,13.2346],"VICENZA":["VI",45.5455,11.5354],"TREVISO":["TV",45.6669,12.243],"SASSARI":["SS",40.7259,8.5557],"SIRACUSA":["SR",37.0755,15.2866],"RAGUSA":["RG",36.9269,14.7255],"TRAPANI":["TP",38.0176,12.537],"AGRIGENTO":["AG",37.3111,13.5765],"L'AQUILA":["AQ",42.3498,13.3995],"CAMPOBASSO":["CB",41.5603,14.6627],"TERNI":["TR",42.5636,12.6427]};

function parseReceipt(text, extra){
  const raw=String(text||"").replace(/\r/g,"");
  const lines=raw.split("\n").map(l=>l.replace(/[|“”‘’«»]/g," ").replace(/\s+/g," ").trim()).filter(l=>l.length>1);
  const N=lines.map(norm);
  const all=N.join("\n");
  const out={ leggibile:true, data:null, ora:null, negozio:null, ragioneSociale:null, partitaIva:null, indirizzo:null, citta:null, provincia:null, cap:null, paese:"Italia", lat:null, lng:null,
    totale:null, valuta:"EUR", iva:null, pagamento:null, categoria:"altro", voci:[], descrizione:null, numeroDocumento:null, detrazione:null, codiceFiscale:false, km:null, carburante:null, _conf:{} };

  /* bolletta / fattura di un fornitore (acqua, luce, gas, telefono) */
  const billHits=["FATTURA","BOLLETTA","FORNITURA","INTESTATARIO","SCADENZA","CONTRATTO","CODICE CLIENTE","PERIODO","LETTURA","CONSUMO","MISURATORE","CONTATORE","\\bPOD\\b","\\bPDR\\b","TOTALE DA PAGARE"].filter(k=>new RegExp(k).test(all)).length;
  const isBill = billHits>=3 && !/DOCUMENTO COMMERCIALE|SCONTRINO/.test(all);
  out.bolletta = isBill;
  /* data e ora */
  const dates=[]; const reD=/(\d{1,2})\s?[\/\-.]\s?(\d{1,2})\s?[\/\-.]\s?(\d{4}|\d{2})(?!\d)/g; let m;
  N.forEach((l,i)=>{ reD.lastIndex=0; while((m=reD.exec(l))){ let d=+m[1], mo=+m[2], y=+m[3]; if(y<100) y+=2000; if(d>=1&&d<=31&&mo>=1&&mo<=12&&y>=2000&&y<=2099){ const iso=y+"-"+String(mo).padStart(2,"0")+"-"+String(d).padStart(2,"0"); const t=new Date(iso+"T12:00:00"); const due=/CADENZA|SCADE|ENTRO IL|DA PAGARE ENTRO|PAGARE ENTRO/.test(l)||(/SCADENZA|SCADE/.test(N[i-1]||"")&&!/\d/.test(N[i-1]||""));
        if(due){ if(!out.scadenza) out.scadenza=iso; continue; }
        const per=/PERIODO|DAL\b|AL\b|LETTUR|CONSUM/.test(l);
        if(t<=new Date(Date.now()+86400e3*2)) dates.push({iso,i,score:(/FATTURA.*DEL\b|EMESS|DATA (FATTURA|EMISSIONE|DOCUMENTO)/.test(l)?6:0)+(/DATA|DEL /.test(l)?2:0)+(String(m[3]).length===4?1:0)-(per?2:0)}); } } });
  if(dates.length){ const cnt={}; dates.forEach(d=>cnt[d.iso]=(cnt[d.iso]||0)+1+d.score); out.data=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0]; }
  const tm=all.match(/(?:ORA|ORE|\b)\s?([01]?\d|2[0-3])[:.]([0-5]\d)(?![\d,.]*\s?(?:EUR|€))/);
  { const ts=[]; N.forEach(l=>{ const r=/(?:^|[^\d,.])([01]?\d|2[0-3])[:]([0-5]\d)(?!\d)/g; let k; while((k=r.exec(l))) ts.push(k[1].padStart(2,"0")+":"+k[2]); }); if(ts.length) out.ora=ts[0]; else if(tm) out.ora=tm[1].padStart(2,"0")+":"+tm[2]; }

  /* partita IVA, documento */
  const piva=all.match(/(?:P\.?\s?)?I\.?V\.?A[\s.:]*(?:IT)?\s?([0-9OI]{11})(?!\d)/); if(piva) out.partitaIva=piva[1].replace(/O/g,"0").replace(/I/g,"1");
  const docn=all.match(/DOCUMENTO\s+N[.,°:]?\s*([0-9]{3,5}\s?-\s?[0-9]{3,5})/)||all.match(/SCONTRINO\s+N[.,°:]?\s*([0-9\-]{3,12})/);
  if(docn) out.numeroDocumento=docn[1].replace(/\s/g,"");
  out.codiceFiscale=/\b[A-Z]{6}\d{2}[A-EHLMPRST]\d{2}[A-Z]\d{3}[A-Z]\b/.test(all.replace(/\s/g," "));

  /* totale: voto fra le righe con parole chiave + ricorrenze */
  const cand={}; const add=(v,w,why)=>{ if(!(v>0&&v<100000)) return; const k=v.toFixed(2); cand[k]=(cand[k]||0)+w; };
  const strongV=new Set();
  const STRONG=/T?OTALE\s+(DA\s+)?PAGARE|T?OTALE\s+FA[TIL1]{1,3}|TOTALE\s+BOLLETT|IMPORTO\s+(DA\s+)?PAGARE|NETTO\s+(DA\s+|A\s+)?PAGARE|TOTALE\s+DOVUTO|IMPORTO\s+TOTALE|TOTALE\s+DOCUMENTO/;
  N.forEach((l,i)=>{
    const a=amountsIn(l); const next=amountsIn(N[i+1]||"");
    let pick = a.length?a[a.length-1]:(next.length&&!/[A-Z]{4}/.test(N[i+1]||"")?next[next.length-1]:null);
    // su documenti a colonne l'importo giusto sta DOPO la parola chiave (o sotto), non prima
    const km=l.match(STRONG)||l.match(/\bTOTALE\b/);
    if(km){ const after=amountsIn(l.slice(km.index)); if(after.length) pick=after[0]; else { const col=km.index; const below=[N[i+1],N[i+2]].map(x=>{ const r=[]; let mm; AMT.lastIndex=0; const xx=x||""; while((mm=AMT.exec(xx))){ if(mm.index>=col-6 || col<8){ const v=num(mm[1].replace(/\s/g,"")); if(isFinite(v)) r.push(v); } } return r; }).find(x=>x.length); if(below) pick=below[0]; else if(a.length && /\S\s{3,}\S/.test(l) && amountsIn(l).length && l.search(AMT)<col) { return; } else if(a.length && isBill) { add(a[a.length-1],0.5); return; } } }
    if(pick==null) return;
    if(STRONG.test(l) && (strongV.add(pick.toFixed(2)),true) && !/ACCONT|COMPENSAZ|PRECEDENT/.test(l)) add(pick,8);
    else if(/TOTALE\s+COMPLESSIVO|TOT\.?\s*COMPLESSIVO/.test(l)) add(pick,6);
    else if(/IMPORTO\s+(PAGATO|EURO|EUR)|IMPORTO\s*€|TOTALE\s+(EURO|EUR|€)|\bTOTALE\b(?!.*IVA)|\bTOT\b/.test(l) && !/SUBTOTALE|IMPONIBILE|RESTO|CONTANTE|SCONTO|ESENTE|ADDEBIT|CREDIT|ACCONT|COMPENSAZ/.test(l)) add(pick,4);
    else if(/PAGAMENTO\s+(ELETTRONICO|CONTANTE)|CARTA|BANCOMAT|POS\b/.test(l)) add(pick,1.5);
    if(/RESTO|CONTANTE\s+RICEVUTO|DI CUI IVA|IVA\b/.test(l)) add(pick,-2);
    if(isBill && /QUOTA|ACQUEDOTTO|FOGNATUR|DEPURAZ|ONERI|PEREQUAZ|ACCONT|IMPONIBILE|ESENTE|CONSUMO|SPESA PER|MATERIA|TRASPORTO|GESTIONE|DEPOSITO|CANONE|ACCISE|\/MC|\/KWH|\/SMC/.test(l) && !/TOTALE|PAGARE/.test(l)) add(pick,-1.5);
  });
  // importi stampati in grande (di solito il totale)
  if(isBill && extra && extra.big) extra.big.forEach(v=>add(v,6));
  // imponibile + IVA = totale
  { let imp=null, iv=null; N.forEach(l=>{ const a=amountsIn(l); if(!a.length) return; if(/IMPONIBILE/.test(l)&&imp==null) imp=a[a.length-1]; else if(/TOTALE IVA|^IVA\b/.test(l)&&iv==null) iv=a[a.length-1]; }); if(imp!=null&&iv!=null&&iv<imp) add(Math.round((imp+iv)*100)/100, 3); }
  // ogni importo ripetuto più volte è un buon indizio
  const freq={}; N.forEach(l=>amountsIn(l).forEach(v=>{ if(v>0){ const k=v.toFixed(2); freq[k]=(freq[k]||0)+1; } }));
  Object.keys(freq).forEach(k=>{ if(freq[k]>1) cand[k]=(cand[k]||0)+freq[k]*1.2; });

  /* carburante */
  const fuelW=/(DIESEL|GASOLIO|BENZINA|SENZA\s?PB|SP\s?95|BLUE\s?DIESEL|HI-?Q|V-?POWER|GPL|METANO|SUPREME|EXCELLIUM|ADBLUE)/;
  const isFuelStation=/(STAZIONE DI SERVIZIO|CARBURANT|\bIP\b|\bQ8\b|\bENI\b|ENILIVE|ESSO|TAMOIL|AGIP|\bAPI\b|SHELL|TOTALERG|ERG\b|REPSOL|KUWAIT|DISTRIBUTOR|EROGATOR|POMPA)/.test(all);
  let litri=null, pl=null, prodotto=null;
  { const fm=all.match(fuelW); if(fm) prodotto=fm[1]==="GASOLIO"?"Diesel":fm[1].charAt(0)+fm[1].slice(1).toLowerCase().replace(/\s/g,""); }
  N.forEach((l,i)=>{
    let k=l.match(/(?:EUR\s?\/\s?L|€\s?\/\s?L|PREZZO(?:\s+UNIT\w*)?|P\.?U\.?)\D{0,6}(\d[.,]\d{3})(?!\d)/); if(k&&!pl) pl=+k[1].replace(",",".");
    k=l.match(/(?:(?<![\/A-Z])L(?:ITRI|T)?\.?\s{0,2}|QUANTIT\w*\'?\s{0,3}L?\s?)(\d{1,3}[.,]\d{2,3})(?!\d)/); if(k&&!litri) litri=+k[1].replace(",",".");
    k=l.match(/(\d{1,3}[.,]\d{2,3})\s?(?:L|LT|LITRI)\b/); if(k&&!litri) litri=+k[1].replace(",",".");
  });
  if(!pl){ const k=all.match(/\b(1[.,]\d{3})\b/); if(k && (isFuelStation||prodotto)) pl=+k[1].replace(",","."); }
  if(litri&&pl&&Math.abs(litri-pl)<0.001) litri=null;
  if(litri&&pl){ const t=Math.round(litri*pl*100)/100; Object.keys(cand).forEach(k=>{ if(Math.abs(+k-t)<=0.06) cand[k]+=5; }); if(!Object.keys(cand).some(k=>Math.abs(+k-t)<=0.06)) add(t,3); }

  const ranked=Object.keys(cand).filter(k=>cand[k]>0).sort((a,b)=>cand[b]-cand[a]||(+b)-(+a));
  if(ranked.length){ out.totale=+ranked[0]; out._conf.totale=cand[ranked[0]]; }
  if(isBill && out.totale!=null && !strongV.has(ranked[0]) && !(extra&&extra.big&&extra.big.includes(out.totale))) out._conf.totale=Math.min(out._conf.totale,2); // bolletta senza "totale da pagare" leggibile: da controllare

  /* ricevuta POS nella stessa foto: l'importo addebitato sulla carta è quello reale (mance, coperti aggiunti, conti divisi) */
  { const POSK=/TRANSAZIONE\s+(ESEGUITA|APPROVATA|AUTORIZZATA|ACCETTATA)|COD(ICE)?\.?\s*(DI\s+)?AUT|AUTORIZZAZIONE|A\.?I\.?I\.?C|\bSTAN\b|\bTERMINAL[EI]?\b|\bTML\b|CONTACTLESS|PAGOBANCOMAT|COPIA\s+(ESERCENTE|CLIENTE|TITOLARE)|RICEVUTA\s+(DI\s+)?PAGAMENTO|\bACQUISTO\b|\bESERCENTE\b|\bPAN\b|\*{4}\s?\d{4}/;
    const kIdx=N.map((l,i)=>POSK.test(l)?i:-1).filter(i=>i>=0);
    if(kIdx.length>=2){
      let best=null;
      N.forEach((l,i)=>{ if(!/IMPORTO|\bIMP\b|AMOUNT|^\s*(EUR|€)\s*\d|\bTOTALE\s+(EUR|€)/.test(l) || /PAGARE|COMPLESSIVO|IVA|MANCIA|SCONTO/.test(l)) return;
        const a=amountsIn(l).length?amountsIn(l):amountsIn(N[i+1]||""); if(!a.length) return; const v=a[a.length-1]; if(!(v>0)) return;
        const d=Math.min(...kIdx.map(k=>Math.abs(k-i))); if(d<=12 && (!best||d<best.d)) best={v,d}; });
      if(best && out.totale!=null){
        const sc=out.totale, pv=best.v;
        if(Math.abs(pv-sc)<0.01){ out._conf.totale=Math.max(out._conf.totale||0,8); }
        else if(pv>=sc*0.3 && pv<=sc*3+50){ out.totale=pv; out._conf.totale=Math.max(out._conf.totale||0,7);
          const diff=Math.round((pv-sc)*100)/100; const f=x=>x.toFixed(2).replace(".",",");
          out._pos="Importo dalla ricevuta POS (scontrino "+f(sc)+" €"+(diff>0?", +"+f(diff)+" € mancia o extra":", pagato "+f(-diff)+" € in meno")+")"; }
      } else if(best && out.totale==null){ out.totale=best.v; out._conf.totale=6; }
      if(best) out.pagamento=out.pagamento||"carta";
    } }
  // correzione: totale "troppo corto" (63,0 -> 63,09) se compare un importo compatibile
  if(out.totale!=null && litri && pl){ const t=Math.round(litri*pl*100)/100; if(Math.abs(t-out.totale)>0.06 && Math.abs(t-out.totale)<1) out.totale=t; }

  if(!isBill && (litri||(isFuelStation&&prodotto))){ out.categoria="carburante"; out.carburante={prodotto:prodotto||null, litri:litri||null, prezzoLitro:pl||null}; if(out.totale && pl && !litri) out.carburante.litri=Math.round(out.totale/pl*100)/100; }

  /* IVA */
  N.forEach((l,i)=>{ if(/DI CUI IVA|TOTALE IVA|IVA TOTALE|IMPOSTA/.test(l)){ const a=amountsIn(l); const b=amountsIn(N[i+1]||""); const v=a.length?a[a.length-1]:(b.length?b[0]:null); if(v!=null && out.iva==null && (!out.totale||v<out.totale)) out.iva=v; } });

  if(out.iva==null && out.totale && out.valuta!=="CHF"){ const rates=[...new Set((all.match(/\b(22|10|5|4)\s?%/g)||[]).map(x=>parseInt(x)))]; if(rates.length===1 && !/ESENT|N[1-6]\b/.test(all)) out.iva=Math.round(out.totale*rates[0]/(100+rates[0])*100)/100; }
  /* pagamento */
  if(/BANCOMAT|PAGOBANCOMAT|MAESTRO/.test(all)) out.pagamento="bancomat";
  else if(/AMERICAN EXPRESS|AMEX|VISA|MASTERCARD|MASTER CARD|CARTA DI CREDITO|CREDITO/.test(all)) out.pagamento="carta";
  else if(/CONTANT|RESTO/.test(all)) out.pagamento="contanti";
  else if(/PAGAMENTO ELETTRONICO|POS\b|CARTA/.test(all)) out.pagamento="carta";

  /* valuta e nazione (per chi viaggia) */
  const COUNTRY=[["Svizzera",/SVIZZERA|SCHWEIZ|SUISSE|SWITZERLAND|\bCH-\d{4}\b|\bMWST\b.*\bCHF\b|\bCHE-\d{3}/,"CHF"],["Regno Unito",/UNITED KINGDOM|ENGLAND|LONDON|SCOTLAND|\bVAT NO\b|\bVAT REG|\bGB ?\d{9}\b/,"GBP"],["Francia",/FRANCE|\bTVA\b|SIRET|\bSIREN\b|PARIS\b/,"EUR"],["Germania",/DEUTSCHLAND|GERMANY|\bUST-?ID|STEUER-?NR|\bMWST\b|BERLIN|MUNCHEN|MUENCHEN/,"EUR"],["Austria",/OSTERREICH|OESTERREICH|AUSTRIA|\bATU\d{8}|WIEN\b/,"EUR"],["Spagna",/ESPANA|SPAIN|\bNIF\b|\bCIF\b|MADRID|BARCELONA/,"EUR"],["Portogallo",/PORTUGAL|\bNIPC\b|LISBOA/,"EUR"],["Paesi Bassi",/NEDERLAND|NETHERLANDS|\bBTW\b|AMSTERDAM/,"EUR"],["Belgio",/BELGI(QUE|E|UM)|BRUXELLES|BRUSSEL/,"EUR"],["Grecia",/GREECE|HELLAS|ATHENS|\bAFM\b/,"EUR"],["Croazia",/HRVATSKA|CROATIA|\bOIB\b|\bPDV\b/,"EUR"],["Slovenia",/SLOVENIJA|SLOVENIA|\bDDV\b|LJUBLJANA/,"EUR"],["Malta",/\bMALTA\b/,"EUR"],["San Marino",/SAN MARINO|\bCOE\b/,"EUR"],["Monaco",/MONACO|MONTE-?CARLO/,"EUR"],["Stati Uniti",/\bUSA\b|UNITED STATES|SALES TAX|\bTAX\b.*\$/,"USD"],["Svezia",/SVERIGE|SWEDEN|\bMOMS\b.*\bKR\b/,"SEK"],["Norvegia",/NORGE|NORWAY/,"NOK"],["Danimarca",/DANMARK|DENMARK/,"DKK"],["Polonia",/POLSKA|POLAND|\bNIP\b/,"PLN"],["Repubblica Ceca",/CESKA|CZECH|\bDIC\b/,"CZK"],["Ungheria",/MAGYAR|HUNGARY|\bADOSZAM/,"HUF"],["Turchia",/TURKIYE|TURKEY|ISTANBUL/,"TRY"],["Emirati Arabi",/DUBAI|ABU DHABI|\bUAE\b|\bTRN\b/,"AED"],["Marocco",/MAROC|MOROCCO|MARRAKECH|CASABLANCA/,"MAD"],["Giappone",/JAPAN|TOKYO|OSAKA/,"JPY"],["Thailandia",/THAILAND|BANGKOK/,"THB"]];
  const CUR=[["CHF",/\bCHF\b|\bSFR\b|\bFR\.\s?\d/],["GBP",/£|\bGBP\b/],["USD",/US\s?\$|\bUSD\b/],["SEK",/\bSEK\b/],["NOK",/\bNOK\b/],["DKK",/\bDKK\b/],["PLN",/\bPLN\b|\bZL\b/],["CZK",/\bCZK\b|\bKC\b/],["HUF",/\bHUF\b|\d\s?FT\b/],["JPY",/¥|\bJPY\b|\bYEN\b/],["TRY",/₺|\bTRY\b|\bTL\b/],["AED",/\bAED\b/],["MAD",/\bMAD\b|\bDHS?\b/],["THB",/฿|\bTHB\b|\bBAHT\b/],["CAD",/\bCAD\b/],["AUD",/\bAUD\b/]];
  const itMarks=(/DOCUMENTO COMMERCIALE|SCONTRINO|P\.?\s?IVA|PARTITA IVA|CODICE FISCALE/.test(all)?2:0)+(/\b\d{5}\s+[A-Z' ]{3,}\s*\(?[A-Z]{2}\)?\s*$/m.test(all)?1:0);
  let paese=null, curFromCountry=null; for(const [n,re,c] of COUNTRY){ if(re.test(all)){ paese=n; curFromCountry=c; break; } }
  if(itMarks>=2 && paese && !/SVIZZERA|SCHWEIZ|SUISSE|CHF/.test(all)) { paese=null; curFromCountry=null; }
  if(isBill && paese && /FATTURA|BOLLETTA|FORNITURA|INTESTATARIO/.test(all) && !/SVIZZERA|SCHWEIZ|SUISSE|CHF/.test(all)) { paese=null; curFromCountry=null; }
  const eurHits=(raw.match(/€|\bEUR\b|\bEURO\b/gi)||[]).length;
  let valuta=null; for(const [c,re] of CUR){ if(re.test(all) || re.test(raw)){ valuta=c; break; } }
  if(!valuta && /\$/.test(raw) && !eurHits) valuta=curFromCountry&&curFromCountry!=="EUR"?curFromCountry:"USD";
  if(valuta && eurHits>2 && valuta!=="CHF") valuta=null; // scontrino in euro che cita un'altra valuta
  out.valuta = valuta || (curFromCountry && !eurHits ? curFromCountry : "EUR");
  out.paese = paese || (out.valuta==="EUR"?"Italia":({CHF:"Svizzera",GBP:"Regno Unito",USD:"Stati Uniti",SEK:"Svezia",NOK:"Norvegia",DKK:"Danimarca",PLN:"Polonia",CZK:"Repubblica Ceca",HUF:"Ungheria",JPY:"Giappone",TRY:"Turchia",AED:"Emirati Arabi",MAD:"Marocco",THB:"Thailandia",CAD:"Canada",AUD:"Australia"})[out.valuta]||null);

  /* luogo: CAP + città + provincia */
  const places=[];
  N.forEach((l,i)=>{ const k=l.match(/\b(\d{5})\s+([A-Z' ]{3,30}?)\s*\(?\b([A-Z]{2})\)?\s*$/); if(k && PROV.includes(k[3])) places.push({cap:k[1],citta:k[2].trim(),prov:k[3],i}); });
  // punto vendita più in basso (es. "MATERA - TIMMARI") vince sulla sede legale
  let pv=null; N.forEach((l,i)=>{ Object.keys(CITIES).forEach(c=>{ const re=new RegExp("(^|[^A-Z])"+c.replace("'","'?")+"([^A-Z]|$)"); if(re.test(l)) { if(!pv || i>pv.i) pv={citta:c,i}; } }); });
  if(out.paese && out.paese!=="Italia"){ places.length=0; pv=null; }
  let place=places[0]||null;
  if(pv && (!place || (pv.i>place.i+3 && pv.citta!==place.citta))){ out.citta=pv.citta; out.provincia=CITIES[pv.citta][0]; }
  else if(place){ out.citta=place.citta; out.provincia=place.prov; out.cap=place.cap; const prev=(N[place.i-1]||"").replace(/^[^A-Z]*[A-Z]?\W+(?=VIA|V\.LE|PIAZZA|CORSO|LARGO|STRADA|CONTRADA)/,""); if(/^(VIA|V\.LE|VIALE|PIAZZA|P\.ZZA|CORSO|C\.SO|LARGO|STRADA|S\.S\.|SS|CONTRADA|C\.DA|LOC)/.test(prev)) out.indirizzo=lines[place.i-1].replace(/^.*?(?=(Via|VIA|Viale|VIALE|Piazza|PIAZZA|Corso|CORSO|Largo|LARGO|Strada|STRADA|Contrada|CONTRADA)\b)/,""); }
  if(out.citta && out.paese==='Italia'){ const c=CITIES[out.citta]; if(c){ out.lat=c[1]; out.lng=c[2]; if(!out.provincia) out.provincia=c[0]; } }
  if(!out.indirizzo){ const a=lines.find((l,i)=>/^(VIA|VIALE|PIAZZA|CORSO|LARGO|STRADA|CONTRADA)\b/.test(N[i])); if(a && !(pv && out.citta===pv.citta && places[0] && N.indexOf(norm(a))<places[0].i)) out.indirizzo=a; }

  /* negozio */
  const KNOWN=[["GLOBO","Globo"],["ESSELUNGA","Esselunga"],["CONAD","Conad"],["COOP","Coop"],["CARREFOUR","Carrefour"],["LIDL","Lidl"],["EUROSPIN","Eurospin"],["PENNY","Penny"],["MD ","MD"],["DESPAR","Despar"],["SPAR","Spar"],["IPERCOOP","Ipercoop"],["PAM","Pam"],["TIGOTA","Tigotà"],["DECATHLON","Decathlon"],["IKEA","Ikea"],["LEROY","Leroy Merlin"],["MEDIAWORLD","MediaWorld"],["UNIEURO","Unieuro"],["ZARA","Zara"],["H&M","H&M"],["OVS","OVS"],["AUTOGRILL","Autogrill"],["MCDONALD","McDonald's"],["FARMACIA","Farmacia"],["PARAFARMACIA","Parafarmacia"],["Q8","Q8"],["ENILIVE","Enilive"],["ESSO","Esso"],["TAMOIL","Tamoil"],["AGIP","Agip"],["SHELL","Shell"],["REPSOL","Repsol"],["TOTALERG","TotalErg"],["AUTOSTRAD","Autostrade"],["TELEPASS","Telepass"]];
  const UTIL=[["ACQUEDOTTO ?LUCANO","Acquedotto Lucano"],["ACQUEDOTTO ?PUGLIESE","Acquedotto Pugliese"],["ENEL ENERGIA|SERVIZIO ELETTRICO NAZIONALE|\\bENEL\\b","Enel"],["PLENITUDE","Eni Plenitude"],["\\bA2A\\b","A2A"],["\\bHERA\\b","Hera"],["\\bIREN\\b","Iren"],["\\bACEA\\b","Acea"],["EDISON","Edison"],["SORGENIA","Sorgenia"],["ENGIE","Engie"],["ILLUMIA","Illumia"],["OCTOPUS","Octopus Energy"],["ABBANOA","Abbanoa"],["\\bAQP\\b","Acquedotto Pugliese"],["SMAT","SMAT"],["PUBLIACQUA","Publiacqua"],["\\bTIM\\b|TELECOM ITALIA","TIM"],["VODAFONE","Vodafone"],["WIND ?TRE|WINDTRE","WindTre"],["FASTWEB","Fastweb"],["ILIAD","Iliad"],["SKY ITALIA","Sky"]];
  for(const [k,v] of UTIL){ if(new RegExp(k).test(all)){ out.negozio=v; break; } }
  if(!out.negozio && isBill){ const w=all.match(/(?:WWW\.|@(?:PEC\.)?)([A-Z0-9-]{4,})\.(?:IT|COM|EU)\b/); if(w) out.negozio=w[1].charAt(0)+w[1].slice(1).toLowerCase(); }
  if(!out.negozio && isBill){ const STOPW=/^(TOTALE|IMPONIBILE|IVA|FOGNATURA|DEPURAZIONE|QUOTA|QUOTE|ONERI|ESENTE|CONSUMO|ACQUA|FISSA|PEREQUAZIONE|ADDEBITI|CREDITI|DEL|DELLA|DI|PER|SERVIZI|IMPORTO)$/; const a=(all.match(/\b(ACQUEDOTTO|AZIENDA|CONSORZIO|SOCIETA)\s+([A-Z]{3,})(?:\s+([A-Z]{3,}))?/)||[]); if(a.length && !STOPW.test(a[2])) a[2]=a[2]+(a[3]&&!STOPW.test(a[3])?" "+a[3]:""); else a.length=0; if(a.length) out.negozio=(a[1]+" "+a[2]).toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()); }
  if(!out.negozio) for(const [k,v] of KNOWN){ const re=new RegExp("(^|[^A-Z0-9])"+k.trim().replace(/[&]/g,"\\&")+"(?![A-Z0-9])"); if(re.test(all)){ out.negozio=v; break; } }
  if(!out.negozio && !isBill && /\bIP\b/.test(all) && isFuelStation) out.negozio="IP";
  if(!out.negozio && /\bENI\b/.test(all)) out.negozio="Eni";
  const rs=lines.find((l,i)=>i<10 && /(S\.?P\.?A|S\.?R\.?L|S\.?N\.?C|S\.?A\.?S)\b/i.test(l)); if(rs) out.ragioneSociale=rs.replace(/^(\W*\w?\W+)(?=[A-Z]{2})/,"").replace(/\s+\S{1,2}$/,"").slice(0,120);
  if(out.negozio) out._negOk=true;
  if(!out.negozio && !isBill){ const h=lines.slice(0,6).find(l=>/[A-Za-z]{3}/.test(l) && !/DOCUMENTO|SCONTRINO|STAZIONE|VIA |P\.?\s?IVA|TEL/i.test(l)); if(h) out.negozio=h.replace(/[^A-Za-zÀ-ÿ0-9'&. -]/g,"").trim().slice(0,40); }

  /* categoria */
  if(isBill){ out.categoria=pickCat(["casa"]); const tipo=/ACQUEDOTTO|ACQUA|IDRIC|FOGNA|DEPURAZ/.test(all)?"acqua":/GAS\b|\bSMC\b|PDR\b/.test(all)?"gas":/ENERGIA ELETTRICA|\bKWH\b|\bPOD\b|LUCE/.test(all)?"luce":/TELEFON|FIBRA|INTERNET|MOBILE|SIM\b/.test(all)?"telefono":/RIFIUTI|\bTARI\b/.test(all)?"rifiuti":null;
    out.descrizione="Bolletta"+(tipo?" "+tipo:"")+(out.scadenza?" · scadenza "+out.scadenza.split("-").reverse().join("/"):""); }
  else if(out.categoria!=="carburante"){
    if(/FARMACIA|PARAFARMACIA|MEDIC|DENTIST|OTTICA|ANALISI|POLIAMBULATORIO/.test(all)){ out.categoria=pickCat(["salute"]); if(/FARMACIA|MEDIC|DENTIST|ANALISI|OTTICA|POLIAMBULATORIO/.test(all)) out.detrazione="sanitarie"; }
    else if(/AUTOSTRAD|PEDAGGI|TELEPASS|PARCHEGG|TRENITALIA|ITALO|BIGLIETT/.test(all)) out.categoria=pickCat(["trasporti"]);
    else if(/ESSELUNGA|CONAD|COOP|CARREFOUR|LIDL|EUROSPIN|PENNY|DESPAR|SPAR|PAM|SUPERMERCAT|IPERMERCAT|ALIMENTAR|MARKET/.test(all)) out.categoria=pickCat(["spesa","alimentari"]);
    else if(/RISTORANT|PIZZERIA|TRATTORIA|BAR |CAFFE|AUTOGRILL|MCDONALD|COPERT/.test(all)) out.categoria=pickCat(["ristoranti","bar"]);
    else if(/GLOBO|ZARA|H&M|OVS|ABBIGLIAMENTO|CALZATUR|MODA/.test(all)) out.categoria=pickCat(["abbigliamento","shopping"]);
    else if(/OFFICINA|GOMMIST|RICAMBI|CARROZZER|REVISIONE|ELETTRAUTO/.test(all)) out.categoria=pickCat(["veicoli"]);
  }

  /* voci (righe con descrizione + importo, prima del totale) */
  const iTot=N.findIndex(l=>/TOTALE|IMPORTO/.test(l));
  N.slice(0,iTot>0?iTot:N.length).forEach((l,i)=>{ const a=amountsIn(l); if(!a.length) return; const desc=lines[i].replace(AMT,"").replace(/\d{1,2}\s?%/g,"").replace(/[^A-Za-zÀ-ÿ0-9 .'%-]/g,"").replace(/\s+/g," ").trim();
    if(/[A-Za-z]{3}/.test(desc) && !/TEL|IVA\s|P\.IVA|DATA|CASSA|EUR\/L|PREZZO|QUANTIT/i.test(desc) && out.voci.length<15) out.voci.push({descrizione:desc.slice(0,60), importo:a[a.length-1]}); });

  if(out._pos) out.descrizione = out.descrizione ? out.descrizione+" · "+out._pos : out._pos;
  if(!out.descrizione) out.descrizione = out.categoria==="carburante" ? ("Rifornimento"+(prodotto?" "+prodotto.toLowerCase():"")) : null;
  out.leggibile = !!(out.totale || out.data);
  return out;
}
function bigAmounts(d){
  try{ const words=[]; (d.blocks||[]).forEach(b=>(b.paragraphs||[]).forEach(p=>(p.lines||[]).forEach(l=>(l.words||[]).forEach(w=>words.push(w)))));
    const hs=words.filter(w=>/[A-Za-z]{2}/.test(w.text)).map(w=>w.bbox.y1-w.bbox.y0).sort((a,b)=>a-b); if(hs.length<8) return [];
    const med=hs[hs.length>>1]; const out=[];
    words.forEach(w=>{ const h=w.bbox.y1-w.bbox.y0; const m=String(w.text).match(/^€?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})€?$/); if(m && h>=med*1.7 && w.confidence>55){ const v=num(m[1]); if(v>0) out.push([v,h]); } });
    out.sort((x,y)=>y[1]-x[1]); if(!out.length || out[0][1]<med*2.1) return [];
    const top=out.filter(x=>x[1]>=out[0][1]*0.9); const rest=out.filter(x=>x[1]<out[0][1]*0.9);
    if(rest.length && rest[0][1]*1.3>out[0][1]) return [];
    return [...new Set(top.map(x=>x[0]))].slice(0,2);
  }catch(_){ return []; }
}
let CATKEYS=null; function pickCat(prefs){ const ks=CATKEYS||[]; for(const p of prefs){ if(ks.includes(p)) return p; } return ks.includes(prefs[0])?prefs[0]:"altro"; }

function quality(x){ let q=0; if(x.totale){ q+=2+Math.min(4,(x._conf.totale||0)/2); } if(x.data) q+=2; if(x.citta) q+=0.7; if(x.negozio && /^[A-Z][a-z]/.test(x.negozio)) q+=0.5; if(x.partitaIva) q+=0.3;
  if(x.iva && x.totale && x.iva<x.totale) q+=0.5; const c=x.carburante; if(c && c.litri && c.prezzoLitro && x.totale && Math.abs(c.litri*c.prezzoLitro-x.totale)<0.06) q+=3; return q; }
async function readReceipt(blob, opts){
  opts=opts||{}; CATKEYS=opts.categories||CATKEYS;
  const w=await getWorker(opts.onProgress);
  const bmp=await toBitmap(blob);
  const tries=[[{},"6"],[{nopaper:1},"3"],[{mask:1,width:2000},"6"],[{width:1100,mask:1},"6"],[{plain:1,mask:1},"4"]];
  let bill=false;
  let best=null;
  for(let ti=0; ti<tries.length; ti++){ const cur=tries[ti]; const [o,psm]=cur;
    const {canvas}=await prepare(bmp,o);
    await w.setParameters({ tessedit_pageseg_mode: psm });
    const res=(await w.recognize(canvas,{},{text:true,blocks:true})).data; const text=res.text; const info=parseReceipt(text,{big:bigAmounts(res)}); info._testo=text; info._q=quality(info);
    if(info.bolletta && !bill){ bill=true; tries.splice(ti+1,0,[{},"3"],[{nopaper:1,plain:1},"3"]); }
    const neg=(x,y)=>{ if(y && y._negOk && !(x._negOk)){ x.negozio=y.negozio; x._negOk=true; if(x.categoria==="altro"&&y.categoria!=="altro") x.categoria=y.categoria; } };
    if(best) { neg(info,best); neg(best,info); if(info.bolletta||best.bolletta){ for(const k of ["scadenza","descrizione"]) { if(!info[k]&&best[k]) info[k]=best[k]; if(!best[k]&&info[k]) best[k]=info[k]; } info.bolletta=best.bolletta=true; if(info.categoria==="altro") info.categoria=best.categoria; } }
    if(!best || info._q>best._q){ // unisce i campi mancanti dal tentativo precedente
      if(best) for(const k of ["data","ora","citta","provincia","cap","indirizzo","partitaIva","numeroDocumento","iva","negozio"]) if(info[k]==null && best[k]!=null) info[k]=best[k];
      best=info; }
    else { for(const k of ["data","ora","citta","provincia","cap","indirizzo","partitaIva","numeroDocumento","iva"]) if(best[k]==null && info[k]!=null) best[k]=info[k]; }
    if(best._q>=8 && !bill) break;
    if(bill && best.bolletta && best._q>=9 && ti>=2) break;
  }
  if(best.bolletta && !best._negOk) best.negozio=null; // mai un nome inventato
  for(const k of ["valuta","paese"]) if(!best[k]) best[k]=k==="valuta"?"EUR":"Italia";
  if(best.citta && !best.lat){ const c=CITIES[best.citta]; if(c){ best.lat=c[1]; best.lng=c[2]; } }
  return best;
}

window.KairosOCR = { _rec: async(c,psm)=>{ const w=await getWorker(); await w.setParameters({tessedit_pageseg_mode:psm}); return (await w.recognize(c)).data.text; }, readReceipt, parseReceipt, prepare, warmup: (p)=>getWorker(p).then(()=>true) };
})();
