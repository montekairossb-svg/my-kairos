/* My Kairos · schermata di accesso: PIN (e Face ID / Touch ID dove disponibile), tutto sul dispositivo */
(function(){
"use strict";
const K="mk-lock", AFTER=5*60*1000;
const enc=new TextEncoder();
const b64=a=>btoa(String.fromCharCode.apply(null,new Uint8Array(a)));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function cfg(){ try{ return JSON.parse(localStorage.getItem(K)||"null"); }catch(_){ return null; } }
function save(c){ try{ c?localStorage.setItem(K,JSON.stringify(c)):localStorage.removeItem(K); }catch(_){} }
async function hash(pin,salt){ const k=await crypto.subtle.importKey("raw",enc.encode(pin),"PBKDF2",false,["deriveBits"]); return b64(await crypto.subtle.deriveBits({name:"PBKDF2",salt:unb64(salt),iterations:150000,hash:"SHA-256"},k,256)); }
const bioAvail=async()=>{ try{ return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); }catch(_){ return false; } };
async function bioCreate(){
  const cred=await navigator.credentials.create({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),rp:{name:"My Kairos"},user:{id:crypto.getRandomValues(new Uint8Array(16)),name:"mykairos",displayName:"My Kairos"},pubKeyCredParams:[{type:"public-key",alg:-7},{type:"public-key",alg:-257}],authenticatorSelection:{authenticatorAttachment:"platform",userVerification:"required",residentKey:"discouraged"},timeout:60000}});
  return b64(cred.rawId);
}
async function bioCheck(id){
  const r=await navigator.credentials.get({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),allowCredentials:[{type:"public-key",id:unb64(id)}],userVerification:"required",timeout:60000}});
  return !!r;
}

