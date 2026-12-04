/* My Kairos · archivio locale sul dispositivo (IndexedDB) con la stessa interfaccia usata dall'app */
(function(){
"use strict";
const DBNAME="mykairos", VER=1;
let dbp=null;
function open(){
  if(dbp) return dbp;
  dbp=new Promise((ok,ko)=>{ const r=indexedDB.open(DBNAME,VER);
    r.onupgradeneeded=()=>{ const d=r.result;
      if(!d.objectStoreNames.contains("docs")){ const s=d.createObjectStore("docs",{keyPath:"k"}); s.createIndex("col","col"); s.createIndex("upd","upd"); }
      if(!d.objectStoreNames.contains("blobs")){ const s=d.createObjectStore("blobs",{keyPath:"id"}); s.createIndex("upd","upd"); }
      if(!d.objectStoreNames.contains("meta")) d.createObjectStore("meta",{keyPath:"k"}); };
    r.onsuccess=()=>ok(r.result); r.onerror=()=>ko(r.error); });
  return dbp;
}
const req=r=>new Promise((ok,ko)=>{ r.onsuccess=()=>ok(r.result); r.onerror=()=>ko(r.error); });
async function tx(stores,mode,fn){ const d=await open(); return new Promise((ok,ko)=>{ const t=d.transaction(stores,mode); let out; Promise.resolve(fn(t)).then(v=>out=v,ko); t.oncomplete=()=>ok(out); t.onerror=()=>ko(t.error); t.onabort=()=>ko(t.error||new Error("abort")); }); }
const uid=()=>{ const a=new Uint8Array(10); crypto.getRandomValues(a); return Array.from(a,b=>"abcdefghijklmnopqrstuvwxyz0123456789"[b%36]).join(""); };
const now=()=>Date.now();
const clone=o=>JSON.parse(JSON.stringify(o==null?{}:o));

/* ---------- documenti ---------- */
const listeners={};   // col -> Set(cb)
const changeHooks=new Set(); // per la sincronizzazione
async function snapshot(col){
  const rows=await tx(["docs"],"readonly",t=>req(t.objectStore("docs").index("col").getAll(col)));
  const docs=rows.filter(r=>!r.del).map(r=>({id:r.id, data:()=>clone(r.data)}));
  return {docs, size:docs.length, metadata:{fromCache:false}};
}
async function emit(col){ const set=listeners[col]; if(set&&set.size){ const s=await snapshot(col); set.forEach(cb=>{ try{ cb(s); }catch(e){ console.error(e); } }); } changeHooks.forEach(h=>{ try{ h(col); }catch(_){} }); }
async function putDoc(col,id,data,opt){
  opt=opt||{}; const k=col+"/"+id;
  await tx(["docs"],"readwrite",async t=>{ const st=t.objectStore("docs"); let cur=null;
    if(opt.merge){ cur=await req(st.get(k)); }
    const base=(cur&&!cur.del)?cur.data:{};
    st.put({k,col,id,data:opt.merge?Object.assign(base,clone(data)):clone(data),upd:opt.upd||now(),del:!!opt.del,dirty:opt.remote?0:1}); });
  if(!opt.silent) emit(col);
}
function collection(col){
  return {
    add: async data=>{ const id=uid(); await putDoc(col,id,data); return {id}; },
    doc: id=>({
      id,
      set: data=>putDoc(col,id,data),
      update: data=>putDoc(col,id,data,{merge:true}),
      delete: ()=>putDoc(col,id,{}, {del:true}),
      get: async()=>{ const r=await tx(["docs"],"readonly",t=>req(t.objectStore("docs").get(col+"/"+id))); return {exists:!!(r&&!r.del), id, data:()=>r&&!r.del?clone(r.data):undefined}; }
    }),
    onSnapshot(cb,err){ (listeners[col]=listeners[col]||new Set()).add(cb); snapshot(col).then(cb,err||(()=>{})); return ()=>listeners[col].delete(cb); },
    get: ()=>snapshot(col)
  };
}
const db={ collection };

/* ---------- foto (blob) ---------- */
const urls=new Map();
async function blobGet(id){ const r=await tx(["blobs"],"readonly",t=>req(t.objectStore("blobs").get(id))); return r&&!r.del?r.blob:null; }
const assets={
  upload: async(blob)=>{ const id="f"+uid(); await tx(["blobs"],"readwrite",t=>t.objectStore("blobs").put({id,blob,type:blob.type||"image/jpeg",upd:now(),dirty:1})); const url=URL.createObjectURL(blob); urls.set(id,url); changeHooks.forEach(h=>{ try{ h("_blobs"); }catch(_){} }); return {id,url}; },
  delete: async(id)=>{ await tx(["blobs"],"readwrite",t=>t.objectStore("blobs").put({id,blob:null,upd:now(),del:true,dirty:1})); const u=urls.get(id); if(u){ URL.revokeObjectURL(u); urls.delete(id); } },
  get: blobGet
};
/* miniature leggere per le liste: generate una volta, salvate sul dispositivo (non sincronizzate) */
const thumbs=new Map(), tq=[]; let tBusy=false;
async function mkThumb(blob){ const bmp=await createImageBitmap(blob); const k=Math.min(1,360/Math.max(bmp.width,bmp.height)); const c=document.createElement("canvas"); c.width=Math.max(1,Math.round(bmp.width*k)); c.height=Math.max(1,Math.round(bmp.height*k)); c.getContext("2d").drawImage(bmp,0,0,c.width,c.height); try{ bmp.close(); }catch(_){} return await new Promise(r=>c.toBlob(r,"image/jpeg",0.72)); }
function thumbUrl(id){ const u=thumbs.get(id); if(!u&&id) needThumb(id); return u||""; }
function needThumb(id){ if(thumbs.has(id)||tq.includes(id)) return; tq.push(id); pump(); }
async function pump(){ if(tBusy) return; tBusy=true;
  while(tq.length){ const id=tq.shift();
    try{ const r=await tx(["meta"],"readonly",t=>req(t.objectStore("meta").get("th:"+id))); let blob=r&&r.v;
      if(!blob){ const b=await tx(["blobs"],"readonly",t=>req(t.objectStore("blobs").get(id))); if(b&&b.blob&&!b.del){ blob=await mkThumb(b.blob); if(blob) await tx(["meta"],"readwrite",t=>t.objectStore("meta").put({k:"th:"+id,v:blob})); } }
      if(blob){ const u=URL.createObjectURL(blob); thumbs.set(id,u); document.querySelectorAll('img[data-fid="'+id+'"]').forEach(i=>{ i.src=u; i.classList.add("ok"); }); }
    }catch(_){}
    await new Promise(r=>setTimeout(r,0)); }
  tBusy=false; }
async function preloadUrls(force){ if(!force && navigator.serviceWorker && navigator.serviceWorker.controller) return; try{ const rows=await tx(["blobs"],"readonly",t=>req(t.objectStore("blobs").getAll())); rows.forEach(r=>{ if(r.blob&&!r.del&&!urls.has(r.id)) urls.set(r.id,URL.createObjectURL(r.blob)); }); }catch(_){} }
function assetUrl(id){ return urls.get(id) || ("./_blob/"+encodeURIComponent(id)); }

/* ---------- backup su file ---------- */
const blobToB64=b=>new Promise((ok,ko)=>{ const r=new FileReader(); r.onload=()=>ok(String(r.result).split(",")[1]); r.onerror=()=>ko(r.error); r.readAsDataURL(b); });
const b64ToBlob=(s,type)=>{ const bin=atob(s); const a=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) a[i]=bin.charCodeAt(i); return new Blob([a],{type:type||"image/jpeg"}); };
async function exportAll(withPhotos){
  const docs=await tx(["docs"],"readonly",t=>req(t.objectStore("docs").getAll()));
  const out={app:"My Kairos", formato:1, creato:new Date().toISOString(), collezioni:{}, foto:{}};
  docs.filter(r=>!r.del).forEach(r=>{ (out.collezioni[r.col]=out.collezioni[r.col]||{})[r.id]=r.data; });
  if(withPhotos!==false){ const bl=await tx(["blobs"],"readonly",t=>req(t.objectStore("blobs").getAll())); for(const r of bl){ if(r.blob&&!r.del) out.foto[r.id]={type:r.type||r.blob.type, b64:await blobToB64(r.blob)}; } }
  return out;
}
async function importAll(obj, mode){
  if(!obj || !obj.collezioni) throw new Error("File non valido");
  const replace=mode==="sostituisci";
  if(replace){ await tx(["docs","blobs"],"readwrite",t=>{ t.objectStore("docs").clear(); t.objectStore("blobs").clear(); }); urls.forEach(u=>URL.revokeObjectURL(u)); urls.clear(); }
  let n=0, f=0;
  for(const col of Object.keys(obj.collezioni)){ for(const id of Object.keys(obj.collezioni[col])){ await putDoc(col,id,obj.collezioni[col][id],{silent:true}); n++; } }
  for(const id of Object.keys(obj.foto||{})){ const p=obj.foto[id]; const blob=b64ToBlob(p.b64,p.type); await tx(["blobs"],"readwrite",t=>t.objectStore("blobs").put({id,blob,type:p.type,upd:now(),dirty:1})); urls.set(id,URL.createObjectURL(blob)); f++; }
  Object.keys(listeners).forEach(emit);
  return {documenti:n, foto:f};
}

/* ---------- file da salvare (Excel, PDF, backup) ---------- */
async function saveFile({filename,data,mime}){
  const blob = data instanceof Blob ? data : new Blob([data], {type: mime || (/\.json$/.test(filename)?"application/json":/\.pdf$/.test(filename)?"application/pdf":/\.xlsx$/.test(filename)?"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":"application/octet-stream")});
  const file=new File([blob],filename,{type:blob.type});
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
  if(ios && navigator.canShare && navigator.canShare({files:[file]})){
    try{ await navigator.share({files:[file], title:filename}); return; }catch(e){ if(e&&e.name==="AbortError"){ const er=new Error("declined"); er.code="declined"; throw er; } }
  }
  const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=filename; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },4000);
}

