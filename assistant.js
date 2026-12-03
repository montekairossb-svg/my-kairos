/* My Kairos · assistente offline: capisce domande in italiano sui tuoi dati e risponde con i conti esatti */
(function(){
"use strict";
const MESI=["gennaio","febbraio","marzo","aprile","maggio","giugno","luglio","agosto","settembre","ottobre","novembre","dicembre"];
const MESI_B=["gen","feb","mar","apr","mag","giu","lug","ago","set","ott","nov","dic"];
const nrm=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[’']/g," ").replace(/\s+/g," ").trim();
const pad=n=>String(n).padStart(2,"0");
const ymd=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const NUMW={un:1,uno:1,una:1,due:2,tre:3,quattro:4,cinque:5,sei:6,sette:7,otto:8,nove:9,dieci:10,undici:11,dodici:12};

// sinonimi per le categorie dell'app
const CAT_WORDS={
  carburante:["carburante","benzina","diesel","gasolio","rifornim","pieno","pieni","gpl","metano","distributor"],
  alimentari:["spesa alimentare","supermercat","alimentari","spesa al super","cibo","esselunga","conad","coop","lidl","eurospin","carrefour"],
  ristoranti:["ristorant","bar ","bar?","caffe","pizz","mangiare fuori","cene","pranzi","aperitiv"],
  veicoli:["officina","meccanico","tagliand","gomme","pneumatic","ricambi","auto e moto","manutenzion","carrozz"],
  casa:["casa","bollett","luce","gas ","affitto","condomin","mutuo"],
  salute:["salute","farmaci","medic","dentist","visite","ticket","ottic"],
  shopping:["shopping","vestiti","abbigliamento","scarpe","negozi"],
  svago:["svago","viaggi","vacanz","cinema","hotel","divertimento"],
  trasporti:["trasport","pedagg","autostrad","telepass","parchegg","treno","treni","taxi"],
  tasse:["tasse","imposte","f24","imu","multa","multe","burocrazia"],
  abbonamenti:["abbonament","netflix","spotify","palestra","telefono"]
};
const TIPI_SCAD={assicurazione:["assicuraz","rca","polizza"],revisione:["revision"],bollo:["bollo"],tagliando:["tagliand"]};

function create(ctx){
  const S=()=>ctx.state;
  const eur=v=>ctx.eur2(v);
  const today=()=>new Date(ctx.todayStr()+"T12:00:00");

  /* ----- periodo ----- */
  function period(q){
    const t=today(), Y=t.getFullYear(), M=t.getMonth();
    const range=(a,b,label)=>({da:ymd(a),a:ymd(b),label});
    const mm=(y,m)=>range(new Date(y,m,1),new Date(y,m+1,0),(/^[aeiou]/.test(MESI[m])?"ad ":"a ")+MESI[m]+" "+y);
    let m;
    if(/\boggi\b/.test(q)) return range(t,t,"oggi");
    if(/\bieri\b/.test(q)){ const d=new Date(t); d.setDate(d.getDate()-1); return range(d,d,"ieri"); }
    if(/settimana scorsa|scorsa settimana/.test(q)){ const d=new Date(t); const wd=(d.getDay()+6)%7; d.setDate(d.getDate()-wd-7); const e=new Date(d); e.setDate(e.getDate()+6); return range(d,e,"la settimana scorsa"); }
    if(/questa settimana|settimana/.test(q)){ const d=new Date(t); const wd=(d.getDay()+6)%7; d.setDate(d.getDate()-wd); return range(d,t,"questa settimana"); }
    if((m=q.match(/ultim[ie] (\d+|un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici) (giorni|settimane|mesi|anni)/))){ const n=+m[1]||NUMW[m[1]]||1; const d=new Date(t); if(m[2]==="giorni") d.setDate(d.getDate()-n+1); else if(m[2]==="settimane") d.setDate(d.getDate()-7*n+1); else if(m[2]==="mesi") d.setMonth(d.getMonth()-n); else d.setFullYear(d.getFullYear()-n); return range(d,t,"negli ultimi "+n+" "+m[2]); }
    if((m=q.match(/prossim[ie] (\d+|un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici) (giorni|settimane|mesi)/))){ const n=+m[1]||NUMW[m[1]]||1; const d=new Date(t); if(m[2]==="giorni") d.setDate(d.getDate()+n); else if(m[2]==="settimane") d.setDate(d.getDate()+7*n); else d.setMonth(d.getMonth()+n); return range(t,d,"nei prossimi "+n+" "+m[2]); }
    if(/prossimo mese|mese prossimo/.test(q)) return mm(M===11?Y+1:Y,(M+1)%12);
    if(/ultimo mese/.test(q)){ const d=new Date(t); d.setDate(d.getDate()-30); return range(d,t,"negli ultimi 30 giorni"); }
    if(/ultimo anno|ultimi 12 mesi|dodici mesi/.test(q)){ const d=new Date(t); d.setFullYear(Y-1); d.setDate(d.getDate()+1); return range(d,t,"negli ultimi 12 mesi"); }
    if(/mese scorso|scorso mese|mese precedente/.test(q)) return mm(M===0?Y-1:Y, (M+11)%12);
    if(/questo mese|nel mese|del mese|al mese|sto mese/.test(q) && !/ogni mese|al mese in media|media/.test(q)) return mm(Y,M);
    if(/anno scorso|scorso anno|l anno passato/.test(q)) return range(new Date(Y-1,0,1),new Date(Y-1,11,31),"nel "+(Y-1));
    // mese per nome (+ anno opzionale)
    for(let i=0;i<12;i++){ const re=new RegExp("\\b("+MESI[i]+"|"+MESI_B[i]+")\\b(?:\\s+(?:del\\s+)?(\\d{4}))?"); const k=q.match(re); if(k && !(MESI_B[i]==="mar"&&/\bmar\b/.test(q)&&!/marzo/.test(q)) ){ let y=k[2]?+k[2]:Y; if(!k[2] && i>M) y=Y-1; return mm(y,i); } }
    if(/quest anno|questanno|anno corrente|da inizio anno|nel \d{4}|dell anno/.test(q)){ const k=q.match(/\b(20\d{2})\b/); const y=k?+k[1]:Y; return range(new Date(y,0,1), y===Y?t:new Date(y,11,31), "nel "+y); }
    if((m=q.match(/\b(20\d{2})\b/))){ const y=+m[1]; return range(new Date(y,0,1), y===Y?t:new Date(y,11,31), "nel "+y); }
    if(/sempre|in totale|da sempre|tutto|tutte/.test(q)) return {da:"0000-00-00",a:"9999-12-31",label:"in totale"};
    return null;
  }

  /* ----- filtri: categoria, mezzo, città, negozio, pagamento ----- */
  function filters(q){
    const f={};
    for(const k of Object.keys(CAT_WORDS)){ if(ctx.CATS[k] && CAT_WORDS[k].some(w=>q.includes(w.replace("?","")))) { f.cat=k; break; } }
    if(!f.cat){ for(const k of Object.keys(ctx.CATS)){ if(q.includes(nrm(ctx.CATS[k]))) { f.cat=k; break; } } }
    const veh=S().veicoli.filter(v=>!v.esempio || S().veicoli.every(x=>x.esempio));
    for(const v of veh){ const n=nrm(v.nome), tg=nrm(v.targa).replace(/\s/g,""); if((n && n.length>1 && new RegExp("\\b"+n.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\b").test(q)) || (tg && q.replace(/\s/g,"").includes(tg))) { f.veicolo=v; break; } }
    if(!f.veicolo){ const kinds={camper:"camper",moto:"moto",auto:"auto|macchina"}; for(const k of Object.keys(kinds)){ if(new RegExp("\\b("+kinds[k]+")\\b").test(q)){ const c=veh.filter(v=>v.tipo===k); if(c.length===1){ f.veicolo=c[0]; break; } } } }
    const spese=ctx.speseReali();
    const cities=[...new Set(spese.map(s=>nrm(s.citta)).filter(Boolean))].sort((a,b)=>b.length-a.length);
    for(const c of cities){ if(new RegExp("\\b"+c.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\b").test(q)){ f.citta=c; break; } }
    if(!f.citta){ const pv=q.match(/provincia di (\w+)|\bprov\.? (\w{2})\b/); if(pv){ const p=(pv[1]||pv[2]); const hit=spese.find(s=>nrm(s.citta)===p||nrm(s.provincia)===p); if(hit) f.prov=nrm(hit.provincia); } }
    const shops=[...new Set(spese.map(s=>nrm(s.negozio)).filter(x=>x&&x.length>=2))].sort((a,b)=>b.length-a.length);
    for(const sh of shops){ if(sh.length>=3 ? q.includes(sh) : new RegExp("\\b"+sh+"\\b").test(q)){ if(!f.cat || !CAT_WORDS[f.cat].some(w=>sh.includes(w))) { f.negozio=sh; break; } } }
    if(/contanti/.test(q)) f.pag="contanti"; else if(/bancomat/.test(q)) f.pag="bancomat"; else if(/carta di credito|con la carta|american|visa|mastercard/.test(q)) f.pag="carta";
    if(/detraib|detrazion|730|dichiarazione/.test(q)) f.detr=true;
    return f;
  }
  function applyF(list,f,p){
    return list.filter(s=>(!p || (s.data>=p.da && s.data<=p.a)) && (!f.cat || s.categoria===f.cat || (f.cat==="carburante" && s.litri>0)) && (!f.veicolo || s.veicoloId===f.veicolo.id) && (!f.citta || nrm(s.citta)===f.citta) && (!f.prov || nrm(s.provincia)===f.prov) && (!f.negozio || nrm(s.negozio).includes(f.negozio)) && (!f.pag || s.pagamento===f.pag) && (!f.detr || s.detrazione));
  }
  function descF(f,p){ const parts=[]; if(f.cat) parts.push("per "+ctx.catLabel(f.cat).toLowerCase()); if(f.negozio) parts.push("da "+cap(f.negozio)); if(f.veicolo) parts.push("per "+f.veicolo.nome); if(f.citta) parts.push((/^[aeiou]/.test(f.citta)?"ad ":"a ")+cap(f.citta)); if(f.prov) parts.push("in provincia di "+f.prov.toUpperCase()); if(f.pag) parts.push("pagando con "+({contanti:"contanti",bancomat:"bancomat",carta:"carta"})[f.pag]); if(f.detr) parts.push("detraibili"); if(p) parts.push(p.label); return parts.join(" "); }
  const cap=s=>String(s||"").replace(/(^|\s)(\w)/g,(m,a,b)=>a+b.toUpperCase());
  const sum=(a,fn)=>a.reduce((x,y)=>x+(+fn(y)||0),0);
  const fd=s=>ctx.fmtDate(s);

  /* ----- risposte ----- */
  function spending(q,f,p){
    let P=p||period("questo mese");
    let list=applyF(ctx.speseReali(),f,P);
    if(!list.length && !p){ P={da:"0000-00-00",a:"9999-12-31",label:"in totale"}; list=applyF(ctx.speseReali(),f,P); }
    if(!list.length) return "Non trovo spese "+descF(f,P)+".";
    const tot=sum(list,s=>s.importo);
    let out="Hai speso **"+eur(tot)+"** "+descF(f,P)+" ("+list.length+(list.length===1?" spesa":" spese")+").";
    if(!f.cat){ const by={}; list.forEach(s=>by[s.categoria||"altro"]=(by[s.categoria||"altro"]||0)+(+s.importo||0)); const top=Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,3); if(top.length>1) out+="\nLe voci principali: "+top.map(([k,v])=>ctx.catLabel(k).toLowerCase()+" "+eur(v)).join(", ")+"."; }
    if(f.cat==="carburante"){ const l=sum(list,s=>s.litri); if(l>0) out+="\nHai messo **"+fmtN(l,1)+" litri**, in media "+fmtN(tot/l,3)+" €/L."; }
    if(list.length<=4 && list.length>1) out+="\n"+list.slice().sort((a,b)=>a.data<b.data?1:-1).map(s=>"- "+fd(s.data)+" · "+(s.negozio||ctx.catLabel(s.categoria))+" · "+eur(s.importo)).join("\n");
    return out;
  }
  const fmtN=(v,d)=>new Intl.NumberFormat("it-IT",{minimumFractionDigits:d,maximumFractionDigits:d}).format(v);

  function income(q,p){
    const P=p||period("questo mese");
    const list=S().entrate.filter(e=>!e.esempio && e.data>=P.da && e.data<=P.a);
    if(!list.length) return "Non trovo entrate "+P.label+".";
    return "Hai incassato **"+eur(sum(list,e=>e.importo))+"** "+P.label+" ("+list.length+(list.length===1?" entrata":" entrate")+").";
  }
  function balance(q,p){
    const P=p||period("questo mese");
    const sp=sum(applyF(ctx.speseReali(),{},P),s=>s.importo), en=sum(S().entrate.filter(e=>!e.esempio && e.data>=P.da && e.data<=P.a),e=>e.importo);
    const d=en-sp;
    return (d>=0?"Hai risparmiato **"+eur(d)+"** ":"Hai speso **"+eur(-d)+"** più di quanto hai incassato ")+P.label+": entrate "+eur(en)+", spese "+eur(sp)+".";
  }
  function deadlines(q,f){
    let list=S().scadenze.filter(s=>!s.esempio || S().scadenze.every(x=>x.esempio));
    let tipo=null; for(const k of Object.keys(TIPI_SCAD)) if(TIPI_SCAD[k].some(w=>q.includes(w))) tipo=k;
    if(f.veicolo) list=list.filter(s=>s.veicoloId===f.veicolo.id);
    if(tipo) list=list.filter(s=>(s.tipo===tipo) || nrm(s.titolo).includes(tipo.slice(0,6)));
    else { const am={casa:"casa|bollett",tasse:"tasse|imu|f24",abbonamenti:"abbonament",salute:"salute|visita",documenti:"document|passaporto|patente|carta d identita"}; for(const k of Object.keys(am)) if(new RegExp(am[k]).test(q)) list=list.filter(s=>ctx.ambitoOf(s)===k); }
    if(!list.length) return "Non trovo scadenze"+(tipo?" di tipo "+tipo:"")+(f.veicolo?" per "+f.veicolo.nome:"")+". Puoi aggiungerle dalla pagina Scadenze.";
    list.sort((a,b)=>a.data<b.data?-1:1);
    const days=s=>Math.round((new Date(s.data+"T12:00:00")-today())/86400000);
    const when=d=>d<0?"scaduta da "+(-d)+" giorni":d===0?"scade oggi":d===1?"scade domani":"tra "+d+" giorni";
    const name=s=>ctx.tLabel(s)+(s.veicoloId&&ctx.veicolo(s.veicoloId)?" "+ctx.veicolo(s.veicoloId).nome:"");
    const P=period(q);
    if(P && P.label!=="in totale"){ const inP=list.filter(s=>s.data>=P.da && s.data<=P.a); if(!inP.length) return "Nessuna scadenza "+P.label+"."; return "Scadenze "+P.label.replace(/^ad? /,"di ")+":\n"+inP.map(s=>"- **"+name(s)+"**: "+fd(s.data)+(s.costo?" · "+eur(s.costo):"")).join("\n")+(inP.length>1?"\nTotale previsto: **"+eur(sum(inP,s=>s.costo))+"**.":""); }
    if(tipo || f.veicolo || /quando/.test(q)){
      const s=list.find(x=>days(x)>=-30)||list[list.length-1];
      let out="**"+name(s)+"**: "+fd(s.data)+", "+when(days(s))+(s.costo?". Costo previsto "+eur(s.costo):"")+".";
      const more=list.filter(x=>x!==s && days(x)>=0).slice(0,3); if(more.length) out+="\nDopo: "+more.map(x=>name(x)+" il "+fd(x.data)).join("; ")+".";
      return out;
    }
    const next=list.filter(s=>days(s)>=-7).slice(0,5);
    const late=list.filter(s=>days(s)<-7);
    let out="Le prossime scadenze:\n"+next.map(s=>"- **"+name(s)+"** · "+fd(s.data)+" · "+when(days(s))+(s.costo?" · "+eur(s.costo):"")).join("\n");
    if(late.length) out+="\nAttenzione: "+late.length+(late.length===1?" scadenza è già passata":" scadenze sono già passate")+" da più di una settimana.";
    return out;
  }
  function consumption(q,f){
    const veh=f.veicolo?[f.veicolo]:S().veicoli.filter(v=>!v.esempio);
    if(!veh.length) return "Non hai ancora mezzi nel Garage.";
    const lines=veh.map(v=>{ const st=ctx.vehStats(v)||{}; const parts=[]; if(st.l100) parts.push("consumo **"+fmtN(st.l100,1)+" L/100 km** ("+fmtN(100/st.l100,1)+" km/L)"); if(st.eurKm) parts.push(fmtN(st.eurKm,2)+" €/km"); if(st.spent12) parts.push("speso "+eur(st.spent12)+" negli ultimi 12 mesi"); return v.nome+": "+(parts.length?parts.join(", "):"servono almeno due rifornimenti con i km per calcolare il consumo"); });
    return lines.join("\n");
  }
  function biggest(q,f,p){
    const P=p||{da:"0000",a:"9999",label:"in totale"}; const list=applyF(ctx.speseReali(),f,P);
    if(!list.length) return "Non trovo spese "+descF(f,P)+".";
    const s=list.slice().sort((a,b)=>(+b.importo||0)-(+a.importo||0))[0];
    return "La spesa più alta "+descF(f,P)+" è **"+eur(s.importo)+"** da "+(s.negozio||ctx.catLabel(s.categoria))+" il "+fd(s.data)+(s.citta?(/^[aeiou]/i.test(s.citta)?" ad ":" a ")+s.citta:"")+".";
  }
  function last(q,f){
    const list=applyF(ctx.speseReali(),f,null).sort((a,b)=>(a.data+(a.ora||""))<(b.data+(b.ora||""))?1:-1);
    if(!list.length) return "Non trovo spese"+(f.cat?" per "+ctx.catLabel(f.cat).toLowerCase():"")+".";
    const s=list[0];
    return "L’ultima "+(f.cat==="carburante"?"volta che hai fatto rifornimento":"spesa"+(f.cat?" per "+ctx.catLabel(f.cat).toLowerCase():""))+" è del **"+fd(s.data)+"**: "+eur(s.importo)+" da "+(s.negozio||ctx.catLabel(s.categoria))+(s.citta?" a "+s.citta:"")+(s.litri?" ("+fmtN(s.litri,2)+" L)":"")+".";
  }
  function average(q,f){
    const t=today(); const months=[]; for(let i=1;i<=6;i++){ const d=new Date(t.getFullYear(),t.getMonth()-i,1); months.push(d.getFullYear()+"-"+pad(d.getMonth()+1)); }
    const list=applyF(ctx.speseReali(),f,null);
    const withData=months.filter(m=>ctx.speseReali().some(s=>String(s.data).startsWith(m)));
    if(!withData.length) return "Servono almeno un paio di mesi di spese per fare una media.";
    const tot=sum(list.filter(s=>withData.some(m=>String(s.data).startsWith(m))),s=>s.importo);
    return "In media spendi **"+eur(tot/withData.length)+" al mese** "+descF(f,null)+" (media degli ultimi "+withData.length+(withData.length===1?" mese":" mesi")+" completi).";
  }
  function where(q,f,p){
    const P=p||period("questo mese"); const list=applyF(ctx.speseReali(),f,P);
    if(!list.length) return "Non trovo spese "+descF(f,P)+".";
    const byCity=/dove|citta|luogo|posto/.test(q);
    const key=s=>byCity?(s.citta||"luogo non indicato"):(f.cat?(s.negozio||"senza nome"):ctx.catLabel(s.categoria));
    const by={}; list.forEach(s=>{ const k=key(s); by[k]=(by[k]||0)+(+s.importo||0); });
    const top=Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,5);
    return (byCity?"Dove hai speso di più ":"Dove sono andati i soldi ")+descF(f,P)+":\n"+top.map(([k,v],i)=>"- "+(i===0?"**"+k+"** ":k+" ")+eur(v)).join("\n");
  }
  function budget(q){
    const t=today(); const m=t.getFullYear()+"-"+pad(t.getMonth()+1);
    const b=S().budget.filter(x=>+x.importo>0);
    if(!b.length) return "Non hai ancora impostato budget. Vai in Analisi › Budget e premi “Suggerisci budget”.";
    const rows=b.map(x=>{ const cat=x.categoria||x.id; const sp=sum(ctx.speseReali().filter(s=>String(s.data).startsWith(m) && s.categoria===cat),s=>s.importo); return {cat,sp,max:+x.importo,pct:sp/(+x.importo)*100}; }).sort((a,b)=>b.pct-a.pct);
    return "Budget di "+MESI[t.getMonth()]+":\n"+rows.map(r=>"- "+ctx.catLabel(r.cat)+": "+eur(r.sp)+" su "+eur(r.max)+" ("+Math.round(r.pct)+"%"+(r.pct>=100?", superato":r.pct>=80?", quasi al limite":"")+")").join("\n");
  }
  function count(q,f,p){ const P=p||{da:"0000",a:"9999",label:"in totale"}; const list=applyF(ctx.speseReali(),f,P); return "Hai registrato **"+list.length+"** "+(f.cat==="carburante"?"rifornimenti":"spese")+" "+descF(f,P)+(list.length?", per "+eur(sum(list,s=>s.importo)):"")+"."; }
  function vehicles(){ const v=S().veicoli.filter(x=>!x.esempio); if(!v.length) return "Non hai ancora mezzi nel Garage."; return "I tuoi mezzi:\n"+v.map(x=>"- **"+x.nome+"**"+(x.targa?" · targa "+String(x.targa).toUpperCase():"")).join("\n"); }

  const HELP="Posso risponderti anche senza internet. Prova con:\n- Quanto ho speso a novembre?\n- Quanto ho speso di carburante quest’anno?\n- Quando scade l’assicurazione del camper?\n- Quali scadenze ho questo mese?\n- Quanto consuma la Panda?\n- Quanto ho risparmiato il mese scorso?\n- Qual è la spesa più alta del 2025?\n- Come sto con il budget?";

  function answer(question){
    const q=" "+nrm(question)+" ";
    if(q.trim().length<2) return HELP;
    const f=filters(q), p=period(q);
    if(/^\s*(ciao|salve|buongiorno|buonasera|aiuto|help|cosa (sai|puoi) fare|che domande)/.test(q)) return "Ciao! "+HELP;
    if(/budget|tetto|limite di spesa/.test(q)) return budget(q);
    if(/scad|rinnov|assicuraz|revision|bollo|tagliand(?!o fatto)|polizza|rca\b/.test(q) && !/quanto ho (speso|pagato)/.test(q)) return deadlines(q,f);
    if(/consum|km\/l|l\/100|chilometr|quanto fa|costo al km|costa al km|€\/km/.test(q)) return consumption(q,f);
    if(/risparmi|saldo|bilancio|avanzat|messo da parte|differenza/.test(q)) return balance(q,p);
    if(/entrat|incass|guadagn|stipendi|ricevut[oi] |entra(to|ti)/.test(q) && !/spes/.test(q)) return income(q,p);
    if(/ultim[ao] (volta|spesa|rifornim|pieno|scontrino)|quando ho (fatto|messo)|l ultimo pieno|ultimo rifornimento/.test(q)) return last(q,f);
    if(/piu (alta|cara|costosa|grande)|massim|la spesa maggiore/.test(q)) return biggest(q,f,p);
    if(/in media|media|mediamente|al mese|ogni mese|mensil/.test(q) && !/questo mese|mese scorso|scorso mese/.test(q)) return average(q,f);
    if(/quant[ie] (volte|spese|scontrini|rifornimenti|pieni)|numero di/.test(q)) return count(q,f,p);
    if(/dove|in cosa|per cosa|categori|su cosa|quale negozio|in quali|ripartiz/.test(q)) return where(q,f,p);
    if(/mezzi|veicoli|garage|targh/.test(q) && !/spes|speso/.test(q)) return vehicles();
    if(/spes|speso|pagat|costat|costo|cost|uscit|soldi|quanto/.test(q) || f.cat || f.negozio || f.citta || p) return spending(q,f,p);
    return "Non sono sicuro di aver capito. "+HELP;
  }
  return { answer, period, filters, HELP };
}
window.KairosAssistant={ create };
})();
