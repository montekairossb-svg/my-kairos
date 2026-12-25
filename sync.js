/* My Kairos · sincronizzazione cifrata fra dispositivi (Supabase, cifratura end-to-end sul dispositivo) */
(function(){
"use strict";
const L=()=>window.KairosLocal;
const CFG_KEY="mk-sync";
const enc=new TextEncoder(), dec=new TextDecoder();
const b64=(buf)=>{ const a=new Uint8Array(buf); let s=""; for(let i=0;i<a.length;i+=0x8000) s+=String.fromCharCode.apply(null,a.subarray(i,i+0x8000)); return btoa(s); };
const unb64=(s)=>{ const bin=atob(s); const a=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) a[i]=bin.charCodeAt(i); return a; };

let cfg=null, key=null, timer=null, busy=false, lastErr="", listeners=new Set(), status="spenta";
function load(){ try{ cfg=JSON.parse(localStorage.getItem(CFG_KEY)||"null"); }catch(_){ cfg=null; } return cfg; }
function save(){ try{ if(cfg) localStorage.setItem(CFG_KEY,JSON.stringify(cfg)); else localStorage.removeItem(CFG_KEY); }catch(_){} }
function setStatus(s,err){ status=s; lastErr=err||""; listeners.forEach(f=>{ try{ f(info()); }catch(_){} }); }
function info(){ return { attiva:!!(cfg&&cfg.session), email:cfg&&cfg.email||"", stato:status, errore:lastErr, ultima:cfg&&cfg.lastSync||null, chiave:!!key }; }

/* ---------- cifratura ---------- */
async function deriveKey(pass, saltB64){
  const base=await crypto.subtle.importKey("raw",enc.encode(pass),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt:unb64(saltB64),iterations:250000,hash:"SHA-256"},base,{name:"AES-GCM",length:256},true,["encrypt","decrypt"]);
}
async function seal(bytes){ const iv=crypto.getRandomValues(new Uint8Array(12)); const ct=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,bytes); const out=new Uint8Array(12+ct.byteLength); out.set(iv); out.set(new Uint8Array(ct),12); return b64(out); }
async function open(s){ const a=unb64(s); return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:a.slice(0,12)},key,a.slice(12))); }
async function storeKey(k){ // la chiave resta sul dispositivo (IndexedDB), mai sul server
  const raw=await crypto.subtle.exportKey("raw",k);
  await L()._tx(["meta"],"readwrite",t=>t.objectStore("meta").put({k:"syncKey",v:b64(raw)}));
}
async function loadKey(){ const r=await L()._tx(["meta"],"readonly",t=>L()._req(t.objectStore("meta").get("syncKey"))); if(r&&r.v) key=await crypto.subtle.importKey("raw",unb64(r.v),{name:"AES-GCM"},false,["encrypt","decrypt"]); return key; }

