/* 友だちに見せる、約15秒の共有用動画。makeShareFilm(記録, {name}) で、その人の1本を組み立てる。
   年 → 1年で打った本数 → 1列に並べた長さ → 次の年とロゴ。確率・場所・日付・レベルは出さない */
window.makeShareFilm = (data, opt) => {
'use strict'; opt = opt || {};
/* 1つのボールが、最初から最後まで弾んでいく。136BPM。絵も音も、同じ拍(b)から時刻を決める。
   大事な文字は、上270・下330・左右64の内側(インスタの表示に隠れない所)に置く */
const W=1080,H=1920,Y='#FFD400',K='#0B0C0F',O='#FF5A1F',P='#F4F5F7',YD='#E9B900',TAU=Math.PI*2,b=60/136,ST=270,SB=1590;
const YEAR=String(data.year), NEXT=String(data.year+1), TOTAL=Math.max(1,Math.round(data.total));
const NM=[...String(opt.name||'').trim()], NAME=NM.length>14?NM.slice(0,13).join('')+'…':NM.join('');
const CMS=TOTAL*24.5, UNIT=CMS>=1e5?'km':CMS>=100?'m':'cm', DV=CMS/(UNIT==='km'?1e5:UNIT==='m'?100:1); // 7号球の直径24.5cm
const DS=v=>UNIT==='cm'||UNIT==='m'&&DV>=100?comma(v):v.toFixed(1);
const N='"Anton"',D='"Dela Gothic One"';
// 場面の始まる拍
const T_OPEN=0,T_ONE=5,T_SUM=10,T_ROAD=16,T_HIT=22,T_END=25.5,T_NEXT=26,T_LOGO=28.2,T_LAND=30, LEN=35.4*b;

/* ---------- 動きの道具 ---------- */
const clamp=(x,a=0,z=1)=>x<a?a:x>z?z:x, lerp=(a,z,k)=>a+(z-a)*k;
const outC=x=>1-Math.pow(1-clamp(x),3), outE=x=>(x=clamp(x))>=1?1:1-Math.pow(2,-10*x), inC=x=>Math.pow(clamp(x),3);
const io=x=>(x=clamp(x))<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;
const outB=(x,c=1.9)=>{x=clamp(x);return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2);};
const spring=(t,f=3.2,d=7)=>t<=0?0:1-Math.exp(-d*t)*Math.cos(TAU*f*t);          // 行きすぎて戻る
const kickAt=(t,d=9)=>Math.exp(-d*(((t%b)+b)%b));                                // 拍ごとの脈
const comma=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g,',');
function rng(s){return()=>{s=(s*16807)%2147483647;return(s-1)/2147483646;};}
const mkc=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};

/* ---------- 文字の箱: 文字を四角ぴったりに伸ばして入れる ---------- */
let MC={},mctx=null; const FS=200;
const fnt=f=>`400 ${FS}px ${f}, "Hiragino Sans", "Noto Sans JP", sans-serif`;
function met(s,f){ const k=f+s; if(MC[k])return MC[k]; mctx=mctx||mkc(8,8).getContext('2d'); mctx.font=fnt(f); mctx.textAlign='left'; mctx.textBaseline='alphabetic'; const m=mctx.measureText(s); return MC[k]={l:m.actualBoundingBoxLeft,r:m.actualBoundingBoxRight,a:m.actualBoundingBoxAscent,d:m.actualBoundingBoxDescent,w:m.width}; }
function raw(c,s,f,x,y,sx,sy,col){ if(Math.abs(sx)<.002||Math.abs(sy)<.002)return; c.save(); c.translate(x,y); c.scale(sx,sy); c.font=fnt(f); c.textAlign='left'; c.textBaseline='alphabetic'; c.fillStyle=col; c.fillText(s,0,0); c.restore(); }
function fit(c,s,x,y,w,h,col,f=D){ if(w<2||h<2)return; const m=met(s,f),sx=w/(m.l+m.r),sy=h/(m.a+m.d); raw(c,s,f,x+m.l*sx,y+m.a*sy,sx,sy,col); }
// 数字は「,」だけ別に描く。縦に伸ばしても「,」が足もとに収まる
function num(c,s,x,y,w,h,col,cc){ if(w<2||h<2)return; let pen=0; const g=[...s].map(ch=>{const m=met(ch,N),o={ch,m,p:pen};pen+=m.w;return o;}),a=g[0],z=g[g.length-1],x0=-a.m.l,x1=z.p+z.m.r,sx=w/(x1-x0),ca=met('0',N),sy=h/(ca.a+ca.d);
  for(const o of g){ const px=x+(o.p-x0)*sx; if(o.ch===','||o.ch==='.'){ const k=Math.min(sy,sx*1.25); raw(c,o.ch,N,px,y+h-o.m.d*k,sx,k,cc||col); } else raw(c,o.ch,N,px,y+ca.a*sy,sx,sy,col); } }
function jp(c,s,x,y,size,col,al='left',f=D){ const m=met(s,f),k=size/FS,w=(m.l+m.r)*k; raw(c,s,f,(al==='center'?x-w/2:al==='right'?x-w:x)+m.l*k,y,k,k,col); }
const tall=(s,h,w=992)=>Math.min(h,w/[...s].length*1.95); // 字数が多い時に、細長くなりすぎない高さ
const box=(c,x,y,w,h,col)=>{ if(w>0&&h>0){c.fillStyle=col;c.fillRect(x,y,w,h);} };
function cell(c,x,y,w,h,col,fn){ if(w<=0||h<=0)return; c.save(); c.beginPath(); c.rect(x,y,w,h); c.clip(); if(col)box(c,x,y,w,h,col); fn&&fn(); c.restore(); }
/* ---------- ロゴとボール(形は元のまま) ---------- */
let LOGO=null;
const LP=[[0,0,'M0 0L36 8V34L0 26ZM0 34L36 42V67L0 59ZM0 72H40L67 0H100L62 100H0Z'],[114,0,'M4 30H80V74H100V100H0V74H50V56H4Z'],[228,0,'M0 37H100V66H0Z'],[0,114,'M0 0H33V26L100 47V82L33 60V100H0Z'],[114,114,'M0 0H100V100H0Z'],[228,114,'M20 0H100V29L63 100H11L60 29H42L31.3 64H.3ZM60 -27H76V-6H60ZM84 -27H100V-6H84Z']];
function logo(c,cx,cy,w,color,pop,bl){ LOGO=LOGO||LP.map(a=>[a[0],a[1],new Path2D(a[2])]); const k=w/328; c.save(); c.translate(cx-w/2,cy-107*k); c.scale(k,k); c.fillStyle=color; LOGO.forEach((l,i)=>{const p=pop(i); if(p<=0)return; c.save(); c.translate(l[0]+50,l[1]+50); c.scale(p,p); c.translate(-50,-50); c.fill(l[2]); c.restore();}); if(bl>0){c.fillStyle=O;c.beginPath();c.arc(164,164,30*bl,0,TAU);c.fill();} c.restore(); }
function seams(c,r,line,lw){ c.strokeStyle=line; c.lineWidth=r*lw; c.beginPath(); c.moveTo(0,-r);c.lineTo(0,r);c.moveTo(-r,0);c.lineTo(r,0); const q=r*1.02; c.moveTo(-q*.69,-q*.73);c.quadraticCurveTo(-q*.08,0,-q*.69,q*.73);c.moveTo(q*.69,-q*.73);c.quadraticCurveTo(q*.08,0,q*.69,q*.73); c.stroke(); }
// sq=縦のつぶれ, se=縫い目の濃さ
function ball(c,x,y,r,rot=0,sq=1,o={}){ if(r<1)return; const lw=o.lw||.062; c.save(); c.translate(x,y); c.scale(2-sq,sq); c.beginPath(); c.arc(0,0,r,0,TAU); c.fillStyle=o.fill||O; c.fill(); const se=o.se==null?1:o.se;
  if(se>0){ c.globalAlpha=se; c.save(); c.clip(); c.fillStyle=o.shade||'#D93F0B'; c.beginPath(); c.rect(-r*1.1,-r*1.1,r*2.2,r*2.2); c.arc(-r*.2,-r*.22,r*1.06,0,TAU,true); c.fill(); c.rotate(rot); if(o.soft)c.globalAlpha=o.soft; seams(c,r,K,lw); c.restore(); if(!o.soft){ c.strokeStyle=K; c.lineWidth=r*lw; c.beginPath(); c.arc(0,0,r*(1-lw/2),0,TAU); c.stroke(); } } c.restore(); }