/* ---------- notifiche ---------- */
const notification={
  show: async({body,title})=>{
    if(!("Notification" in window) || Notification.permission!=="granted") return;
    try{ const reg=await navigator.serviceWorker?.getRegistration(); if(reg){ await reg.showNotification(title||"My Kairos",{body, icon:"icons/icon-192.png", badge:"icons/icon-192.png", tag:"mykairos"}); return; } }catch(_){}
    try{ new Notification(title||"My Kairos",{body, icon:"icons/icon-192.png"}); }catch(_){}
  },
  permission: ()=>("Notification" in window)?Notification.permission:"unsupported",
  request: async()=>{ if(!("Notification" in window)) return "unsupported"; try{ return await Notification.requestPermission(); }catch(_){ return "denied"; } }
};
async function setBadge(n){ try{ if(navigator.setAppBadge){ if(n) await navigator.setAppBadge(n); else await navigator.clearAppBadge(); } }catch(_){} }

/* ---------- dettatura (riconoscimento vocale del dispositivo) ---------- */
function makeDictation(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition; if(!SR) return null;
  let rec=null, quiet=null; const h={partial:()=>{},final:()=>{},state:()=>{}};
  const arm=()=>{ clearTimeout(quiet); quiet=setTimeout(()=>{ try{ rec&&rec.stop(); }catch(_){} },2200); };
  return {
    onPartial:f=>h.partial=f, onFinal:f=>h.final=f, onState:f=>h.state=f,
    start: ()=>new Promise((ok,ko)=>{ try{ rec=new SR(); }catch(e){ ko(e); return; } rec.lang="it-IT"; rec.interimResults=true; rec.continuous=true; rec.maxAlternatives=1;
      rec.onstart=()=>{ h.state({state:"listening"}); arm(); ok(); };
      rec.onresult=e=>{ let fin="", part=""; for(let i=e.resultIndex;i<e.results.length;i++){ const t=e.results[i][0].transcript; if(e.results[i].isFinal) fin+=t; else part+=t; } if(part) h.partial({text:part}); if(fin) h.final({text:fin}); arm(); };
      rec.onerror=e=>{ clearTimeout(quiet); h.state({state:"idle"}); if(e&&/not-allowed|service-not-allowed|audio-capture|network/.test(e.error)) ko({code:"not_granted",error:e.error}); };
      rec.onend=()=>{ clearTimeout(quiet); h.state({state:"idle"}); };
      try{ rec.start(); }catch(e){ ko(e); } }),
    stop: async()=>{ clearTimeout(quiet); try{ rec&&rec.stop(); }catch(_){} }
  };
}

/* ---------- interfaccia compatibile con l'app ---------- */
const caps={
  db, assets, downloads:{save:saveFile},
  desktop:{ notification, app:{dock:{setBadge:async s=>setBadge(+s||0), setIcon:async()=>{}}} },
  dictation: makeDictation(),
  sample: null
};
window.KairosLocal={ db, assets, assetUrl, thumbUrl, preloadUrls, exportAll, importAll, saveFile, notification, setBadge, caps,
  onChange:h=>{ changeHooks.add(h); return ()=>changeHooks.delete(h); },
  _tx:tx, _req:req, _putDoc:putDoc, _emit:emit, _open:open,
  persist: async()=>{ try{ return navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; }catch(_){ return false; } },
  usage: async()=>{ try{ return navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; }catch(_){ return null; } }
};
})();