/* ---------- Supabase (REST) ---------- */
async function api(path,opt){
  opt=opt||{}; const h=Object.assign({"apikey":cfg.anon,"Content-Type":"application/json"},opt.headers||{});
  if(cfg.session && !opt.noAuth) h.Authorization="Bearer "+cfg.session.access_token;
  const r=await fetch(cfg.url.replace(/\/$/,"")+path,{method:opt.method||"GET",headers:h,body:opt.body?JSON.stringify(opt.body):undefined});
  if(r.status===401 && cfg.session && !opt.retried && !opt.noAuth){ await refresh(); return api(path,Object.assign({},opt,{retried:true})); }
  const txt=await r.text(); let j=null; try{ j=txt?JSON.parse(txt):null; }catch(_){ j=txt; }
  if(!r.ok){ const e=new Error((j&&(j.msg||j.message||j.error_description||j.error))||("Errore "+r.status)); e.status=r.status; throw e; }
  return j;
}
async function refresh(){
  const j=await api("/auth/v1/token?grant_type=refresh_token",{method:"POST",body:{refresh_token:cfg.session.refresh_token},noAuth:true});
  cfg.session={access_token:j.access_token,refresh_token:j.refresh_token,user:j.user&&j.user.id||cfg.session.user}; save();
}
async function login(url,anon,email,password,pass,create){
  try{ return await login_(url,anon,email,password,pass,create); }
  catch(e){ if(!key){ cfg=null; save(); } throw new Error(itErr(e)); }
}
function cleanUrl(u){ u=String(u||"").trim().replace(/\s+/g,""); if(u && !/^https?:\/\//i.test(u)) u="https://"+u; const m=u.match(/^(https?:\/\/[^\/?#]+)/i); return m?m[1]:u; }
function itErr(e){ const m=String(e&&e.message||e||""); const st=e&&e.status;
  if(/failed to fetch|load failed|networkerror|network request/i.test(m)) return "Non raggiungo Supabase: controlla l’indirizzo (Project URL, tipo https://xxxx.supabase.co) e la connessione.";
  if(/invalid api key|no api key|apikey/i.test(m) || st===401&&/jwt|key/i.test(m)) return "Chiave non valida: copia la chiave «anon public» (o «publishable») da Project Settings › API.";
  if(/invalid login credentials/i.test(m)) return "Email o password sbagliate. Se è la prima volta spunta «crea l’account».";
  if(/email not confirmed/i.test(m)) return "Email da confermare: in Supabase › Authentication › Email spegni «Confirm email», oppure apri la mail di conferma, poi riprova.";
  if(/signups? not allowed|signup.*disabled/i.test(m)) return "In Supabase sono disattivate le iscrizioni: Authentication › Sign In / Providers › attiva «Allow new users to sign up».";
  if(/password should be|weak password/i.test(m)) return "Password troppo corta: usane almeno 6 caratteri.";
  if(/rate limit|too many/i.test(m)) return "Troppi tentativi: aspetta un minuto e riprova.";
  if(/kairos_items|relation|does not exist|schema cache/i.test(m)) return "Mancano le tabelle: in Supabase › SQL Editor incolla i comandi (tasto qui sotto) e premi Run.";
  return m||"Collegamento non riuscito";
}
async function login_(url,anon,email,password,pass,create){
  cfg={url:cleanUrl(url),anon:String(anon||"").trim().replace(/\s+/g,""),email:String(email||"").trim(),lastPull:null};
  let j=null;
  if(create){ try{ j=await api("/auth/v1/signup",{method:"POST",body:{email:cfg.email,password},noAuth:true}); }catch(e){ if(!/already|registered|exists/i.test(e.message)) throw e; j=null; } if(j && !j.access_token) j=null; }
  if(!j) j=await api("/auth/v1/token?grant_type=password",{method:"POST",body:{email:cfg.email,password},noAuth:true});
  cfg.session={access_token:j.access_token,refresh_token:j.refresh_token,user:j.user&&j.user.id};
  // sale per la chiave: uno per account, salvato in chiaro sul server (non è un segreto)
  let salt=null; const r=await api("/rest/v1/kairos_items?select=payload&k=eq._salt");
  if(r&&r.length) salt=r[0].payload; else { salt=b64(crypto.getRandomValues(new Uint8Array(16))); await api("/rest/v1/kairos_items",{method:"POST",headers:{Prefer:"resolution=merge-duplicates"},body:[{k:"_salt",upd:Date.now(),del:false,payload:salt}]}); }
  key=await deriveKey(pass,salt);
  // verifica della frase segreta: un oggetto di controllo cifrato
  const chk=await api("/rest/v1/kairos_items?select=payload&k=eq._check");
  if(chk&&chk.length){ try{ const t=dec.decode(await open(chk[0].payload)); if(t!=="mykairos-ok") throw 0; }catch(_){ key=null; cfg=null; save(); throw new Error("Frase segreta sbagliata: deve essere la stessa usata sull’altro dispositivo."); } }
  else await api("/rest/v1/kairos_items",{method:"POST",headers:{Prefer:"resolution=merge-duplicates"},body:[{k:"_check",upd:Date.now(),del:false,payload:await seal(enc.encode("mykairos-ok"))}]});
  await storeKey(key); save();
  await markAllDirty();
  start(); return syncNow();
}
async function logout(){ stop(); cfg=null; key=null; save(); try{ await L()._tx(["meta"],"readwrite",t=>t.objectStore("meta").delete("syncKey")); }catch(_){} setStatus("spenta"); }
async function markAllDirty(){ await L()._tx(["docs","blobs"],"readwrite",async t=>{ for(const st of ["docs","blobs"]){ const s=t.objectStore(st); const all=await L()._req(s.getAll()); all.forEach(r=>{ r.dirty=1; s.put(r); }); } }); }

/* ---------- invio e ricezione ---------- */
async function push(){
  const {docs,blobs}=await L()._tx(["docs","blobs"],"readonly",async t=>({docs:(await L()._req(t.objectStore("docs").getAll())).filter(r=>r.dirty), blobs:(await L()._req(t.objectStore("blobs").getAll())).filter(r=>r.dirty)}));
  const rows=[];
  for(const r of docs) rows.push({k:"d/"+r.k, upd:r.upd, del:!!r.del, payload:r.del?"":await seal(enc.encode(JSON.stringify({col:r.col,id:r.id,data:r.data})))});
  for(const r of blobs) rows.push({k:"b/"+r.id, upd:r.upd, del:!!r.del, payload:r.del||!r.blob?"":await seal(new Uint8Array(await r.blob.arrayBuffer())), meta:r.type||""});
  for(let i=0;i<rows.length;){ // a blocchi: le foto pesano
    const chunk=[]; let size=0; while(i<rows.length && (chunk.length<50) && (size<3e6||!chunk.length)){ size+=rows[i].payload.length; chunk.push(rows[i]); i++; }
    await api("/rest/v1/kairos_items?on_conflict=user_id,k",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:chunk.map(x=>({k:x.k,upd:x.upd,del:x.del,payload:x.payload,meta:x.meta||null}))});
  }
  // pulisce i flag solo se non sono cambiati nel frattempo
  await L()._tx(["docs","blobs"],"readwrite",async t=>{
    for(const r of docs){ const s=t.objectStore("docs"); const cur=await L()._req(s.get(r.k)); if(cur && cur.upd===r.upd){ cur.dirty=0; s.put(cur); } }
    for(const r of blobs){ const s=t.objectStore("blobs"); const cur=await L()._req(s.get(r.id)); if(cur && cur.upd===r.upd){ cur.dirty=0; s.put(cur); } }
  });
  return rows.length;
}
async function pull(){
  let n=0; const cols=new Set();
  for(let page=0; page<200; page++){
    const since=cfg.lastPull||"1970-01-01T00:00:00Z";
    const rows=await api("/rest/v1/kairos_items?select=k,upd,del,payload,meta,srv&srv=gt."+encodeURIComponent(since)+"&order=srv.asc&limit=40");
    if(!rows||!rows.length) break;
    for(const r of rows){
      if(r.k.startsWith("d/")){ const k=r.k.slice(2); const cur=await L()._tx(["docs"],"readonly",t=>L()._req(t.objectStore("docs").get(k)));
        if(!cur || (+r.upd)>(cur.upd||0)){ const i=k.indexOf("/"); const col=k.slice(0,i), id=k.slice(i+1);
          if(r.del) await L()._putDoc(col,id,{},{del:true,upd:+r.upd,remote:true,silent:true});
          else { const o=JSON.parse(dec.decode(await open(r.payload))); await L()._putDoc(o.col,o.id,o.data,{upd:+r.upd,remote:true,silent:true}); }
          cols.add(col); n++; } }
      else if(r.k.startsWith("b/")){ const id=r.k.slice(2); const cur=await L()._tx(["blobs"],"readonly",t=>L()._req(t.objectStore("blobs").get(id)));
        if(!cur || (+r.upd)>(cur.upd||0)){ const blob=r.del||!r.payload?null:new Blob([await open(r.payload)],{type:r.meta||"image/jpeg"});
          await L()._tx(["blobs"],"readwrite",t=>t.objectStore("blobs").put({id,blob,type:r.meta||"image/jpeg",upd:+r.upd,del:!!r.del||!blob,dirty:0})); n++; cols.add("_blobs"); } }
      cfg.lastPull=r.srv;
    }
    save();
    if(rows.length<40) break;
  }
  if(cols.has("_blobs")) await L().preloadUrls();
  cols.forEach(c=>{ if(c!=="_blobs") L()._emit(c); });
  if(cols.has("_blobs") && !cols.size) L()._emit("spese");
  return n;
}
/* Supabase gratuito va in pausa dopo circa 7 giorni senza richieste al database: una lettura leggera ogni 4 ore di uso,
   con la sola chiave pubblica, così vale anche se la sessione è scaduta o manca la frase segreta */
const PING_MS=4*3600e3; let pinging=false;
async function keepAlive(){
  const c=cfg; if(!c||!c.url||!c.anon||pinging||!navigator.onLine) return false;
  const age=Date.now()-(c.lastPing||0); if(age>=0&&age<PING_MS) return false;
  pinging=true;
  try{
    const r=await fetch(c.url.replace(/\/$/,"")+"/rest/v1/kairos_inbox?select=id&limit=1",{headers:{apikey:c.anon},cache:"no-store"});
    // 42501 = lettura negata dal database stesso: la richiesta ci è comunque arrivata
    const j=r.ok?null:await r.json().catch(()=>null);
    if(!r.ok && !(j&&j.code==="42501")) return false;
    if(cfg===c){ c.lastPing=Date.now(); save(); }
    return true;
  }catch(_){ return false; }
  finally{ pinging=false; }
}
function syncErr(e){ const m=String(e&&e.message||e||"");
  if(e&&e.status===540 || /failed to fetch|load failed|networkerror|network request/i.test(m)) return "Supabase non risponde. Se internet funziona, il progetto può essere in pausa: apri supabase.com/dashboard, scegli il progetto e premi «Resume project».";
  return m;
}
async function syncNow(){
  if(!cfg||!cfg.session) return;
  keepAlive();
  if(!key) await loadKey(); if(!key){ setStatus("bloccata","Inserisci di nuovo la frase segreta"); return; }
  if(busy) return; if(!navigator.onLine){ setStatus("offline"); return; }
  busy=true; setStatus("in corso");
  try{ const a=await pull(); const b=await push(); cfg.lastSync=new Date().toISOString(); save(); setStatus("ok"); return {ricevuti:a, inviati:b}; }
  catch(e){ const m=syncErr(e); setStatus("errore",m); throw new Error(m); }
  finally{ busy=false; }
}
let deb=null;
function start(){ stop(); timer=setInterval(()=>syncNow().catch(()=>{}),60000);
  window.addEventListener("online",onOnline); document.addEventListener("visibilitychange",onVis);
  unhook=L().onChange(()=>{ clearTimeout(deb); deb=setTimeout(()=>syncNow().catch(()=>{}),2500); }); }
let unhook=null; const onOnline=()=>syncNow().catch(()=>{}); const onVis=()=>{ if(document.visibilityState==="visible") syncNow().catch(()=>{}); };
function stop(){ clearInterval(timer); timer=null; window.removeEventListener("online",onOnline); document.removeEventListener("visibilitychange",onVis); if(unhook){ unhook(); unhook=null; } }

async function init(){ load(); if(cfg&&cfg.session){ await loadKey(); start(); setStatus(key?"ok":"bloccata"); syncNow().catch(()=>{}); } }

const SQL=`-- My Kairos: tabella per la sincronizzazione cifrata (incolla in Supabase › SQL Editor › Run)
create table if not exists public.kairos_items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  k text not null,
  upd bigint not null,
  del boolean not null default false,
  payload text not null default '',
  meta text,
  srv timestamptz not null default clock_timestamp(),
  primary key (user_id, k)
);
create index if not exists kairos_items_srv on public.kairos_items (user_id, srv);
alter table public.kairos_items enable row level security;
drop policy if exists "solo i miei dati" on public.kairos_items;
create policy "solo i miei dati" on public.kairos_items for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create or replace function public.kairos_touch() returns trigger language plpgsql as $$
begin new.srv := clock_timestamp(); return new; end $$;
drop trigger if exists kairos_touch on public.kairos_items;
create trigger kairos_touch before insert or update on public.kairos_items
  for each row execute function public.kairos_touch();
-- Pagamenti Apple Pay in arrivo dal Comando Rapido (restano qui solo finché l'app non li prende)
create table if not exists public.kairos_inbox (
  id bigint generated always as identity primary key,
  testo text not null check (length(testo) < 1000),
  creato timestamptz not null default now()
);
alter table public.kairos_inbox enable row level security;
drop policy if exists "comando rapido scrive" on public.kairos_inbox;
create policy "comando rapido scrive" on public.kairos_inbox for insert to anon, authenticated with check (true);
drop policy if exists "app legge" on public.kairos_inbox;
create policy "app legge" on public.kairos_inbox for select to authenticated using (true);
drop policy if exists "app cancella" on public.kairos_inbox;
create policy "app cancella" on public.kairos_inbox for delete to authenticated using (true);
grant insert on public.kairos_inbox to anon;
grant select, delete on public.kairos_inbox to authenticated;`;
async function inboxGet(){ if(!cfg||!cfg.session||!navigator.onLine) return null; return await api("/rest/v1/kairos_inbox?select=id,testo&order=id.asc&limit=200"); }
async function inboxDel(ids){ if(!ids||!ids.length) return; await api("/rest/v1/kairos_inbox?id=in.("+ids.map(Number).join(",")+")",{method:"DELETE"}); }

window.KairosSync={ init, login, logout, syncNow, info, onStatus:f=>{ listeners.add(f); return ()=>listeners.delete(f); }, config:()=>cfg?{url:cfg.url,anon:cfg.anon,email:cfg.email}:null, SQL, inboxGet, inboxDel };
})();