let SPR=[],SPRY=null;
let SV=null; // 小さい玉は、向きの違う絵から選んで貼るだけ(軽い)
function spr(c,x,y,r,rot){ if(r<=92){ const S=r>40?SV[2]:r>13?SV[0]:SV[1],v=S[Math.round((rot||0)/TAU*S.length+S.length*20)%S.length]; c.drawImage(v,x-r,y-r,r*2,r*2); return; } c.save();c.translate(x,y);c.rotate(rot||0);c.drawImage(SPR[0],-r,-r,r*2,r*2);c.restore(); }
function ring(c,x,y,u,r0,r1,col,lw=26){ if(u<=0||u>=1)return; c.strokeStyle=col; c.lineWidth=lw*(1-u); c.beginPath(); c.arc(x,y,lerp(r0,r1,outC(u)),0,TAU); c.stroke(); }
// 文字数が少ない時は間のびさせず、多い時は細長くしすぎない(左そろえ)
function line(c,s,x,y,w,h,col){ const n=[...s].length,hh=Math.min(h,w/n*1.95); fit(c,s,x,y+(h-hh)/2,Math.min(w,n*hh*1.12),hh,col); }

/* ---------- 年の4つの箱: 2×2 から、上の1列へ ---------- */
const DG=[...YEAR],ND=[...NEXT],GC=[[Y,K],[P,K],[O,K],[K,Y]];
const PA=i=>[(i%2)*540,(i>>1)*960,540,960], DA=i=>[i%2?566:74,i>1?996:300,440,i>1?566:624]; // 箱と、その中の数字
const PB=i=>[i?64+238*i:0,0,i===0?302:i===3?302:238,850], DB=i=>[64+238*i+(i===0?8:14),300,i===0||i===3?216:210,500];
const mixA=(a,z,k)=>a.map((v,i)=>lerp(v,z[i],k)), mid=i=>[(i%2)*540+270,i>1?1280:612];
function digit(c,s,r,sq,col){ const h=r[3]*sq; num(c,s,r[0],r[1]+r[3]-h,r[2],h,col); }

/* ---------- 場面1: 2026 ---------- */
const L1=NAME?[[NAME+'は、',905,170,P],['1年で',1105,180,P],['何本打った?',1330,240,Y]]:[['1年で',960,240,P],['何本打った?',1270,290,Y]], SEAT=NAME?[850,1200,96]:[880,1080,120];
function sOpen(c,u){ box(c,0,0,W,H,K); const q=u/b, m=io((q-2.15)/.6), out=inC((q-4.45)/.55);
  c.save(); c.translate(0,-out*900);
  for(let i=0;i<4;i++){ const a=u-(i+1)*b/2+.02, r=mixA(PA(i),PB(i),m); cell(c,r[0],r[1],r[2]+1,r[3]+1,GC[i][0],()=>{ if(a>0){ const wob=q>2.8?1-.05*kickAt(u+(i%2)*b/2,7):1; digit(c,DG[i],mixA(DA(i),DB(i),m),lerp(.35,1,spring(a,2.6,9))*wob,GC[i][1]); if(m<.02){const z=mid(i);ring(c,z[0],z[1],a/.32,100,560,i===3?Y:K,38);} } }); }
  c.restore();
  L1.forEach((l,i)=>{ const k=outE((q-2.35-i*.28)/.8); if(k>0&&q>2.3)cell(c,0,850-out*900,W,SB-850+out*900,null,()=>line(c,l[0],70,l[1]+(1-k)*(W-l[1]*.2)+out*(900-i*60),i===L1.length-1?940:NAME&&i===0?940:SEAT[0]-SEAT[2]-120,l[2],l[3])); });
  // ボール: 画面いっぱいから飛び込み、4つの箱を半拍ずつ突いて、文字の横で弾む
  let x,y,r,s=1; if(q<.5){ const f=outC(q/.5),z=mid(0); x=lerp(540,z[0],f); y=lerp(930,z[1],f); r=lerp(690,150,f); }
  else if(q<2){ const n=Math.floor(q*2+1e-6),f=q*2-n,p=mid(n-1),z=mid(n); x=lerp(p[0],z[0],f); y=lerp(p[1],z[1],f)-4*f*(1-f)*110; r=150+4*f*(1-f)*70; s=f<.2?lerp(.7,1,f/.2):1; }
  else if(q<3){ const f=q-2,p=mid(3); x=lerp(p[0],SEAT[0],f); y=lerp(p[1],SEAT[1],f)-4*f*(1-f)*240; r=lerp(150,SEAT[2],f)+4*f*(1-f)*60; s=f<.1?.75:1; }
  else if(q<4){ const f=q-3,h=Math.abs(Math.sin(f*TAU)); x=SEAT[0]; y=SEAT[1]-h*60; r=SEAT[2]; s=h<.3?lerp(.8,1,h/.3):1; }
  else { const f=q-4; x=lerp(SEAT[0],540,f); y=lerp(SEAT[1],760,f)-4*f*(1-f)*300; r=lerp(SEAT[2],R1,f)+4*f*(1-f)*40; }
  ball(c,x,y,r,u*4,s); }