const css=`#mkLock{position:fixed;inset:0;z-index:9999;background:radial-gradient(900px 520px at 85% -20%,rgba(255,210,122,.16),transparent 62%),#000;color:#FFF8E6;display:flex;align-items:center;justify-content:center;padding:max(24px,env(safe-area-inset-top)) 20px max(24px,env(safe-area-inset-bottom));font-family:Montserrat,system-ui,sans-serif}
#mkLock .lk{width:100%;max-width:360px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:14px}
#mkLock h1{font-weight:200;letter-spacing:.16em;text-transform:uppercase;font-size:28px;margin:6px 0 0}
#mkLock h1 span{font-weight:500;color:#FFD27A}
#mkLock .sub{font-family:Merriweather,Georgia,serif;font-style:italic;font-weight:300;color:#C3C4C7;font-size:13.5px;margin:0;line-height:1.5}
#mkLock .dots{display:flex;gap:14px;margin:10px 0 4px}
#mkLock .dots i{width:13px;height:13px;border-radius:50%;border:1.5px solid #FFD27A;display:block}
#mkLock .dots i.f{background:#FFD27A}
#mkLock .pad{display:grid;grid-template-columns:repeat(3,72px);gap:14px;justify-content:center}
#mkLock .pad button{height:72px;border-radius:50%;border:1px solid rgba(255,248,230,.16);background:rgba(255,255,255,.05);color:#FFF8E6;font:300 26px Montserrat,system-ui,sans-serif;cursor:pointer}
#mkLock .pad button:active{background:rgba(255,210,122,.25)}
#mkLock .pad .ghost{border:0;background:none;font-size:13px;letter-spacing:.08em}
#mkLock .err{color:#FF8A80;min-height:18px;font-size:13px;margin:0}
#mkLock .lnk{background:none;border:0;color:#FFD27A;font:500 12px Montserrat,sans-serif;letter-spacing:.16em;text-transform:uppercase;cursor:pointer;padding:8px}
#mkLock .big{background:#FFD27A;color:#000;border:0;border-radius:999px;padding:13px 22px;font:600 14px Montserrat,sans-serif;cursor:pointer;width:100%}
#mkLock.shake .dots{animation:mkshake .35s}
@keyframes mkshake{20%,60%{transform:translateX(-8px)}40%,80%{transform:translateX(8px)}}`;
const LOGO='<svg width="96" height="83" aria-hidden="true" viewBox="10 0 500 434"><defs><clipPath id="mklO"><polygon points="259.5,7 501.7,426.5 17.3,426.5"/></clipPath><clipPath id="mklM"><polygon points="259.5,104 418.6,379.5 100.4,379.5"/></clipPath><filter id="mklB" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="38"/></filter><linearGradient id="mklL" x1="0" y1="7" x2="0" y2="427" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#11834a"/><stop offset=".42" stop-color="#1a9140"/><stop offset=".72" stop-color="#0d7a52"/><stop offset="1" stop-color="#026860"/></linearGradient><radialGradient id="mklG" cx="259.5" cy="292" r="180" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#a6d14a"/><stop offset=".4" stop-color="#96cc50"/><stop offset=".6" stop-color="#4eb56c"/><stop offset=".83" stop-color="#20a57c"/><stop offset="1" stop-color="#0e9f85"/></radialGradient></defs><g clip-path="url(#mklO)"><rect x="0" y="0" width="520" height="440" fill="url(#mklL)"/><polygon points="259.5,70 433.9,372 85.1,372" fill="#26a23a" fill-opacity=".8" filter="url(#mklB)"/></g><polygon points="259.5,104 418.6,379.5 100.4,379.5" fill="url(#mklG)"/><polygon points="259.5,196.5 338.0,332.5 181.0,332.5" fill="#ffcf00"/><g fill="#fff"><path d="M179.5 146.5H234.5L207.0 193.5Z"/> <path d="M285.5 146.5H340.5L313.0 193.5Z"/> <path d="M180.5 241.5H232.5L206.5 286.5Z"/> <path d="M286.5 241.5H338.5L312.5 286.5Z"/> <path d="M99.5 286.5H153.5L126.5 333.5Z"/> <path d="M366.5 286.5H420.5L393.5 333.5Z"/> <path d="M233.5 332.5H286.5L260.0 378.5Z"/> <path d="M152.5 379.5H205.5L179.0 425.5Z"/> <path d="M313.5 379.5H366.5L340.0 425.5Z"/></g></svg>';
let el=null;
function mount(){ if(el) return el; const st=document.createElement("style"); st.textContent=css; document.head.appendChild(st); el=document.createElement("div"); el.id="mkLock"; el.setAttribute("role","dialog"); el.setAttribute("aria-modal","true"); document.body.appendChild(el); return el; }
function unmount(){ if(el){ el.remove(); el=null; } }

function pinScreen({title,sub,onPin,extra}){
  const e=mount(); let pin="";
  e.innerHTML='<div class="lk">'+LOGO+'<h1>My <span>Kairos</span></h1><p class="sub">'+sub+'</p><b style="font-weight:400;letter-spacing:.14em;text-transform:uppercase;font-size:12px">'+title+'</b><div class="dots">'+"<i></i>".repeat(6)+'</div><p class="err" id="lkErr"></p>'+
    '<div class="pad">'+[1,2,3,4,5,6,7,8,9].map(n=>'<button type="button" data-k="'+n+'">'+n+'</button>').join("")+'<button type="button" class="ghost" data-k="bio" id="lkBio" style="visibility:hidden">Face ID</button><button type="button" data-k="0">0</button><button type="button" class="ghost" data-k="del">Cancella</button></div>'+(extra||"")+'</div>';
  const dots=[...e.querySelectorAll(".dots i")]; const upd=()=>dots.forEach((d,i)=>d.classList.toggle("f",i<pin.length));
  const press=async k=>{ if(k==="del"){ pin=pin.slice(0,-1); upd(); return; } if(k==="bio") return; if(pin.length>=6) return; pin+=k; upd(); if(pin.length===6){ const p=pin; pin=""; const ok=await onPin(p); if(ok===false){ e.classList.add("shake"); setTimeout(()=>e.classList.remove("shake"),400); } upd(); } };
  e.querySelector(".pad").onclick=ev=>{ const b=ev.target.closest("[data-k]"); if(b) press(b.dataset.k); };
  e._key=ev=>{ if(/^\d$/.test(ev.key)) press(ev.key); else if(ev.key==="Backspace") press("del"); };
  document.addEventListener("keydown",e._key);
  return { err:t=>{ e.querySelector("#lkErr").textContent=t; }, el:e, done:()=>{ document.removeEventListener("keydown",e._key); } };
}

