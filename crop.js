/* My Kairos · ritaglio scontrino: trova i bordi da solo, li puoi spostare, raddrizza la prospettiva */
(function(){
"use strict";
async function toBitmap(blob){ try{ return await createImageBitmap(blob,{imageOrientation:"from-image"}); }catch(_){ return await createImageBitmap(blob); } }
function downscale(bmp,max){ const s=Math.min(1,max/Math.max(bmp.width,bmp.height)); const c=document.createElement("canvas"); c.width=Math.round(bmp.width*s); c.height=Math.round(bmp.height*s); const g=c.getContext("2d",{willReadFrequently:true}); g.imageSmoothingQuality="high"; g.drawImage(bmp,0,0,c.width,c.height); return c; }

/* ---------- rilevamento automatico dei 4 angoli ---------- */
function fitLine(pts){ // x = a*y + b (o y = a*x + b), minimi quadrati con scarto dei punti lontani
  let P=pts.slice();
  for(let it=0;it<3;it++){
    const n=P.length; if(n<4) return null;
    let sy=0,sx=0,syy=0,sxy=0; P.forEach(([u,v])=>{ sy+=u; sx+=v; syy+=u*u; sxy+=u*v; });
    const d=n*syy-sy*sy; if(!d) return null; const a=(n*sxy-sy*sx)/d, b=(sx-a*sy)/n;
    const res=P.map(([u,v])=>Math.abs(v-(a*u+b))); const sorted=res.slice().sort((x,y)=>x-y); const lim=Math.max(2,sorted[Math.floor(n*0.7)]*1.5);
    const Q=P.filter((p,i)=>res[i]<=lim); if(Q.length===P.length||it===2) return {a,b}; P=Q;
  }
}
function detect(canvas){
  const W=220, H=Math.max(1,Math.round(canvas.height*W/canvas.width));
  const c=document.createElement("canvas"); c.width=W; c.height=H; const g=c.getContext("2d",{willReadFrequently:true}); g.drawImage(canvas,0,0,W,H);
  const d=g.getImageData(0,0,W,H).data; const L=new Float32Array(W*H);
  for(let i=0;i<W*H;i++) L[i]=0.299*d[i*4]+0.587*d[i*4+1]+0.114*d[i*4+2];
  const s=Array.from(L).sort((a,b)=>a-b); const thr=Math.max(110,(s[Math.floor(s.length*0.5)]+s[Math.floor(s.length*0.95)])/2*0.92);
  const thrLo=thr*0.78;
  // componente chiara più grande (la carta)
  const lab=new Int32Array(W*H); let best=0,bestN=0,id=0; const st=[];
  for(let i=0;i<W*H;i++){ if(lab[i]||L[i]<thr) continue; id++; let n=0; st.push(i); lab[i]=id;
    while(st.length){ const k=st.pop(); n++; const x=k%W, y=(k/W)|0; const nb=[x>0?k-1:-1,x<W-1?k+1:-1,y>0?k-W:-1,y<H-1?k+W:-1]; for(const q of nb){ if(q>=0 && !lab[q] && L[q]>=thrLo){ lab[q]=id; st.push(q); } } }
    if(n>bestN){ bestN=n; best=id; } }
  if(bestN<W*H*0.08) return null;
  const isP=(x,y)=>lab[y*W+x]===best;
  const left=[],right=[],top=[],bot=[];
  for(let y=0;y<H;y++){ let l=-1,r=-1; for(let x=0;x<W;x++) if(isP(x,y)){ l=x; break; } for(let x=W-1;x>=0;x--) if(isP(x,y)){ r=x; break; } if(l>=0 && r-l>W*0.1){ left.push([y,l]); right.push([y,r]); } }
  for(let x=0;x<W;x++){ let t=-1,b=-1; for(let y=0;y<H;y++) if(isP(x,y)){ t=y; break; } for(let y=H-1;y>=0;y--) if(isP(x,y)){ b=y; break; } if(t>=0 && b-t>H*0.1){ top.push([x,t]); bot.push([x,b]); } }
  const trim=a=>a.slice(Math.floor(a.length*0.12),Math.ceil(a.length*0.88));
  const fl=fitLine(trim(left)), fr=fitLine(trim(right)), ft=fitLine(trim(top)), fb=fitLine(trim(bot));
  if(!fl||!fr||!ft||!fb) return null;
  const shift=(f,pts,q)=>{ const r=pts.map(([u,v])=>v-(f.a*u+f.b)).sort((a,b)=>a-b); f.b+=r[Math.min(r.length-1,Math.max(0,Math.floor(r.length*q)))]; return f; };
  shift(fl,left,0.04); shift(fr,right,0.96); shift(ft,top,0.04); shift(fb,bot,0.96);
  const m=Math.max(W,H)*0.006; fl.b-=m; fr.b+=m; ft.b-=m; fb.b+=m;
  // intersezione x=a1*y+b1 con y=a2*x+b2
  const X=(v,h)=>{ const y=(h.a*v.b+h.b)/(1-h.a*v.a); return [v.a*y+v.b, y]; };
  const k=canvas.width/W;
  const q=[X(fl,ft),X(fr,ft),X(fr,fb),X(fl,fb)].map(([x,y])=>[Math.max(0,Math.min(canvas.width,x*k)),Math.max(0,Math.min(canvas.height,y*k))]);
  const area=Math.abs(polyArea(q)); if(area<canvas.width*canvas.height*0.06) return null;
  return q;
}
function polyArea(q){ let a=0; for(let i=0;i<4;i++){ const [x1,y1]=q[i],[x2,y2]=q[(i+1)%4]; a+=x1*y2-x2*y1; } return a/2; }

/* ---------- raddrizzamento (omografia) ---------- */
function homography(src,dst){ // mappa dst->src: risolve 8 incognite
  const A=[],B=[];
  for(let i=0;i<4;i++){ const [x,y]=dst[i],[u,v]=src[i]; A.push([x,y,1,0,0,0,-u*x,-u*y]); B.push(u); A.push([0,0,0,x,y,1,-v*x,-v*y]); B.push(v); }
  const n=8; for(let c=0;c<n;c++){ let p=c; for(let r=c+1;r<n;r++) if(Math.abs(A[r][c])>Math.abs(A[p][c])) p=r; [A[c],A[p]]=[A[p],A[c]]; [B[c],B[p]]=[B[p],B[c]];
    for(let r=0;r<n;r++){ if(r===c) continue; const f=A[r][c]/A[c][c]; for(let k=c;k<n;k++) A[r][k]-=f*A[c][k]; B[r]-=f*B[c]; } }
  const h=B.map((b,i)=>b/A[i][i]); return h;
}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function warp(canvas,q,maxSide){
  const w0=Math.max(dist(q[0],q[1]),dist(q[3],q[2])), h0=Math.max(dist(q[0],q[3]),dist(q[1],q[2]));
  const s=Math.min(1,(maxSide||2200)/Math.max(w0,h0)); const W=Math.max(8,Math.round(w0*s)), H=Math.max(8,Math.round(h0*s));
  const h=homography(q,[[0,0],[W,0],[W,H],[0,H]]);
  const sw=canvas.width, sh=canvas.height; const src=canvas.getContext("2d",{willReadFrequently:true}).getImageData(0,0,sw,sh).data;
  const out=document.createElement("canvas"); out.width=W; out.height=H; const og=out.getContext("2d"); const im=og.createImageData(W,H); const o=im.data;
  for(let y=0;y<H;y++){ for(let x=0;x<W;x++){ const den=h[6]*x+h[7]*y+1; const u=(h[0]*x+h[1]*y+h[2])/den, v=(h[3]*x+h[4]*y+h[5])/den;
      const x0=Math.floor(u), y0=Math.floor(v); const j=(y*W+x)*4;
      if(x0<0||y0<0||x0>=sw-1||y0>=sh-1){ o[j]=o[j+1]=o[j+2]=255; o[j+3]=255; continue; }
      const fx=u-x0, fy=v-y0, i00=(y0*sw+x0)*4, i10=i00+4, i01=i00+sw*4, i11=i01+4;
      for(let ch=0;ch<3;ch++) o[j+ch]=(src[i00+ch]*(1-fx)+src[i10+ch]*fx)*(1-fy)+(src[i01+ch]*(1-fx)+src[i11+ch]*fx)*fy;
      o[j+3]=255; } }
  og.putImageData(im,0,0); return out;
}
function rotate(canvas){ const c=document.createElement("canvas"); c.width=canvas.height; c.height=canvas.width; const g=c.getContext("2d"); g.translate(c.width,0); g.rotate(Math.PI/2); g.drawImage(canvas,0,0); return c; }

/* ---------- schermata di ritaglio ---------- */
let dlg=null;
function ensureDlg(){
  if(dlg) return dlg;
  const st=document.createElement("style"); st.textContent=`
  #dlgCrop{padding:0;border:0;width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;margin:0;background:#000;color:#FFF8E6;border-radius:0}
  #dlgCrop::backdrop{background:#000}
  #dlgCrop .cr-wrap{display:flex;flex-direction:column;height:100%;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
  #dlgCrop .cr-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px}
  #dlgCrop .cr-head b{font-weight:300;letter-spacing:.2em;text-transform:uppercase;font-size:12px}
  #dlgCrop .cr-head span{font-size:12.5px;color:#C3C4C7;font-family:var(--f-serif,Georgia);font-style:italic}
  #dlgCrop .cr-stage{position:relative;flex:1;min-height:0;touch-action:none;user-select:none;-webkit-user-select:none}
  #dlgCrop canvas{position:absolute;inset:0;width:100%;height:100%}
  #dlgCrop .cr-bar{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;padding:12px 16px 16px}
  #dlgCrop .cr-bar .btn{min-width:0}
  #dlgCrop .cr-bar .btn:not(.primary){background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.16);color:#FFF8E6}`;
  document.head.appendChild(st);
  dlg=document.createElement("dialog"); dlg.id="dlgCrop";
  dlg.innerHTML='<div class="cr-wrap"><div class="cr-head"><b>Ritaglia lo scontrino</b><span id="crInfo"></span></div><div class="cr-stage" id="crStage"><canvas id="crCv"></canvas></div>'+
    '<div class="cr-bar"><button class="btn" type="button" data-cr="cancel">Annulla</button><button class="btn" type="button" data-cr="rot">Ruota</button><button class="btn" type="button" data-cr="auto">Automatico</button><button class="btn" type="button" data-cr="full">Foto intera</button><button class="btn primary" type="button" data-cr="ok">Conferma e leggi</button></div></div>';
  document.body.appendChild(dlg); return dlg;
}

async function cropDialog(blob, opts){
  opts=opts||{};
  const bmp=await toBitmap(blob); let img=downscale(bmp,2400); try{ bmp.close&&bmp.close(); }catch(_){}
  let quad=detect(img); let auto=!!quad;
  const full=()=>{ const w=img.width,h=img.height; return [[0,0],[w,0],[w,h],[0,h]]; };
  if(!quad) quad=full();
  const d=ensureDlg(); const cv=d.querySelector("#crCv"); const stage=d.querySelector("#crStage"); const info=d.querySelector("#crInfo");
  let view={s:1,ox:0,oy:0}, drag=-1, dpr=Math.min(2,window.devicePixelRatio||1);
  const setInfo=()=>{ info.textContent=(opts.label?opts.label+" · ":"")+(auto?"bordi trovati da solo: sposta gli angoli se serve":"trascina gli angoli sui bordi"); };
  function layout(){ const r=stage.getBoundingClientRect(); cv.width=Math.round(r.width*dpr); cv.height=Math.round(r.height*dpr); const pad=28*dpr; view.s=Math.min((cv.width-2*pad)/img.width,(cv.height-2*pad)/img.height); view.ox=(cv.width-img.width*view.s)/2; view.oy=(cv.height-img.height*view.s)/2; draw(); }
  const toV=([x,y])=>[view.ox+x*view.s, view.oy+y*view.s];
  function draw(){ const g=cv.getContext("2d"); g.clearRect(0,0,cv.width,cv.height); g.drawImage(img,view.ox,view.oy,img.width*view.s,img.height*view.s);
    const P=quad.map(toV);
    g.save(); g.fillStyle="rgba(0,0,0,.55)"; g.beginPath(); g.rect(0,0,cv.width,cv.height); g.moveTo(...P[0]); for(let i=3;i>=0;i--) g.lineTo(...P[i]); g.closePath(); g.fill("evenodd"); g.restore();
    g.strokeStyle="#FFD27A"; g.lineWidth=2*dpr; g.beginPath(); P.forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p)); g.closePath(); g.stroke();
    P.forEach((p,i)=>{ g.beginPath(); g.arc(p[0],p[1],(drag===i?16:12)*dpr,0,Math.PI*2); g.fillStyle=drag===i?"rgba(255,210,122,.45)":"rgba(255,210,122,.25)"; g.fill(); g.lineWidth=2*dpr; g.strokeStyle="#FFD27A"; g.stroke(); });
    if(drag>=0){ // lente d'ingrandimento sull'angolo che stai spostando
      const [x,y]=quad[drag], R=60*dpr, z=2.2; const px=P[drag][0], py=P[drag][1]-R-40*dpr;
      g.save(); g.beginPath(); g.arc(px,py,R,0,Math.PI*2); g.clip(); g.fillStyle="#000"; g.fillRect(px-R,py-R,2*R,2*R);
      const sz=R*2/(view.s*z); g.drawImage(img,x-sz/2,y-sz/2,sz,sz,px-R,py-R,2*R,2*R); g.restore();
      g.beginPath(); g.arc(px,py,R,0,Math.PI*2); g.strokeStyle="#FFD27A"; g.lineWidth=2*dpr; g.stroke(); g.beginPath(); g.moveTo(px-8*dpr,py); g.lineTo(px+8*dpr,py); g.moveTo(px,py-8*dpr); g.lineTo(px,py+8*dpr); g.stroke(); }
  }
  const pt=e=>{ const r=cv.getBoundingClientRect(); return [(e.clientX-r.left)*dpr,(e.clientY-r.top)*dpr]; };
  const down=e=>{ const p=pt(e); let bi=-1,bd=1e9; quad.map(toV).forEach((q,i)=>{ const dd=Math.hypot(q[0]-p[0],q[1]-p[1]); if(dd<bd){ bd=dd; bi=i; } }); if(bd<48*dpr){ drag=bi; cv.setPointerCapture(e.pointerId); draw(); e.preventDefault(); } };
  const move=e=>{ if(drag<0) return; const p=pt(e); quad[drag]=[Math.max(0,Math.min(img.width,(p[0]-view.ox)/view.s)),Math.max(0,Math.min(img.height,(p[1]-view.oy)/view.s))]; auto=false; draw(); e.preventDefault(); };
  const up=()=>{ if(drag>=0){ drag=-1; setInfo(); draw(); } };
  cv.onpointerdown=down; cv.onpointermove=move; cv.onpointerup=up; cv.onpointercancel=up;
  setInfo();
  return new Promise(resolve=>{
    const finish=async(kind)=>{ window.removeEventListener("resize",layout); d.onclick=null; d.oncancel=null; d.close();
      if(kind==="cancel") return resolve(null);
      let out=img; const isFull=quad.every((p,i)=>Math.hypot(p[0]-full()[i][0],p[1]-full()[i][1])<2);
      if(kind!=="full" && !isFull) out=warp(img,quad,2200);
      const b=await new Promise(r=>out.toBlob(r,"image/jpeg",0.9)); resolve(b||blob); };
    d.onclick=e=>{ const b=e.target.closest("[data-cr]"); if(!b) return; const a=b.dataset.cr;
      if(a==="rot"){ img=rotate(img); const q2=detect(img); quad=q2||full(); auto=!!q2; setInfo(); layout(); }
      else if(a==="auto"){ const q2=detect(img); if(q2){ quad=q2; auto=true; } else { quad=full(); auto=false; info.textContent="Non trovo i bordi da solo: spostali tu"; return draw(); } setInfo(); draw(); }
      else if(a==="full"){ finish("full"); }
      else finish(a); };
    d.oncancel=e=>{ e.preventDefault(); finish("cancel"); };
    d.showModal(); requestAnimationFrame(layout); window.addEventListener("resize",layout);
  });
}
window.KairosCrop={ cropDialog, detect, warp, toBitmap, downscale };
})();