/* ---------- 場面2: ボール1個から引いていくと、打った本数の数字になる ---------- */
let FQ=1,PT=null,PS=11,FI=0,IMO=null,IMY=null,CUT=[]; const TS=comma(TOTAL),FEW=TOTAL<900,R1=250; // 少ない時は、数字の下に、打った分のボールを全部並べる
const RX=70,RY=FEW?1085:482,RW=940,RHH=FEW?470:850,IS=1.5,HY=820,LEAD=b*(T_SUM-T_ONE);
function buildDots(){ const mc=mkc(RW,RHH),m=mc.getContext('2d',{willReadFrequently:true}); num(m,TS,0,0,RW,RHH,'#000'); const d=m.getImageData(0,0,RW,RHH).data;
  { let pen=0; const g=[...TS].map(ch=>{const e=met(ch,N),o=[ch,pen-e.l,pen+e.r];pen+=e.w;return o;}),x0=g[0][1],sx=RW/(g[g.length-1][2]-x0),e=[0]; for(let i=1;i<g.length;i++)if(g[i][0]!==',')e.push(((g[i-1][2]+g[i][1])/2-x0)*sx); e.push(RW); CUT=e; } // けたの境目
  const inn=(x,y)=>x>=0&&y>=0&&x<RW&&y<RHH&&d[((y|0)*RW+(x|0))*4+3]>127, r=rng(77); let p=null,ps;
  if(FEW){ const size=n=>{const q=Math.ceil(TOTAL/n);return Math.min(RW/(n+(TOTAL>n?.5:0)),RHH/(1+(q-1)*.866),460);}; let nx=1; for(let n=1;n<60;n++)if(size(n)>size(nx)+.01)nx=n; ps=size(nx); const rows=Math.ceil(TOTAL/nx),wd=ps*(nx+(TOTAL>nx?.5:0)),hi=ps*(1+(rows-1)*.866); p=Array.from({length:TOTAL},(_,i)=>{const y=Math.floor(i/nx),last=y===rows-1?(rows*nx-TOTAL)*ps/2:0;return[(RW-wd)/2+last+ps*(.5+i%nx+(y%2?.5:0)),(RHH-hi)/2+ps*(.5+y*.866)];}); }
  else { const gen=(s,ox,oy)=>{const o=[],rh=s*.866; let j=0; for(let y=s*oy;y<RHH;y+=rh,j++)for(let x=s*((j%2?.5:0)+ox*.5);x<RW;x+=s)if(inn(x,y))o.push([x,y]); return o;};
    let lo=2,hi=40; for(let i=0;i<30;i++){const q=(lo+hi)/2; if(gen(q,.5,.5).length>=TOTAL)lo=q;else hi=q;}
    // 置き方を少しずつずらして、ちょうど本数と同じ個数になる並びを探す
    for(let i=0;i<(TOTAL>8000?20:700)&&!p;i++){ ps=lo*(1+(r()-.5)*.004); const g=gen(ps,r(),r()); if(g.length===TOTAL)p=g; }
    if(!p){ ps=lo; do{ ps*=.998; p=gen(ps,.5,.5); }while(p.length<TOTAL); const ed=[],kp=[]; p.forEach(q=>([0,1,2,3,4,5].every(k=>inn(q[0]+ps*Math.cos(k*TAU/6),q[1]+ps*Math.sin(k*TAU/6)))?kp:ed).push(q)); while(ed.length&&kp.length+ed.length>TOTAL)ed.splice(Math.floor(r()*ed.length),1); p=kp.concat(ed); p.length=TOTAL; } }
  PS=ps; p=p.map(q=>[q[0]+RX,q[1]+RY,r()*TAU]); let bd=-1e9; const sk=Math.ceil(p.length/700),s2=Math.ceil(p.length/5000);
  p.forEach((q,i)=>{ if(i%sk)return; let n=0; for(let k=0;k<p.length;k+=s2){const w=p[k];if(Math.abs(w[0]-q[0])<PS*9&&Math.abs(w[1]-q[1])<PS*16)n++;} const e=n-Math.hypot(q[0]-540,q[1]-900)*.12; if(e>bd){bd=e;FI=i;} });
  const f=p[FI]; f[2]=.35; p.forEach(q=>q.push(Math.hypot(q[0]-f[0],q[1]-f[1])/PS)); PT=p; FQ=Math.max(1,...p.slice(0,900).map(q=>q[3]));
  if(FEW)return; const mk=s=>{ const im=mkc(RW*IS+40,RHH*IS+40),x=im.getContext('2d'),R=PS*.49*IS; p.forEach(q=>{ x.save(); x.translate((q[0]-RX)*IS+20,(q[1]-RY)*IS+20); x.rotate(q[2]); x.drawImage(s,-R,-R,R*2,R*2); x.restore(); }); return im; }; IMO=mk(SPR[1]); IMY=mk(SPRY); }
const dots=(c,im,x,y,w,h)=>c.drawImage(im,x-20/IS*w/RW,y-20/IS*h/RHH,im.width/IS*w/RW,im.height/IS*h/RHH);
function sOne(c,u){ box(c,0,0,W,H,K); const q=u/b, Z0=R1/(PS*.47), t0=2.3*b, x=clamp((u-t0)/(LEAD-t0)), p=Math.pow(x,1.6), z=Math.exp(Math.log(Z0)*(1-p)), f=PT[FI], p3=Math.pow(p,3), sx=lerp(540,f[0],p3),sy=lerp(760,f[1],p3);
  if(z>2.1||FEW){ const mx=560/z+PS*2,y0=(sy+80)/z+PS,y1=(H-sy)/z+PS, r=PS*.47*z, gap=FEW?Math.min(.12,1/FQ):.1;
    for(let i=0;i<PT.length;i++){ const w=PT[i],dx=w[0]-f[0],dy=w[1]-f[1]; if(i===FI||dx>mx||dx<-mx*1.2||dy<-y0||dy>y1)continue; let k=1; if(FEW||w[3]<8){ k=outB((u-t0-(w[3]-1)*gap+.02)/.18); if(k<=0)continue; } spr(c,sx+dx*z,sy+dy*z,r*k,w[2]); }
    const h=q<2?Math.abs(Math.sin(q*Math.PI)):0; ball(c,sx,sy-h*110,r,f[2]+(q<2?(2-q)*.6:0),q<2&&h<.25?lerp(.82,1,h/.25):1); }
  else dots(c,IMO,sx+(RX-f[0])*z,sy+(RY-f[1])*z,RW*z,RHH*z);
  const o=inC((q-1.9)/.4); if(o<1){ const k=outE((q+.05)/.6),k2=outE((q-.35)/.6); cell(c,0,1070,W,SB-1070,null,()=>{ fit(c,'1本打つたび、',70,1115+(1-k)*480+o*480,940,180,P); if(q>.35)fit(c,'ボール1個。',70,1340+(1-k2)*260+o*480,940,200,Y); }); } }
// けたが半拍ずつ順番に跳ねる
const hopAt=(v,j,n)=>{ const ph=v/(b/2)-1-j, a=((ph%(n+1))+n+1)%(n+1); return v>b/2&&ph>=0&&a<1.3?Math.sin(a/1.3*Math.PI):0; };
function sSum(c,v){ box(c,0,0,W,H,K); const sq=inC((v-4.9*b)/(1.1*b)), hh=lerp(RHH,14,sq), y=lerp(RY,HY-7,sq), calm=clamp(1-sq*8);
  if(FEW){ const r=PS*.47; PT.forEach(q=>{ const h=Math.max(0,Math.sin((v/b-(q[0]-RX)/RW*1.2)*TAU))*Math.min(40,PS*.3)*calm; spr(c,q[0],lerp(q[1]-h,HY,sq),lerp(r,Math.min(r,9),sq),q[2]+v*.6); });
    const k=outB((v+.03)/.22,1.3), nw=TS.length===1?300:TS.length===2?560:900, nh=385*lerp(.4,1,k)*(1-.03*kickAt(v,7)), o=inC(sq*2.4)*1100; num(c,TS,540-nw/2,860-nh-o,nw,nh,Y); fit(c,TOTAL<100?'本。':'本、打った。',TOTAL<100?390:230,895-o,TOTAL<100?300:620,140,P); }
  else { const n=CUT.length-1, s=1+.025*Math.exp(-v*7);
    const put=(im)=>{ for(let j=0;j<n;j++){ const h=hopAt(v,j,n)*calm, a=j?CUT[j]*IS+20:0,z=j===n-1?im.width:CUT[j+1]*IS+20, w0=RW*s,h0=hh*(sq?1:s)*(1-.012*kickAt(v,6)), kx=w0/RW/IS, ky=h0/RHH/IS, x0=RX-(w0-RW)/2-20*kx; c.drawImage(im,a,0,z-a,im.height,x0+a*kx,y+hh-h0-20*ky-h*42,(z-a)*kx,im.height*ky); } };
    put(IMO); const f=PT[FI]; // 最初の1個から、黄色い波が広がる
    if(sq<=0){ c.save(); c.beginPath(); for(let j=0;j<3;j++){ const a=v-j*b*2+.06; if(a<=0||a>1.2)continue; const r1=a*1500,r0=Math.max(0,r1-lerp(330,120,clamp(a))); c.moveTo(f[0]+r1,f[1]); c.arc(f[0],f[1],r1,0,TAU); if(r0>0){c.moveTo(f[0]+r0,f[1]); c.arc(f[0],f[1],r0,0,TAU,true);} } c.clip(); put(IMY); c.restore(); } }
  const k=outE((v-.02)/.35),o=inC(sq*2.4); cell(c,0,ST,W,190,null,()=>{ const s=(NAME?NAME+(TOTAL<100?'、':'が、'):'')+(TOTAL<100?'はじまりの':'1年で、'),h=FEW?130:142,n=[...s].length,w=Math.min(940,n*Math.min(h,940/n*1.95)*1.12); line(c,s,FEW?540-w/2:70,292-(1-k)*300-o*460,940,h,P); }); if(!FEW)cell(c,0,1350,W,SB-1350,null,()=>fit(c,'本、打った。',70,1392+(1-k)*500+o*540,940,190,Y)); }