async function setup(){
  return new Promise(resolve=>{
    const e=mount();
    e.innerHTML='<div class="lk">'+LOGO+'<h1>My <span>Kairos</span></h1><p class="sub">Benvenuto. I tuoi dati restano su questo dispositivo e l’app funziona anche senza internet. Proteggila con un codice di 6 cifre.</p><button class="big" type="button" id="lkGo">Crea il codice</button><button class="lnk" type="button" id="lkSkip">Non ora</button></div>';
    e.querySelector("#lkSkip").onclick=()=>{ save({off:true}); unmount(); resolve(); };
    e.querySelector("#lkGo").onclick=()=>{
      let first=null;
      const scr=pinScreen({title:"Scegli il codice",sub:"6 cifre, servirà per aprire l’app.",onPin:async p=>{
        if(!first){ first=p; scr.el.querySelector("b").textContent="Ripeti il codice"; scr.err(""); return true; }
        if(p!==first){ first=null; scr.el.querySelector("b").textContent="Scegli il codice"; scr.err("I codici non coincidono, riprova"); return false; }
        const salt=b64(crypto.getRandomValues(new Uint8Array(16))); const c={salt,h:await hash(p,salt)}; save(c); scr.done();
        if(await bioAvail()){
          e.innerHTML='<div class="lk">'+LOGO+'<h1>My <span>Kairos</span></h1><p class="sub">Vuoi aprire l’app con Face ID o Touch ID? Il codice resta valido.</p><button class="big" type="button" id="lkB">Usa Face ID</button><button class="lnk" type="button" id="lkN">No, solo codice</button></div>';
          e.querySelector("#lkN").onclick=()=>{ unmount(); resolve(); };
          e.querySelector("#lkB").onclick=async()=>{ try{ c.bio=await bioCreate(); save(c); }catch(_){} unmount(); resolve(); };
        } else { unmount(); resolve(); }
        return true; }});
    };
  });
}
async function unlock(){
  const c=cfg(); if(!c||c.off||!c.h) return;
  return new Promise(resolve=>{
    let tries=0;
    const scr=pinScreen({title:"Inserisci il codice",sub:"Bentornato.",onPin:async p=>{ if(await hash(p,c.salt)===c.h){ scr.done(); unmount(); resolve(); return true; } tries++; scr.err(tries>=5?"Codice errato. Se l’hai dimenticato puoi ripristinare un backup su un altro dispositivo.":"Codice errato"); return false; },
      extra:''});
    if(c.bio){ const b=scr.el.querySelector("#lkBio"); b.style.visibility="visible"; const go=async()=>{ try{ if(await bioCheck(c.bio)){ scr.done(); unmount(); resolve(); } }catch(_){ } }; b.onclick=go; setTimeout(go,300); }
  });
}
let hiddenAt=0, locking=false;
document.addEventListener("visibilitychange",async()=>{ if(document.visibilityState==="hidden") hiddenAt=Date.now(); else if(hiddenAt && Date.now()-hiddenAt>AFTER && !locking){ locking=true; await unlock(); locking=false; } });
async function start(){ const c=cfg(); if(!c) return setup(); return unlock(); }
async function change(){ const c=cfg()||{}; save(null); await setup(); if(!cfg()) save(c); }
function disable(){ save({off:true}); }
window.KairosLock={ start, change, disable, info:()=>{ const c=cfg(); return {attivo:!!(c&&c.h&&!c.off), faceId:!!(c&&c.bio)}; } };
})();