/* ---------- 場面3: 1列に並べて、最後の1個まで走る。距離の数字は、走った所までの長さ ---------- */
const RD=2.03, RIN=.8*b, RHIT=(T_HIT-T_ROAD)*b, RK=3, RM=TOTAL-RK, HOR=820; // 玉の間隔 / 走り出し / 着く時刻 / 走る個数(最後の3個が見える所で止まる)
function ran(u){ const x=clamp((u-RIN)/(RHIT-RIN)); if(RM<=40)return RM-Math.max(4,RM)*(1-(x<.5?2*x*x:1-Math.pow(2-2*x,2)/2)); const R0=Math.min(40,RM/2); if(x<.5){const y=x*2;return (RM-R0)*y*y*(2-y);} return RM-R0*Math.pow(2-2*x,2.4); }
function road(c,u,hor){ const sw=io((u-1.6*b)/(4.4*b)), F=1000, vx=lerp(330,760,sw), hh=lerp(2.35,3.5,sw), XX=lerp(1.7,-1.75,sw), T=ran(u), v=Math.abs(ran(u+.008)-ran(u-.008))/.016, dist=T*RD, Z=z=>hor+F*hh/z, pr=(X,z)=>vx+F*X/z, zE=.35+(TOTAL-1-T)*RD, fast=clamp((v-16)/16), hit=u-RHIT;
  cell(c,0,hor,W,H-hor,Y,()=>{ const st=((dist%5)+5)%5; for(let i=0;i<16;i++){ const zz=(i+1)*5-st; if(zz<.6)continue; const y0=Z(zz+1.5),y1=Z(Math.max(.6,zz)); box(c,0,y0,W,y1-y0,YD); }
    if(fast>0){ c.fillStyle=P; c.globalAlpha=fast; [-9,-5.2,4.6,7.5,12].forEach((X,i)=>{ const o=((u*(5+i)+i*.37)%1),z0=lerp(14,.7,o),z1=z0*2.2; c.beginPath(); c.moveTo(pr(X,z0),Z(z0)); c.lineTo(pr(X+.22,z0),Z(z0)); c.lineTo(pr(X+.1,z1),Z(z1)); c.fill(); }); c.globalAlpha=1; } // 速さの線
    // 列の終わりの線
    if(zE<60){ const a=zE+1.7,e=zE+2.5; box(c,0,Z(e),W,Z(a)-Z(e),K); box(c,0,lerp(Z(e),Z(a),.22),W,(Z(a)-Z(e))*.56,P); }
    const far=Math.min(zE,75), sx=(i,z)=>[pr(XX+.35/1,z),Z(z)]; c.fillStyle='rgba(11,12,15,.9)'; 
    if(zE>60){ c.fillStyle='#D93F0B'; c.beginPath(); c.moveTo(vx,hor); c.lineTo(pr(XX-.9,60),Z(60)-F*.95/60); c.lineTo(pr(XX+.9,60),Z(60)-F*.9/60); c.fill(); }
    // 速い間は、玉がつながって1本の帯に見える
    if(fast>0){ c.globalAlpha=fast; c.fillStyle='rgba(11,12,15,.9)'; c.beginPath(); c.moveTo(pr(XX,far),Z(far)); c.lineTo(pr(XX,.55),Z(.55)); c.lineTo(pr(XX+1.45,.55),Z(.55)); c.lineTo(pr(XX+1.45,far),Z(far)); c.fill(); c.fillStyle=O; c.beginPath(); for(let z=.55;z<far;z*=1.09){ const r=F/z; c.moveTo(pr(XX,z)+r,Z(z)-r); c.arc(pr(XX,z),Z(z)-r,r,0,TAU); } c.fill();
      [[-.55,.35,K],[.1,.02,K],[.62,.5,K],[-.2,1.75,'#D93F0B'],[.45,1.5,'#D93F0B']].forEach(([X,h,col])=>{ c.fillStyle=col; c.beginPath(); const q=z=>[pr(XX+X,z),Z(z)-F*(h+.12)/z]; const A=q(.55),E=q(far); c.moveTo(A[0],A[1]); c.lineTo(A[0]+F*.09/.55,A[1]); c.lineTo(E[0],E[1]); c.fill(); }); c.globalAlpha=1; }
    const k0=Math.floor(T+1e-6), off=(T-k0)*RD;
    if(fast>0){ const o=((u*17)%1)*RD; c.globalAlpha=fast*.55; for(let i=16;i>=0;i--){ const z=.45+i*RD-o; if(z<.4||z>zE)continue; const r=F/z; spr(c,pr(XX,z),Z(z)-r,r,(i*1.7+Math.floor(u*17)*1.7)%TAU); } c.globalAlpha=1; } // 走っている間も、玉の並びが見えるように
    if(fast<1){ c.globalAlpha=1-fast; for(let i=36;i>=0;i--){ const z=.35+i*RD-off,n=k0+i; if(z<.27||n<0||n>=TOTAL)continue; const r=F/z,X=pr(XX,z),last=n===TOTAL-1, hop=last&&hit>0?Math.abs(Math.sin(clamp(hit/(1.6*b))*Math.PI*2))*r*.45*Math.exp(-hit*2.2):0, y=Z(z)-r; if(y-r>H||X-r>W||X+r<0)continue; c.fillStyle='rgba(11,12,15,.9)'; c.beginPath(); c.ellipse(X+r*.35,Z(z)-r*.06,r*1.1,r*.2,0,0,TAU); c.fill(); if(r>90)ball(c,X,y-hop,r,(n*1.7)%TAU,1); else spr(c,X,y-hop,r,(n*1.7)%TAU); if(last&&hit>0)ring(c,X,y,hit/.5,r,r*2.6,P,40); } c.globalAlpha=1; }
    // 最後の1個が、何個目か
    if(hit>0){ const X=pr(XX,zE), s=outB(hit/.28,1.5), wd=clamp((TS.length+2)*118,440,860); cell(c,0,hor,W,340,null,()=>fit(c,TS+'個目',540-wd/2*s,872+75*(1-s),wd*s,150*s,K)); } }); }
// 距離の数字。小数点はボール
function dist(c,s,x,y,w,h){ const i=s.indexOf('.'); if(i<0)return num(c,s,x,y,w,h,Y); const r=30,g=r*2+20,u=(w-g)/(i+1); num(c,s.slice(0,i),x,y,u*i,h,Y); ball(c,x+u*i+g/2,y+h-r,r,.4,1,{lw:.09}); num(c,s.slice(i+1),x+u*i+g,y,u,h,Y); }
function sRoad(c,u){ box(c,0,0,W,H,K); const op=outE(u/.4);
  c.save(); if(op<1){c.beginPath();c.rect(0,lerp(HOR-5,0,op),W,lerp(10,H,op));c.clip();} road(c,u,HOR); c.restore();
  const k=outE((u-.08)/.35), l=u-RHIT; cell(c,0,ST,W,HOR-ST,null,()=>{ fit(c,'1列に並べると、',70,290-(1-k)*300,940,130,P);
    const a=u-.8*b; if(a>0){ const e=l>=0?DV:Math.max(0,Math.min(DV,DV*(ran(u)+RK)/TOTAL)), hh=315*lerp(1.4,1,outE(a/.3))*(l>0?1+.07*Math.exp(-l*8):1), by=776, s=DS(e); dist(c,s,238,by-hh,s.length<3?400:530,hh); const ux=s.length<3?664:794; UNIT==='m'?fit(c,'m',ux,by-150,180,150,Y,N):fit(c,UNIT,ux,by-200,1012-794,200,Y,N); if(l>=0)fit(c,'約',70,by-150,150,150,Y); } }); }

/* ---------- 場面4: 2027 と ロゴ ---------- */
const LW=800,LK=LW/328,LY=930,BY=LY+57*LK;
function sEnd(c,u){ const hit=(T_NEXT-T_END)*b, g=u-hit, e=u-(T_LOGO-T_END)*b;
  if(e<.45){ if(g<0){ sRoad(c,u+(T_END-T_ROAD)*b); } // 箱が左右から閉じて、ボールが「6」を「7」に変える
    for(let i=0;i<4;i++){ const n=ND[i]!==DG[i]&&g>=0, k=outE((u-i*.02)/.17), r=PA(i), sl=(1-k)*(i%2?560:-560); if(k<=0)continue;
      cell(c,Math.max(0,r[0]+sl),r[1],Math.min(W,r[0]+sl+541)-Math.max(0,r[0]+sl),r[3]+1,n?O:GC[i][0],()=>{ c.save(); c.translate(sl,0); const sq=(n?lerp(.35,1,spring(g+.02,2.6,9)):1)*(g>b*.9?1-.04*kickAt(u-hit+(i%2)*b/2,7):1); digit(c,n?ND[i]:DG[i],DA(i),sq,n?K:GC[i][1]); c.restore(); if(n){const z=mid(i);ring(c,z[0],z[1],g/.4,100,620,Y,44);} }); }
    if(g<0){ const f=u/hit; ball(c,lerp(363,810,f),lerp(1387,1280,f)-4*f*(1-f)*330,lerp(227,150,f)+4*f*(1-f)*120,u*4+(TOTAL-1)*1.7); }
    else { const f=g/(1.3*b); if(f<1)ball(c,lerp(810,560,f),1280-1700*outC(f*.9),150+f*60,u*5,f<.06?.72:1); }
    if(e<0)return; c.fillStyle=Y; c.beginPath(); c.arc(810,1280,2300*inC(.25+.75*e/.45),0,TAU); c.fill(); if(e<.12)return; }
  else box(c,0,0,W,H,Y);
  const land=(T_LAND-T_LOGO)*b, a=e-land, pul=a>0?1+.05*Math.exp(-a*7):1;
  c.save(); c.translate(540,LY); c.scale(pul,pul); c.translate(-540,-LY); logo(c,540,LY,LW,K,i=>outB((e-(.4+i*.2)*b)/.2),a>=0?1:0); c.restore();
  // 下を、ボールの列が跳ねていく
  for(let i=0;i<8;i++){ const q=u/b-(T_LAND-T_END)-.25-i*.125, k=outE(q/.7); if(q<=0)continue; const ph=(q-.5-i*.125)%2, h=ph>0&&ph<.5?Math.sin(ph*TAU)*70*clamp((5-q)/1.5):0; spr(c,71+i*134,1790+(1-k)*260-h,56,i*.8+q*.25); }
  if(a<0){ const f=clamp((a+1.25*b)/(1.25*b)); if(f>0)ball(c,540,lerp(-260,BY,f*f),lerp(190,30*LK,f),e*4); }
  else { const q=clamp(a/.5); if(q<1)ball(c,540,BY,30*LK*pul,land*4,1,{se:1-inC((a-.12)/.38)}); ring(c,540,BY,a/.55,90,1250,O,44); ring(c,540,BY,(a-.08)/.6,90,1250,P,26);
    const k=outE((a-.45*b)/.35), k2=outE((a-.95*b)/.35); if(k>0&&a>.45*b)cell(c,0,ST,W,350,null,()=>fit(c,NEXT+'も、打つ。',140,400-(1-k)*560,800,150,K)); if(a>.95*b){ c.save(); c.globalAlpha=k2; jp(c,'バスケのシュートを、記録しよう。',540,1360+(1-k2)*40,58,K,'center'); c.restore(); } } }

/* ---------- 並び ---------- */
const SC=[['open',T_OPEN,sOpen],['one',T_ONE,sOne],['sum',T_SUM,sSum],['road',T_ROAD,sRoad],['end',T_END,sEnd]].map(x=>[x[1]*b,x[2],x[0]]);
// 画面が揺れる強い拍 [拍, 強さ]
const HIT=[[.5,.03],[1,.03],[1.5,.03],[2,.04],[T_SUM,.06],[T_HIT,.035],[T_NEXT,.045],[T_LAND,.04]];
function draw(c,t){ t=clamp(t,0,LEN-.001); let i=SC.length-1; while(i&&t<SC[i][0]-1e-6)i--; let s=1,r=0; for(const h of HIT){ const d=t-h[0]*b; if(d>=0&&d<.6){ const e=Math.exp(-d*11); s+=h[1]*e; r+=h[1]*.16*e*Math.sin(d*46+.6); } }
  c.save(); if(s>1.0005){ c.translate(540,960); c.rotate(r); c.scale(s+Math.abs(r)*1.8,s+Math.abs(r)*1.8); c.translate(-540,-960); } SC[i][1](c,Math.max(0,t-SC[i][0])); c.restore(); }
async function init(){ MC={}; const mk=(n,o,rot)=>{const s=mkc(n,n);ball(s.getContext('2d'),n/2,n/2,n/2-.5,rot||0,1,o);return s;}, turn=(k,n,o)=>Array.from({length:k},(_,i)=>mk(n,o,i/k*TAU)); SV=[turn(12,96),turn(8,48,{lw:.055,soft:.34}),turn(32,180)]; SPR=[mk(320),mk(48,{lw:.055,soft:.34})]; SPRY=mk(48,{lw:.055,soft:.35,fill:Y,shade:Y}); buildDots();
  // 貼り付ける絵は、描くのが速い形に変えておく(できない端末ではそのまま使う)
  const im=async x=>{ try{ return await createImageBitmap(x); }catch(e){ return x; } };
  [IMO,IMY,SPR[0]]=await Promise.all([IMO,IMY,SPR[0]].map(x=>x&&im(x))); SV=await Promise.all(SV.map(v=>Promise.all(v.map(im)))); }

/* ---------- 音: 楽器はすべてその場で合成 ---------- */
const BUF={};
function drums(ctx){ const sr=ctx.sampleRate; if(BUF[sr])return BUF[sr]; let sd=9137; const rn=()=>{sd=(sd*16807)%2147483647;return sd/1073741823.5-1;};
  const mk=(d,f)=>{ const n=Math.floor(sr*d),B0=ctx.createBuffer(1,n,sr),x=B0.getChannelData(0),st={}; for(let i=0;i<n;i++)x[i]=f(i/sr,st); const e=Math.min(n,Math.floor(sr*.006)); for(let i=0;i<e;i++)x[n-1-i]*=i/e; return B0; };
  const ph=(st,k,f)=>(st[k]=(st[k]||0)+f/sr,Math.sin(TAU*st[k])), hp=(st,k,v,a)=>{const o=a*((st[k+'y']||0)+v-(st[k+'x']||0));st[k+'x']=v;st[k+'y']=o;return o;}, lp=(st,k,v,a)=>st[k]=(st[k]||0)+a*(v-(st[k]||0));
  const metal=(t)=>{let s=0;for(const f of[3170,4210,5430,6790,8210,9630])s+=Math.sin(TAU*f*t)>0?1:-1;return s/6;};
  return BUF[sr]={
    kick:mk(.42,(t,s)=>Math.tanh(1.9*ph(s,'p',47+190*Math.exp(-t*42)+30*Math.exp(-t*9))*Math.exp(-t*8.5))*.95+rn()*.35*Math.exp(-t*420)),
    snare:mk(.3,(t,s)=>Math.tanh(1.5*((ph(s,'a',188+60*Math.exp(-t*60))*.75+ph(s,'b',331)*.35)*Math.exp(-t*24)+hp(s,'h',rn(),.86)*.95*Math.exp(-t*17)))),
    clap:mk(.34,(t,s)=>{const g=t<.032?Math.exp(-((t%.0105))*230):Math.exp(-(t-.032)*17);return lp(s,'l',hp(s,'h',rn(),.8),.55)*1.5*g;}),
    hat:mk(.07,(t,s)=>hp(s,'h',hp(s,'g',metal(t)*.6+rn()*.7,.7),.7)*Math.exp(-t*85)*1.3),
    ohat:mk(.3,(t,s)=>hp(s,'h',hp(s,'g',metal(t)*.6+rn()*.7,.7),.7)*Math.exp(-t*13)*1.1),
    crash:mk(2.2,(t,s)=>hp(s,'h',metal(t*.83)*.4+rn()*.8,.6)*(Math.exp(-t*2.6)*.8+Math.exp(-t*22)*.5)),
    boom:mk(1.1,(t,s)=>Math.tanh(2.6*ph(s,'p',36+120*Math.exp(-t*20))*Math.exp(-t*3.6))*.9+lp(s,'l',rn(),.09)*2.2*Math.exp(-t*13)),
    // 体育館の床をたたくボール: 低い胴鳴り+ゴムの張り+床の短い打音
    ball:mk(.38,(t,s)=>Math.tanh(1.5*(ph(s,'p',84+66*Math.exp(-t*48))*Math.exp(-t*17)+ph(s,'q',212+24*Math.exp(-t*30))*.42*Math.exp(-t*26)+ph(s,'r',476)*.24*Math.exp(-t*30)+lp(s,'l',rn(),.3)*.9*Math.exp(-t*150)))),
    net:mk(.5,(t,s)=>{const e=Math.min(1,t/.03)*Math.exp(-t*9)*(1+.5*Math.sin(t*150)*Math.exp(-t*7));return hp(s,'h',lp(s,'l',rn(),lerp(.6,.25,Math.min(1,t*4))),.75)*e*2;}),
    tick:mk(.05,(t,s)=>(ph(s,'p',1850)*.6+ph(s,'q',2760)*.4)*Math.exp(-t*120)+rn()*.25*Math.exp(-t*500)),
    tom:mk(.4,(t,s)=>Math.tanh(1.6*ph(s,'p',92+90*Math.exp(-t*22))*Math.exp(-t*9))),
    noise:mk(2,()=>rn()) }; }
function synth(ctx,dest){ const S=drums(ctx), G=v=>{const g=ctx.createGain();g.gain.value=v;return g;}, F=(type,f,q)=>{const x=ctx.createBiquadFilter();x.type=type;x.frequency.value=f;x.Q.value=q==null?.7:q;return x;};
  const master=G(.4), comp=ctx.createDynamicsCompressor(), clip=ctx.createWaveShaper(); comp.threshold.value=-13;comp.knee.value=8;comp.ratio.value=3.5;comp.attack.value=.006;comp.release.value=.14;
  const cu=new Float32Array(2049); for(let i=0;i<2049;i++){const x=(i-1024)/1024*1.0;cu[i]=Math.tanh(x*1.35)*.93/Math.tanh(1.35);} clip.curve=cu; const post=G(.92);
  const dry=G(1), duck=G(1), rev=G(1), del=G(1); dry.connect(master); duck.connect(master); const lo=F('lowshelf',130),hs=F('highshelf',2400),hpf=F('highpass',32); lo.gain.value=-3.5; hs.gain.value=4.5; master.connect(hpf); hpf.connect(lo); lo.connect(hs); hs.connect(comp); comp.connect(clip); clip.connect(post); post.connect(dest);
  // 体育館の響き
  const sr=ctx.sampleRate,n=Math.floor(sr*1.25),ir=ctx.createBuffer(1,n,sr); let sd=4711; { const x=ir.getChannelData(0); let l=0; for(let i=0;i<n;i++){ sd=(sd*16807)%2147483647; const t=i/sr; l+=(.5-.32*Math.min(1,t))*((sd/1073741823.5-1)-l); x[i]=l*Math.exp(-t*4.2)*Math.min(1,t/.008); } }
  const cv=ctx.createConvolver(); cv.buffer=ir; const rl=F('highpass',220); rl.channelCount=1; rl.channelCountMode='explicit'; rev.connect(rl); rl.connect(cv); const rw=G(.85); const wide=ctx.createChannelMerger(2),rd=ctx.createDelay(.1); rd.delayTime.value=.021; cv.connect(wide,0,0); cv.connect(rd); rd.connect(wide,0,1); wide.connect(rw); rw.connect(master);
  const d1=ctx.createDelay(1),fb=G(.34),df=F('lowpass',3200),dw=G(.5); d1.delayTime.value=b*.75; del.connect(d1); d1.connect(df); df.connect(fb); fb.connect(d1); df.connect(dw); dw.connect(duck);
  const hz=m=>440*Math.pow(2,(m-69)/12);
  const hit=(name,t,v,rate,pan,rv,out)=>{ const s=ctx.createBufferSource(),g=G(v); s.buffer=S[name]; if(rate)s.playbackRate.value=rate; s.connect(g); let o=g; if(pan&&ctx.createStereoPanner){const p=ctx.createStereoPanner();p.pan.value=pan;g.connect(p);o=p;} o.connect(out||dry); if(rv){const r=G(rv);g.connect(r);r.connect(rev);} s.start(t); };
  const env=(t,a,pk,hold,rel,out)=>{ const g=ctx.createGain(),x=g.gain; x.setValueAtTime(.0001,t); x.linearRampToValueAtTime(pk,t+a); x.setValueAtTime(pk,t+a+hold); x.exponentialRampToValueAtTime(.0001,t+a+hold+rel); g.connect(out||duck); return g; };
  const osc=(type,f,t,d,out,det)=>{ const o=ctx.createOscillator(); o.type=type; o.frequency.setValueAtTime(f,t); if(det)o.detune.value=det; o.connect(out); o.start(t); o.stop(t+d+.04); return o; };
  const nz=(t,d,f,out)=>{ const s=ctx.createBufferSource(); s.buffer=S.noise; s.loop=true; s.connect(f); f.connect(out); s.start(t,(t*3.7)%1); s.stop(t+d+.05); };
  const pump=(t,a)=>{ duck.gain.setTargetAtTime(1-a,t,.004); duck.gain.setTargetAtTime(1,t+.055,.075); };
  const send=(g,o,v)=>{const x=G(v);g.connect(x);x.connect(o);};
  const I={
    kick(t,m,d,v){ hit('kick',t,.74*v); pump(t,.6*Math.min(1,v)); },
    snare(t,m,d,v){ hit('snare',t,.8*v,m||1,0,.2*v); }, clap(t,m,d,v){ hit('clap',t,.8*v,1,.08,.24*v); },
    hat(t,m,d,v){ hit('hat',t,.5*v,1,.28); }, ohat(t,m,d,v){ hit('ohat',t,.4*v,1,-.24); }, crash(t,m,d,v){ hit('crash',t,.5*v,1,.1,.1*v); },
    boom(t,m,d,v){ hit('boom',t,.6*v,1,0,.3*v); pump(t,.7); }, ball(t,m,d,v){ hit('ball',t,.95*v,m||1,0,.2*v); }, gym(t,m,d,v){ hit('ball',t,.95*v,m||1,0,.8*v); },
    net(t,m,d,v){ hit('net',t,.75*v,1,0,.45*v); }, tick(t,m,d,v){ hit('tick',t,.4*v,m||1,((t*7.3)%1)-.5,.05); }, tom(t,m,d,v){ hit('tom',t,.7*v,m||1,((m||1)-1)*.6,.15*v); },
    bass(t,m,d,v){ const g=env(t,.005,.24*v,Math.max(.01,d-.05),.06),f=F('lowpass',500,3); f.frequency.setValueAtTime(3200,t); f.frequency.exponentialRampToValueAtTime(620,t+.2); f.connect(g); osc('sawtooth',hz(m),t,d+.1,f); osc('square',hz(m),t,d+.1,f,7); const s=G(.6); s.connect(g); osc('sine',hz(m-12<28?m:m-12),t,d+.1,s); },
    sub(t,m,d,v){ const g=env(t,.004,.4*v,d*.55,d*.45,dry); const o=osc('sine',hz(m)*1.9,t,d+.1,g); o.frequency.exponentialRampToValueAtTime(hz(m),t+.05); const g2=env(t,.004,.12*v,d*.4,d*.4,dry),f=F('lowpass',1100); f.connect(g2); osc('sawtooth',hz(m),t,d+.1,f); },
    stab(t,ns,d,v){ const g=env(t,.004,.15*v,Math.max(.01,d-.06),.12),f=F('lowpass',900,1.2); f.frequency.setValueAtTime(5200,t); f.frequency.exponentialRampToValueAtTime(1100,t+Math.max(.15,d)); f.connect(g); send(g,rev,.28); ns.forEach(m=>{osc('sawtooth',hz(m),t,d+.2,f,-9);osc('sawtooth',hz(m),t,d+.2,f,9);}); },
    pad(t,ns,d,v){ const g=ctx.createGain(),f=F('lowpass',700,.6); g.gain.setValueAtTime(.0001,t); g.gain.linearRampToValueAtTime(.075*v,t+Math.min(.5,d*.35)); g.gain.setValueAtTime(.075*v,t+d*.8); g.gain.linearRampToValueAtTime(.0001,t+d+.25); f.frequency.setValueAtTime(600,t); f.frequency.linearRampToValueAtTime(1900,t+d); f.connect(g); g.connect(duck); send(g,rev,.5); ns.forEach(m=>{osc('sawtooth',hz(m),t,d+.3,f,-7);osc('sawtooth',hz(m),t,d+.3,f,8);}); },
    pluck(t,m,d,v){ const g=env(t,.003,.17*v,.01,d+.1),f=F('lowpass',3400); f.connect(g); send(g,del,.5); osc('triangle',hz(m),t,d+.2,f); osc('sawtooth',hz(m),t,d+.2,f,5); },
    lead(t,m,d,v){ const g=env(t,.006,.21*v,Math.max(.02,d-.03),.1),f=F('lowpass',4200,.9); f.connect(g); send(g,del,.42); send(g,rev,.2); osc('sawtooth',hz(m),t,d+.15,f,-8); osc('sawtooth',hz(m),t,d+.15,f,8); const h=G(.7); h.connect(f); osc('square',hz(m-12),t,d+.15,h); },
    bell(t,m,d,v){ const g=env(t,.002,.2*v,.01,d); send(g,rev,.6); send(g,del,.3); osc('sine',hz(m),t,d+.1,g); const h=env(t,.002,.05*v,.01,d*.4); osc('sine',hz(m)*2.76,t,d*.5,h); },
    rise(t,m,d,v){ const g=ctx.createGain(),f=F('bandpass',400,1.4); g.gain.setValueAtTime(.0001,t); g.gain.exponentialRampToValueAtTime(.34*v,t+d*.97); g.gain.linearRampToValueAtTime(.0001,t+d); f.frequency.setValueAtTime(350,t); f.frequency.exponentialRampToValueAtTime(7600,t+d); g.connect(dry); send(g,rev,.2); nz(t,d,f,g); },
    tone(t,m,d,v){ const g=ctx.createGain(),f=F('lowpass',2600); g.gain.setValueAtTime(.0001,t); g.gain.linearRampToValueAtTime(.075*v,t+d*.9); g.gain.linearRampToValueAtTime(.0001,t+d); f.connect(g); g.connect(duck); [0,7].forEach(k=>{const o=osc('sawtooth',hz(m+k),t,d,f,k); o.frequency.exponentialRampToValueAtTime(hz(m+k+12),t+d);}); },
    whoosh(t,m,d,v){ const g=ctx.createGain(),f=F('bandpass',500,1); g.gain.setValueAtTime(.0001,t); g.gain.linearRampToValueAtTime(.36*v,t+d*.6); g.gain.linearRampToValueAtTime(.0001,t+d); f.frequency.setValueAtTime(420,t); f.frequency.exponentialRampToValueAtTime(m||4600,t+d*.8); g.connect(dry); nz(t,d,f,g); },
    pop(t,m,d,v){ const g=env(t,.003,.3*v,.01,.09,dry); const o=osc('sine',hz(m||72),t,.14,g); o.frequency.exponentialRampToValueAtTime(hz((m||72)+12),t+.07); send(g,rev,.15); }
  };
  return {play(e,w){ const f=I[e[1]]; if(f)f(Math.max(w,ctx.currentTime),e[2],e[3],e[4]); },master}; }
/* ---------- 楽譜: k拍目から数えて、x拍目に鳴らす ---------- */
const SCORE=(()=>{ const s=[], p=(k,x,i,m=0,d=.2,v=1)=>s.push([+((k+x)*b).toFixed(4),i,m,d,v]);
  const CH={Fm:[53,56,60,65],Db:[53,56,61,65],Ab:[51,56,60,63],Eb:[51,55,58,63]}, RT={Fm:41,Db:37,Ab:44,Eb:39};
  const HOOK=[[[0,77,.6],[.75,75,.5],[1.5,72,.45],[2,75,.6],[2.75,72,.5],[3.5,68,.45]],[[0,73,.6],[.75,72,.5],[1.5,68,.4],[2,70,.8],[3,72,.7]],[[0,75,.6],[.75,72,.5],[1.5,75,.45],[2,80,.8],[3,79,.7]],[[0,75,.6],[.75,70,.5],[1.5,75,.45],[2,77,.5],[2.75,79,.5],[3.5,82,.45]]];
  const hook=(k,i,v=1)=>HOOK[i].forEach(n=>p(k,n[0],'lead',n[1],n[2]*b,v));
  const four=(k,c,o={})=>{ const n=o.n||4,f=(x,...a)=>{if(x<n)p(k,x,...a);}; for(let i=0;i<n;i++)f(i,'kick',0,.2,1); [1,3].forEach(x=>{f(x,'clap',0,.1,1);f(x,'snare',0,.1,.8);}); for(let i=0;i<n;i++)f(i+.5,'ohat',0,.2,.9); for(let i=0;i<n*2;i++){f(i/2+.25,'hat',0,.05,.5);f(i/2,'bass',RT[c]+(i%2?12:0),b*.42,1);} [[0,.6],[.75,.3],[1.5,.5],[2.5,.3],[3.25,.3]].forEach(x=>f(x[0],'stab',CH[c],x[1]*b,o.st||.85)); for(let i=0;i<n*4;i++)f(i/4,'pluck',CH[c][[0,2,3,1,2,3,1,2][i%8]]+12,.16,.42*(i%4?.7:1)); };
  // 2026: 半拍ずつ4つ
  p(0,0,'whoosh',900,.5*b,1); p(0,0,'boom',0,1,.8); [0,1,2,3].forEach(i=>{ const x=.5+i/2; p(0,x,'ball',[1,1.06,.94,1.16][i],.3,1); p(0,x,'kick',0,.2,.9); p(0,x,'stab',[[53,60,65],[53,60,68],[56,63,70],[60,65,72]][i],.17,1); p(0,x,'bass',[41,41,44,48][i],.17,1); });
  p(2,0,'crash',0,1,.7); p(2,.15,'whoosh',5200,.35,.7); [0,1,2].forEach(i=>p(2,.35+i*.28,'pop',65+i*5,.1,.6)); [1,1.5,2].forEach((x,i)=>p(2,x,'ball',1+i*.06,.3,.7)); p(2,1,'bass',41,.2,.9); p(2,1.75,'bass',41,.12,.7); p(2,2,'bass',44,.2,.9); p(2,1.5,'clap',0,.1,.8); p(2,2.5,'clap',0,.1,.8); for(let i=0;i<8;i++)p(2,1+i/4,'hat',0,.05,i%2?.4:.8); p(2,2,'stab',CH.Ab,.2,.7); p(2,2.45,'whoosh',5200,.5*b,.8);
  // ボール1個 → 引いていく
  [0,1,2].forEach(i=>p(5,i,'gym',1,.4,1)); p(5,0,'pad',[49,56,61,65],2.5*b,1.1); p(5,.05,'bell',77,1.2,.4); p(5,.4,'bell',80,1.2,.4); p(5,2.4,'pad',[51,58,63,67],2.5*b,1.5); [0,1,2,3,4].forEach(i=>p(7,.3+i*.22,'pop',65+i*3,.1,.7)); for(let i=0;i<12;i++)p(7,i/4,'pluck',[61,65,68,73,75][i%5]+(i>5?12:0),.12,.5+i*.05); for(let i=0;i<14;i++)p(7,i<4?i/4:1+(i-4)*.2,'snare',1+i*.03,.1,.2+i*.05); [0,.5,1,1.5,2,2.25,2.5].forEach((x,i)=>p(7,x,'kick',0,.2,.6+i*.05)); p(7,-.3,'rise',0,3.25*b,1.3); p(7,0,'tone',49,2.95*b,1.4);
  // 本数。けたが跳ねる半拍ごとに、木琴のような音
  p(10,0,'boom',0,1,1.4); p(10,0,'crash',0,1,1.1); p(10,0,'sub',29,b*1.8,.9); four(10,'Fm'); hook(10,0); four(14,'Db'); hook(14,1,.9); { const n=FEW?4:TS.replace(/,/g,'').length; for(let i=0;i<9;i++){ const j=i%(n+1); if(j<n)p(10,.5+i/2+.05,'pop',[72,75,77,80,84][j],.1,.75); } } p(14,.9,'whoosh',700,1.15*b,1);
  // 1列に並べて走る → 最後の1個で止まる
  p(16,0,'boom',0,1,.8); p(16,0,'crash',0,1,.6); p(16,.8,'whoosh',6500,1.8*b,.9); four(18,'Ab'); hook(18,2); for(let i=0;i<14;i++)p(16,1.4+i*.3,'tick',.8+i*.06,.05,.55); p(16,1.5,'rise',0,4.4*b,.9); for(let i=0;i<8;i++)p(20,1+i/8,'snare',1+i*.03,.1,.2+i*.08);
  p(22,0,'ball',1,.3,1.2); p(22,0,'boom',0,1,1.2); p(22,0,'crash',0,1,.8); p(22,0,'stab',CH.Eb.concat(70,75),.8*b,1.1); [87,91,94].forEach((m,i)=>p(22,i*.25,'bell',m,1,.7)); p(22,.8,'ball',1.08,.3,.6); p(22,1.6,'ball',1.12,.3,.35); [1,3].forEach(x=>p(22,x,'clap',0,.1,.9)); [0,1,2,3].forEach(x=>p(22,x,'kick',0,.2,.9)); for(let i=0;i<8;i++)p(22,i/2,'bass',39+(i%2?12:0),b*.42,.9); for(let i=0;i<7;i++)p(22,.5+i/2,'hat',0,.05,.7); [[1.5,75],[2,77],[2.75,79],[3.25,82]].forEach(n=>p(22,n[0],'lead',n[1],.42*b,.85)); p(22,3.45,'whoosh',5600,.55*b,1);
  // 2027 → ロゴ
  p(26,0,'ball',1,.3,1.2); p(26,0,'boom',0,1,1.2); p(26,0,'crash',0,1,.9); four(26,'Db',{n:2,st:.8}); [[0,77],[.75,80],[1.5,82]].forEach(n=>p(26,n[0],'lead',n[1],.5*b,1)); p(28,0,'kick',0,.2,1); p(28,.1,'whoosh',5200,.5,.9); p(28,0,'pad',[51,58,63,67,70],2*b,1.6); p(28,0,'sub',27,b*1.7,.9); [68,70,72,75,77,79].forEach((m,i)=>{ const x=.6+i*.2; p(28,x,'pop',m,.1,.6); p(28,x,'stab',[m-12,m-5,m],.09,.8); p(28,x,'pluck',m+12,.2,.8); }); for(let i=0;i<8;i++)p(28,1+i/8,'snare',1+i*.02,.1,.2+i*.07); p(28,.3,'rise',0,1.65*b,1);
  p(30,0,'net',0,.5,1.2); p(30,0,'ball',1,.3,1.2); p(30,0,'boom',0,1,1.3); p(30,0,'crash',0,1,1); p(30,0,'sub',29,b*3,1); p(30,0,'stab',[41,53,57,60,65,69,72],b*2.2,1.25); p(30,0,'pad',[53,57,60,65,69],b*4.1,1.5); [77,81,84,89].forEach((m,i)=>p(30,i/4,'bell',m,1.5,.7)); p(30,1,'pop',77,.1,.5); for(let i=0;i<8;i++)p(30,2.25+.5+i*.125-2,'tick',.9+i*.08,.05,.35); [77,81,84].forEach((m,i)=>p(30,2.75+i*.25,'bell',m,1.1,.3));
  return s.sort((a,z)=>a[0]-z[0]); })();
return {len:LEN,fonts:['400 40px "Anton"','400 40px "Dela Gothic One"'],init,draw,score:SCORE,synth,parts:SC.map(x=>[x[2],x[0]])};
};
