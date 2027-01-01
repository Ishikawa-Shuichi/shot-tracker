/* 1年のふりかえり動画。makeShotFilm(記録, {name, share}) で、その人の動画を1本組み立てる。
   記録に合わせて場面の数・長さ・曲が変わる。share=true は共有用の短い版(本数と距離だけ。場所・確率は入れない) */
window.makeShotFilm = (data, opt) => {
'use strict'; opt = opt || {};
/* 文字の箱が伸び縮みし、1つのボールが最初から最後まで弾んでいく。
   136BPM・4拍子・36小節。絵の切り替えも音も、同じ拍(b)と小節(B)から時刻を決める */
const W=1080,H=1920,Y='#FFD400',K='#0B0C0F',O='#FF5A1F',P='#F4F5F7',YD='#E9B900',TAU=Math.PI*2;
const b=60/136,B=b*4,at=(bar,beat=0)=>bar*B+beat*b;
/* ---------- 記録から、使う数字を取り出す ---------- */
const NAME=(opt.name||'わたし')+'の', YEAR=String(data.year), NEXT=String(data.year+1), TOTAL=data.total, DAYN=data.days.length, STREAK=data.bestStreak||0;
const BEST=data.days.reduce((a,x)=>!a||x.attempts>a.attempts?x:a,null), BN=BEST?BEST.attempts:0, md=d=>[+d.slice(5,7)+'月',+d.slice(8,10)+'日'];
const FAV=data.favorite, LV=data.level||0, MS=data.months.map((v,i)=>[i+1,v]).filter(m=>m[1]>0), MN=MS.length, MX=Math.max(1,...MS.map(m=>m[1]));
const MSL=MN>6?.5:1, MBAR=Math.ceil(MN*MSL), ML=MSL*B, EVERY=MN>1&&MS[MN-1][0]===12&&MS[MN-1][0]-MS[0][0]===MN-1; // 7か月以上は、1か月を半小節で進める
const METERS=TOTAL*.245, FAR=METERS>=1000, DV=FAR?METERS/1000:METERS, DS=v=>FAR||METERS<100?v.toFixed(1):comma(v); // 7号球の直径24.5cm
// アプリのコート図(0-100)の位置を、本物のコートのメートルに直す
const PLACE={'左コーナー':[4,10],'左ウイング':[11,37],'左スロット':[36,59],'トップ':[51,66],'右スロット':[65,59],'右ウイング':[88,39],'右コーナー':[97,12],'フリースロー':[50,42]};
const toM=(x,y)=>[Math.max(.4,Math.min(14.6,x*.15)),Math.max(.6,Math.min(13,y*.1275+.3))];
const FS0=data.first&&data.first.spot||'', FP=PLACE[FS0]?toM(...PLACE[FS0]):null, CORNER=FS0==='右コーナー'?1:FS0==='左コーナー'?-1:0;
const HOLD=opt.share?1:2, RB=opt.share?2:2.5; // 合計の場面の後半 / 1列の場面の小節数
const N='"Anton"',D='"Dela Gothic One"';

/* ---------- 動きの道具 ---------- */
const clamp=(x,a=0,z=1)=>x<a?a:x>z?z:x, lerp=(a,z,k)=>a+(z-a)*k, seg=(t,a,z)=>clamp((t-a)/(z-a));
const outC=x=>1-Math.pow(1-clamp(x),3), outE=x=>(x=clamp(x))>=1?1:1-Math.pow(2,-10*x), inC=x=>Math.pow(clamp(x),3), inQ=x=>Math.pow(clamp(x),2);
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
const fitM=(c,s,x,y,w,h,col)=>{const k=tall(s,h,w);fit(c,s,x,y+(h-k)/2,w,k,col);};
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
let SPR=[],SPRY=null,SPRB=null;
let SV=null; // 小さい玉は、向きの違う絵から選んで貼るだけ(軽い)
function spr(c,x,y,r,rot){ if(r<=92){ const S=r>40?SV[2]:r>13?SV[0]:SV[1],v=S[Math.round((rot||0)/TAU*S.length+S.length*20)%S.length]; c.drawImage(v,x-r,y-r,r*2,r*2); return; } c.save();c.translate(x,y);c.rotate(rot||0);c.drawImage(SPR[0],-r,-r,r*2,r*2);c.restore(); }
function ring(c,x,y,u,r0,r1,col,lw=26){ if(u<=0||u>=1)return; c.strokeStyle=col; c.lineWidth=lw*(1-u); c.beginPath(); c.arc(x,y,lerp(r0,r1,outC(u)),0,TAU); c.stroke(); }

/* ---------- 場面1: 2026 ---------- */
const DG=[...YEAR],ND=[...NEXT],GC=[[Y,K],[P,K],[O,K],[K,Y]];
// 2×2 の箱から、横1列の箱へ
function grid(c,m,y1,h1,fn){ for(let i=0;i<4;i++){ const x=lerp((i%2)*540,i*270,m),y=lerp((i>>1)*960,y1,m),w=lerp(540,270,m),h=lerp(960,h1,m); fn(i,x,y,w,h); } }
function sOpen(c,u){ box(c,0,0,W,H,K); const m=io((u-4*b)/(.8*b)), hold=u>5*b;
  grid(c,m,560,820,(i,x,y,w,h)=>{ const a=u-i*b+.03; if(a<.03)return; const cx=x+w/2,cy=y+h/2,g=outC(a/.3)*760, sq=lerp(.45,1,spring(a,2.6,9)), wob=hold?1-.055*kickAt(u+(i%2)*b*.5,7):1;
    cell(c,x,y,w,h,null,()=>{ if(g<719){c.fillStyle=GC[i][0];c.beginPath();c.arc(cx,cy,g+40,0,TAU);c.fill();}else box(c,x,y,w,h,GC[i][0]); const hh=(h-80)*sq*wob; num(c,DG[i],x+lerp(44,26,m),y+h-40-hh,w-lerp(88,52,m),hh,GC[i][1]); });
    if(m<.02)ring(c,cx,cy,a/.4,90,520,i===3?Y:K,34); });
  // 上と下の言葉
  const q=u-4.5*b; if(q>0){ const k=outE(q/.4); cell(c,0,0,W,560,null,()=>fitM(c,NAME,44,84+(1-k)*520,992,400,Y)); }
  const q2=u-5*b; if(q2>0){ const k=outE(q2/.4),k2=outE((q2-.1)/.4); cell(c,0,1380,W,540,null,()=>{ fit(c,'1年ぶんの',44,1440+(1-k)*500,992,190,P); fit(c,'シュート',44,1674+(1-k2)*420,810,190,P); }); }
  // ボール: 4つの箱を順に突いて、最後は「。」になる
  const pt=i=>i<4?[(i%2)*540+270,(i>>1)*960+480]:[958,1786]; const n=Math.min(4,Math.floor(u/b+1e-6)),f=u/b-n;
  if(n<4){ const p=pt(n),q=pt(n+1),hgt=4*f*(1-f),last=n===3; const x=lerp(p[0],q[0],f),y=lerp(p[1],q[1],f)-hgt*120,r=lerp(150,last?lerp(150,74,f):150,1)+hgt*170, s=f<.12&&u>.001?lerp(.7,1,f/.12):1; ball(c,x,y,r,u*5,n===0&&f<.12?1:s); }
  else { const a=u-4*b,p=pt(4),j=Math.abs(Math.sin(a/b*Math.PI)); const hop=hold?0:Math.sin(clamp(a/b)*Math.PI)*150; ball(c,p[0],p[1]-hop-(hold?j*46*Math.exp(-1.1*(a-b)):0),74,.5+a*1.2,a<.06?.7:1); ring(c,p[0],p[1],a/.35,70,260,Y,20); }
}

/* ---------- 場面2: はじまりは7月25日、右コーナー ---------- */
function court(c,lw,col){ c.strokeStyle=col; c.lineWidth=lw; c.lineJoin='miter'; c.beginPath(); c.rect(0,0,15,14); c.moveTo(.9,0);c.lineTo(.9,2.99); c.arc(7.5,1.575,6.75,Math.PI-.2113,.2113,true); c.lineTo(14.1,0); c.rect(5.05,0,4.9,5.8); c.moveTo(9.3,5.8); c.arc(7.5,5.8,1.8,0,Math.PI); c.moveTo(6.6,1.2);c.lineTo(8.4,1.2); c.moveTo(7.73,1.575);c.arc(7.5,1.575,.23,0,TAU); c.moveTo(9.3,14);c.arc(7.5,14,1.8,0,Math.PI,true); c.stroke(); }
function sStart(c,u){ box(c,0,0,W,H,K); const z=io((u-1.4*b)/(.75*b)), split=outE((u-2*b)/.35), split2=outE((u-4*b)/.35);
  const top=lerp(H,920,split), tx=FP?clamp(FP[0],1.45,13.55):7.5,ty=FP?(CORNER?1.75:FP[1]-.9):3.4, s=lerp(66,CORNER?235:FP?200:120,z), fx=lerp(7.5,tx,z),fy=lerp(9.2,ty,z), sx=lerp(540,540+50*CORNER,z),sy=lerp(1010,470,z), rot=lerp(0,FP?(tx>8?-.13:tx<7?.13:.05):0,z), bx=FP?(CORNER?7.5+7*CORNER:FP[0]):7.5,byy=FP?(CORNER?1.6:FP[1]):5.8;
  let bp=[540,470]; cell(c,0,0,W,top,K,()=>{ c.save(); c.translate(sx,sy); c.rotate(rot+Math.sin(u*.9)*.012*z); c.scale(s,s); c.translate(-fx,-fy); const g=outE((u-2*b)/.4); if(g>0&&FP&&!CORNER){ c.fillStyle=Y; c.beginPath(); c.arc(bx,byy,1.25*g,0,TAU); c.fill(); } court(c,lerp(.11,.075,z),P); // 最初に打った場所の地面だけ塗る
      if(g>0&&CORNER){ c.fillStyle=Y; c.fillRect(CORNER>0?14.14:.08,.04,.78,2.95*g); } c.restore();
    if(z<1)fit(c,'はじまりは',44,1440+z*600,992,230,Y);
    const dr=u/b, hop=Math.abs(Math.sin(dr*Math.PI)); // 拍ごとにドリブル
    const co=(X,Yy)=>{const dx=(X-fx)*s,dy=(Yy-fy)*s,q=Math.cos(rot),w=Math.sin(rot);return[sx+dx*q-dy*w,sy+dx*w+dy*q];}; bp=co(lerp(7.5,bx,io((u-.9*b)/(1.1*b))),lerp(11,byy,io((u-.9*b)/(1.1*b))));
    if(u<6.9*b){ const r=lerp(42,92,z); ring(c,bp[0],bp[1],((dr%1)*b)/.4,r*.8,r*2.6,O,16); ball(c,bp[0],bp[1]-hop*r*.5,r*(1+hop*.35),u*2,1); } });
  if(split>0)cell(c,0,top,W,H-top,Y,()=>fit(c,md(data.first.date).join(''),44,top+56,992,Math.max(2,(lerp(H,1450,split2)-920-112)),K));
  if(split2>0){ const y=lerp(H,1450,split2); cell(c,0,y,W,H-y,O,()=>fitM(c,FS0||'ここから。',44,y+60,992,350,K)); }
  // シュート: ボールがカメラへ飛んできて、画面をおおう
  const f=(u-6.9*b)/(1.1*b); if(f>0){ const e=inC(f); ball(c,lerp(clamp(bp[0],100,980),540,f),lerp(bp[1],900,f)-Math.sin(f*Math.PI)*160,lerp(92,1700,e),u*2,1,{lw:.05}); }
}

/* ---------- 場面3: 月ごと。数字の高さ=本数 ---------- */
const MO=MS.map((m,i)=>[m[0],m[1],[P,O,Y,P,Y,O,P,Y,O,P,O,Y][i]]),MK=1500/MX,MK2=1150/MX, colH=v=>Math.max(MN>6?80:90,v*MK2), LABH=Math.min((W/MN-28)*.62,100);
function sMonths(c,u){ box(c,0,0,W,H,K); const m=Math.min(MN-1,Math.floor(u/ML+1e-6)),a=u-m*ML, ov=u-MBAR*B, q=io(ov/(.9*b)), SL=Math.min(26,130/Math.max(1,MN-1)), J=Math.min(1.5,6/MN)*b;
  const wAt=(i,f)=>i<f?SL:i===f?W-SL*f:0, op=m===0?1:outE(a/.42);
  let x=0; const end=seg(u,at(MBAR+1.55),at(MBAR+2)), all=inC(end);
  for(let i=0;i<MN;i++){ let w=m===0?wAt(i,0):lerp(wAt(i,m-1),wAt(i,m),op); w=lerp(w,W/MN,q); if(w<=0.5){x+=w;continue;}
    const v=MO[i][1],col=MO[i][2]; const big=x=>Math.max(210,x*MK); let full=big(v), a0=u-i*ML; const prev=i?big(MO[i-1][1]):0; let h=i<=m?lerp(prev,full,i===m?spring(a0-.05,1.7,6.5):1):prev;
    if(ov>0){ h=lerp(h,colH(v),q); const ld=ov-(i+1)*J; if(ld>0)h*=1-.05*Math.exp(-8*ld)*Math.cos(ld*22); } else if(i===m)h*=1+.025*kickAt(a,8)*(a>b?1:0);
    h=lerp(h,H+20,all); const top=H-h, n=i===m&&ov<0?Math.min(v,lerp(i?MO[i-1][1]:0,v,outC(a0/.5))):v, pad=lerp(Math.min(34,w*.12),Math.min(14,w*.09),q);
    cell(c,x,0,w+1,H,null,()=>{ box(c,x,top,w+1,h+40,col);
      const nh=h-pad*2-lerp(26,14,q), nw=w-pad*2; const s=comma(n); 
      const uq=i<m?1-op:1-clamp(q*2), hw=Math.min(150,nw*.16)*uq, uh=Math.min(150,nh); if(MN<=6||q<.5)num(c,s,x+pad,top+pad+10,nw-hw-26*uq,nh*(MN>6?1-q*2:1),K,w>400?(col===P?O:P):K); else { const tw=Math.min(w*.62,(h-24)/(s.length*.5)),L=tw*s.length*.5*(q*2-1); c.save(); c.translate(x+w/2,top+16); c.rotate(Math.PI/2); num(c,s,0,-tw/2,L,tw,K); c.restore(); } if(hw>8)fit(c,'本',x+w-pad-hw,top+pad+10+nh-uh,hw,uh,K);
      const lab=MO[i][0]+'月', lw=w-pad*2, fullH=Math.max(4,top-92), nat=lw*.62, lh=lerp(fullH,Math.min(nat,100,fullH),q); fit(c,lab,x+pad,top-lerp(42,20,q)-lh,lw,lh,col); });
    x+=w; }
  if(ov>0){ const k=outE((ov-b*.9)/.4)*(1-inC(end*2)); if(k>0)cell(c,0,60,W,470,null,()=>{ const w1=EVERY?MO[0][0]+'月から、':'シュートを',w2=EVERY?'毎月、打った。':'打った月は、'+MN+'回。'; fit(c,w1,44,86-(1-k)*480,640,150,P); fit(c,w2,44,278-(1-k)*480,992,150,P); });
    // ボールが、棒の上を1拍ずつ跳んでいく
    const by=i=>i<0?1500:i>=MN?-500:H-colH(MO[i][1])-20-LABH-62, bx=i=>(i+.5)*W/MN, j=Math.floor(ov/J)-1, f=ov/J%1; if(ov>.0){ const y0=by(j),y1=by(j+1); ball(c,lerp(bx(j),bx(j+1),f),lerp(y0,y1,f)-4*f*(1-f)*(y1<y0-300?430:j>=MN-1?0:190),58,ov*5,f<.12&&j>=0&&j<MN?lerp(.72,1,f/.12):1); } }
}

/* ---------- 場面4: 56日 / 6日連続 ---------- */
let IM56=null,IMT=null; const DC=Math.max(1,Math.ceil(Math.sqrt(DAYN*.875))),DR=Math.max(1,Math.ceil(DAYN/DC)),CW=W/DC,CH=H/DR,GAP=Math.min(3,CW*.02);
function sDays(c,u){ box(c,0,0,W,H,K);
  for(let i=0;i<DC*DR;i++){ const cx=i%DC,cy=Math.floor(i/DC),x=cx*CW,y=cy*CH, t0=i*(3.55*b)/DAYN, a=i<DAYN?(u-t0)/.13:(u-4*b)/.01, f=(u-(4*b+(cx+cy)*.364/Math.max(1,DC+DR-2)))/.2;
    if(a<=0){ box(c,x+GAP,y+GAP,CW-GAP*2,CH-GAP*2,'#1B1D22'); continue; }
    let im=IMT,s=outB(a,1.2); if(f>0){ if(f<.5)s=1-f*2; else {im=IM56;s=Math.min(1,(f-.5)*2);} }
    if(im===IMT)box(c,x+GAP,y+GAP,CW-GAP*2,CH-GAP*2,'#1B1D22'); if(s>.01)c.drawImage(im,x,y,CW,CH,x,y+CH/2*(1-s),CW+.6,CH*s+.6); }
  }
const RHS=H/Math.max(1,STREAK),SPD=3*b/Math.max(1,STREAK),STRIP=Math.min(14,70/Math.max(1,STREAK-1));
function sStreak(c,u){ // 6段を下から積み、最後の1段が画面いっぱいに開く
  if(u<3.2*b&&DAYN>1)sDays(c,2*B-.001); else box(c,0,0,W,H,K); const op=outE((u-3.5*b)/.45),RH=RHS,S=STREAK,pd=Math.min(34,RH*.11);
  for(let i=0;i<S;i++){ const t0=i*SPD,a=(u-t0)/.2; if(a<=0)continue; const k=outE(a), dir=i%2?1:-1; const y0=H-RH*(i+1); let y=y0,h=RH; if(i<S-1){ y=lerp(y0,H-STRIP*(i+1),op); h=lerp(RH,STRIP,op); } else h=lerp(RH,H-70,op);
    const x=(1-k)*dir*W; cell(c,0,y,W,h+1,null,()=>{ box(c,x,y,W,h+1,i===S-1?O:i%2?P:Y); if(op<1&&(i<S-1||op<.02)){ num(c,String(i+1),x+44,y+pd*(h/RH),150,h-2*pd*(h/RH),K); const br=Math.min(60,RH*.36); for(let j=0;j<=i;j++){ const X=304+j*br*2.23; if(h>RH*.5&&X<W-br*.6)spr(c,x+X,y+h/2,br,j*.5); } } });
    if(i===S-1&&op>=.02){ const h2=h,Rk=clamp((op-.02)/.98); const p=(d)=>outB((u-3.5*b-d)/.35,1.4); cell(c,0,0,W,h2+1,null,()=>{ 
        fit(c,'最長',44,76,992,Math.max(2,330*p(.02)),K); const h6=Math.max(2,1010*lerp(.3,1,Rk)*(1-.03*kickAt(u,7))); num(c,String(S),44,1490-h6,560,h6,K);
        ['日','連','続'].forEach((s,j)=>{const z=p(.06+j*.07);fit(c,s,650+193*(1-z),480+j*345+160*(1-z),386*z,320*z,K);});
        const nb=Math.min(S,12),gp=Math.min(169,844/Math.max(1,nb-1)),r0=Math.min(74,gp*.44); for(let j=0;j<nb;j++){ const z=clamp((u-3.5*b-.04*j)/.2),ph=(u/b*2-j)%nb,hp=ph>=0&&ph<1?Math.sin(ph*Math.PI)*90:0; ball(c,118+j*gp,1700-hp,r0*lerp(.8,1,z),j*.5+u,1); } }); } }
}

/* ---------- 場面5: 11月25日、262本 ---------- */
let B262=null;
function sRecord(c,u){ const go=B; 
  if(u<go){ box(c,0,0,W,H,K); const k0=outE((u+.05)/.3); fit(c,'いちばん打った日',44,70,992*k0,150,P);
    const s1=spring(u,2.4,9),s2=spring(u-b,2.4,9); cell(c,0,290,W,815,Y,()=>{const h=735*lerp(.3,1,s1)*(1-.03*kickAt(u,7));fit(c,md(BEST.date)[0],44,290+775-h,992,h,K);});
    if(u>b)cell(c,0,1105,W,815,O,()=>{const h=735*lerp(.3,1,s2)*(1-.03*kickAt(u+.5*b,7));fit(c,md(BEST.date)[1],44,1105+775-h,992,h,K);}); return; }
  const a=u-go, T=2*B, p=a/T; // 262本を数えながら、262個を打ち出す
  if(p<1){ box(c,0,0,W,H,Y); const fired=x=>BN*(.25*x+.75*x*x), n=Math.max(1,Math.min(BN,Math.floor(fired(p))+1)); const g=.62; 
    // 奥へ吸い込まれる線
    c.fillStyle=YD; for(let i=0;i<9;i++){ const q=((i/9+a*.9)%1),yy=lerp(330,H,q*q); c.fillRect(0,yy,W,70*q*q+3); }
    const inv=k=>(-.25+Math.sqrt(.0625+3*k/BN))/1.5, sk=Math.ceil(BN/420); 
    const L=[]; for(let i=0;i<n;i+=sk){ const age=a-inv(i)*T; if(age>=0&&age<g)L.push([i,age/g]); }
    const dig=()=>{ const s=comma(n),w=s.length===1?430:s.length===2?760:992, hh=1010*(1-.03*kickAt(a,8)); num(c,s,540-w/2,1700-hh,w,hh,K); };
    L.sort((x,y)=>y[1]-x[1]); const one=([i,f])=>{ const r0=B262[i],e=outC(f); ball2(c,lerp(r0[0],540+(r0[0]-540)*.10,e),lerp(2060,300,e)-Math.sin(f*Math.PI)*170,lerp(150,18,e),f*6+i); };
    L.filter(x=>x[0]%2).forEach(one); dig(); L.filter(x=>!(x[0]%2)).forEach(one); 
    box(c,0,0,W,250,K); fit(c,'たった1日で、',44,54,992,146,P); }
  else { const v=u-3*B; box(c,0,0,W,H,K); const sp=spring(v+.03,2.2,7),dx=Math.sin(v*2.2)*9,dep=12; fit(c,'たった1日で、',44,54,992,146,P);
    const h=1010*lerp(.72,1,sp); const bs=comma(BN),bw=bs.length===1?430:bs.length===2?760:924,bx0=540-bw/2; for(let i=dep;i>0;i--)num(c,bs,bx0+i*dx*.55,1470-h+i*6.2,bw,h,i%3===0?K:O); num(c,bs,bx0,1470-h,bw,h,Y); 
    const k=outB((v-.12)/.3); if(k>0)jp(c,'本',1036,1840,300*k,P,'right'); for(let i=0;i<3;i++){ const f=clamp(v/.9-i*.1); ball(c,130+i*190,1735-Math.abs(Math.sin(f*Math.PI*2.5))*180*(1-f),80,v*3+i,1);} }
}
function ball2(c,x,y,r,rot){ spr(c,x,y,r,rot); }

/* ---------- 場面6: いちばん打った場所。そこからリングへ、何本も飛んでいく ---------- */
let SHOTS=null; const FH=10*b, HOOP=[7.5,1.575,3.05], SP=FAV?toM(+FAV.x,+FAV.y):[7.5,5.8]; if(Math.hypot(SP[0]-7.5,SP[1]-1.575)<1.5)SP[1]=3.1; // ゴール下は、少し手前に
// 最初の1本は3拍目に放して5拍目に入る。残りは、だんだん速く
function shotList(){ const r=rng(41),n=Math.min(FAV.attempts,84),L=[]; for(let i=0;i<n;i++){ const x=i/Math.max(1,n-1), t0=i?lerp(4.6,8.85,Math.pow(x,.62)):3, d=i?1.05:2; const side=i?(r()-.5)*2:0; L.push({t0:t0*b,d:d*b,top:i?lerp(4.4,5.7,r()):4.9,side:side*1.1,dx:i?(r()-.5)*.9:0,dy:i?(r()-.5)*.9:0,col:i%6===5?Y:i%6===2?'#FF8A55':O}); } return L; }
function sSpot(c,u){
  if(u<FH){ SHOTS=SHOTS||shotList(); box(c,0,0,W,H,Y); const hx=HOOP[0]-SP[0],hy=HOOP[1]-SP[1],far=Math.hypot(hx,hy),bx=-hx/far,by=-hy/far;
    // カメラ: 打つ人のすぐ後ろ → 連射に合わせて、リングの目の前まで飛んでいく
    const dir=SP[0]>7.5?1:-1, go=io((u-5*b)/(4.7*b)), sl=u/FH*.5, mix=(a,z)=>a.map((v,i)=>lerp(v,z[i],go)), sd=[-by*dir,bx*dir];
    const cam=mix([SP[0]+bx*2.7+sd[0]*(1.9-sl),SP[1]+by*2.7+sd[1]*(1.9-sl),1.45],[HOOP[0]+bx*2.5+sd[0]*.7,HOOP[1]+by*2.5+sd[1]*.7,3.95]), look=mix([lerp(SP[0],HOOP[0],.45),lerp(SP[1],HOOP[1],.45),2.0],[HOOP[0],HOOP[1],2.95]);
    const fw=look.map((v,i)=>v-cam[i]),fl=Math.hypot(...fw); fw.forEach((v,i)=>fw[i]=v/fl); const rl=Math.hypot(fw[0],fw[1]), rt=[-fw[1]/rl,fw[0]/rl], up=[-fw[0]*fw[2]/rl,-fw[1]*fw[2]/rl,rl], F=lerp(900,900,go), CY=lerp(760,800,go);
    const rel=(x,y,z)=>{ const a=x-cam[0],e=y-cam[1],g=z-cam[2]; return [a*rt[0]+e*rt[1],a*up[0]+e*up[1]+g*up[2],a*fw[0]+e*fw[1]+g*fw[2]]; }, prj=q=>[540+q[0]/q[2]*F,CY-q[1]/q[2]*F,F/q[2],q[2]], at3=(x,y,z)=>prj(rel(x,y,z)), NR=.25;
    // カメラの後ろへ回った線は、目の前で切る
    const line=(pts,z=0,NR=.25)=>{ let p=null; for(const w of pts){ const q=rel(w[0],w[1],w[2]==null?z:w[2]); const cutp=(a,e)=>{const k=(NR-a[2])/(e[2]-a[2]);return[lerp(a[0],e[0],k),lerp(a[1],e[1],k),NR];}; if(q[2]>=NR){ if(!p||p[2]<NR){ const s=p?prj(cutp(p,q)):prj(q); c.moveTo(s[0],s[1]); } const v=prj(q); c.lineTo(v[0],v[1]); } else if(p&&p[2]>=NR){ const v=prj(cutp(q,p)); c.lineTo(v[0],v[1]); } p=q; } };
    const poly=(col,pts)=>{ const o=[],q=pts.map(w=>rel(w[0],w[1],w[2]||0)); q.forEach((e,i)=>{ const a=q[(i+q.length-1)%q.length],k=(NR-a[2])/(e[2]-a[2]),x=[lerp(a[0],e[0],k),lerp(a[1],e[1],k),NR]; if((a[2]<NR)!==(e[2]<NR))o.push(x); if(e[2]>=NR)o.push(e); }); if(o.length<3)return; c.fillStyle=col; c.beginPath(); o.map(prj).forEach((v,i)=>i?c.lineTo(v[0],v[1]):c.moveTo(v[0],v[1])); c.closePath(); c.fill(); };
    const arc=(x,y,r,a,e,n=36)=>Array.from({length:n+1},(_,i)=>{const q=lerp(a,e,i/n);return[x+r*Math.cos(q),y+r*Math.sin(q)];});
    c.save(); c.beginPath(); c.rect(0,250,W,1150); c.clip();
    // 床: ペイントと、打つ場所の白い丸
    poly(YD,[[-4,0],[19,0],[19,20],[-4,20]]); poly('#F7C400',[[5.05,0],[9.95,0],[9.95,5.8],[5.05,5.8]]); const pop=spring(u-.02,2.2,7), pul=1+.1*kickAt(u,6); poly(P,arc(SP[0],SP[1],.95*pop*pul,0,TAU));
    c.strokeStyle=K; c.lineWidth=12; c.lineJoin=c.lineCap='round'; c.beginPath(); [[[0,0],[15,0]],[[0,0],[0,14]],[[15,0],[15,14]],[[.9,0],[.9,2.99]],[[14.1,0],[14.1,2.99]],arc(7.5,1.575,6.75,Math.PI-.2113,.2113,48),[[5.05,0],[5.05,5.8],[9.95,5.8],[9.95,0]],arc(7.5,5.8,1.8,0,Math.PI,24)].forEach(q=>line(q)); c.stroke();
    // ゴール: 支柱、板、リング、網
    const bd=HOOP[1]-.42, V=at3(...HOOP), lw=clamp(V[2]*.075,10,26); c.lineWidth=lw*1.5; c.beginPath(); line([[7.5,-.8,0],[7.5,-.8,3],[7.5,bd,3.4]]); c.stroke(); poly(P,[[6.6,bd,2.9],[8.4,bd,2.9],[8.4,bd,4.05],[6.6,bd,4.05]]); c.lineWidth=lw; c.beginPath(); line([[6.6,bd,2.9],[8.4,bd,2.9],[8.4,bd,4.05],[6.6,bd,4.05],[6.6,bd,2.9]]); line([[7.2,bd,3.15],[7.2,bd,3.6],[7.8,bd,3.6],[7.8,bd,3.15],[7.2,bd,3.15]]); c.stroke();
    const rr=.36, last=SHOTS.reduce((m,q)=>{const e=u-q.t0-q.d;return e>0&&e<m?e:m;},9), sw=last<.3?Math.sin(last/.3*Math.PI)*.16:0;
    const net=front=>{ c.strokeStyle=front?K:'#8A7000'; c.lineWidth=lw*.42; c.beginPath(); for(let i=0;i<12;i++)for(const s of[.42,-.42]){ const a=i/12*TAU,m=a+s*.5,e=a+s, side=(HOOP[0]+rr*Math.cos(a)-cam[0])*bx*-1+(HOOP[1]+rr*Math.sin(a)-cam[1])*by*-1<(HOOP[0]-cam[0])*bx*-1+(HOOP[1]-cam[1])*by*-1; if(side!==front)continue; line([[7.5+rr*Math.cos(a),HOOP[1]+rr*Math.sin(a),3.05],[7.5+(rr*.74+sw*.35)*Math.cos(m),HOOP[1]+(rr*.74+sw*.35)*Math.sin(m),2.8-sw*.4],[7.5+(rr*.6+sw*.3)*Math.cos(e),HOOP[1]+(rr*.6+sw*.3)*Math.sin(e),2.5-sw]]); } c.stroke(); };
    const ba=Math.atan2(by,bx), rim=(a,e)=>{ c.strokeStyle=O; c.lineWidth=lw*1.35; c.beginPath(); line(arc(7.5,HOOP[1],rr,a,e,18).map(q=>[q[0],q[1],3.05])); c.stroke(); };
    net(false); rim(ba+Math.PI/2,ba+Math.PI*1.5);
    // 飛んだあとの線。打つたびに増えていく
    const pos=(q,f)=>{ const s=Math.sin(f*Math.PI),x=lerp(SP[0]+q.dx,HOOP[0],f)-hy/far*q.side*s,y=lerp(SP[1]+q.dy,HOOP[1],f)+hx/far*q.side*s, z0=1.9,z1=3.05,a=4*(q.top-(z0+z1)/2); return [x,y,lerp(z0,z1,f)+a*f*(1-f)]; };
    const trail=1-clamp((go-.25)/.5); if(trail>0)[O,'#D93F0B',P].forEach((col,j)=>{ c.strokeStyle=col; c.lineWidth=9*trail; c.beginPath(); SHOTS.forEach((q,i)=>{ const f=clamp((u-q.t0)/q.d); if(i%3!==j||u<q.t0)return; const n=Math.ceil(12*f)||1,pts=[]; for(let m=0;m<=n;m++)pts.push(pos(q,f*m/n)); line(pts,0,1.2); }); c.lineCap='butt'; c.lineJoin='bevel'; c.stroke(); }); c.lineJoin=c.lineCap='round';
    // 飛んでいるボール。遠い順に描き、リングより奥・網の中・手前を分ける
    const fly=[]; for(const q of SHOTS){ const f=(u-q.t0)/q.d; if(f<0||f>1.3)continue; const w=f<=1?pos(q,f):[HOOP[0],HOOP[1],3.05-(f-1)*q.d*5.5], v=rel(...w); if(v[2]>1)fly.push([v[2],prj(v),f*7+q.top,f>1]); } fly.sort((x,y)=>y[0]-x[0]);
    const put=q=>{ const r=(q[3]?.26:.3)*q[1][2]; if(q[1][0]+r<0||q[1][0]-r>W||q[1][1]+r<250)return; (u<5*b?ball:spr)(c,q[1][0],q[1][1],r,q[2],1); };
    fly.filter(q=>q[3]).forEach(put); net(true); rim(ba-Math.PI/2,ba+Math.PI/2); if(last<.35)ring(c,V[0],V[1],last/.35,rr*V[2],rr*V[2]*3.6,P,30); fly.filter(q=>!q[3]).forEach(put);
    if(u<3*b){ const d=u/b, hop=d<2?Math.abs(Math.sin(d*Math.PI))*1.05:lerp(0,1.9,io((d-2)/.95)), v=at3(SP[0],SP[1],.3+hop), f0=at3(SP[0],SP[1],0); c.fillStyle='rgba(11,12,15,.22)'; c.beginPath(); c.ellipse(f0[0],f0[1],.36*f0[2],.13*f0[2],0,0,TAU); c.fill(); ball(c,v[0],v[1],.3*v[2],u*2,d<2&&hop<.12&&u>.02?.82:1); }
    c.restore();
    // 言葉と数。数は、入った本数ではなく打った本数
    const n2=Math.max(1,Math.round(1+(FAV.attempts-1)*Math.pow(clamp((u-5*b)/(4.7*b)),1.6))), k1=outE((u+.05)/.3); box(c,0,0,W,250,K); fit(c,'いちばん打った場所は',44,58,992*k1,134,P); box(c,0,1400,W,520,K);
    const k2=u-2*b, nm=FAV.name; if(u>=5*b){ const z=outE((u-5*b)/.3),s=comma(n2),wd=s.length===1?230:s.length===2?430:s.length===3?640:992, hh=430*(1-.03*kickAt(u,8)); cell(c,0,1400,W,520,K,()=>num(c,s,540-wd/2,1880-hh+(1-z)*480,wd,hh,Y,O)); }
    else if(k2>0)cell(c,0,1400,W,520,K,()=>{ const z=lerp(.4,1,spring(k2,2.4,9)),h=tall(nm,400); fit(c,nm,44,1460+(400-h)/2+h*(1-z),992,h*z,Y); });
    return; }
  const a=u-FH, nm=FAV.name; box(c,0,0,W,H,O); cell(c,0,0,W,430,K,()=>fitM(c,nm,44,70+(1-outE(a/.3))*-420,992,290,P));
  cell(c,0,430,W,H-430,O,()=>{ const s=comma(FAV.attempts), WD=s.length===1?430:s.length===2?760:992, X0=540-WD/2, h=1190*(1-.022*kickAt(a+0,7)); // 1けたずつ上から落ちて、のびて止まる
    let pen=0; const g=[...s].map(ch=>{const m=met(ch,N),o={ch,m,p:pen};pen+=m.w;return o;}),e=g[g.length-1],x0=-g[0].m.l,x1=e.p+e.m.r,sx=WD/(x1-x0),ca=met('0',N); let j=0;
    g.forEach(o=>{ const d=o.ch===','?.3:(j++)*.07, z=spring(a-d+.02,1.9,7), hh=h*lerp(.35,1,z), px=X0+(o.p-x0)*sx; if(a<d-.02)return; if(o.ch===','){const q=sx*1.25*outB((a-d)/.25);raw(c,',',N,px,1690-o.m.d*q,sx,q,P);} else raw(c,o.ch,N,px,1690-ca.d*hh/(ca.a+ca.d),sx,hh/(ca.a+ca.d),K); });
    const k=outE((a-.35)/.35); fit(c,'本、打った。',44,1740+(1-k)*200,992*1,130,K); });
}

/* ---------- 場面7: 4,717個のボールで「4,717」 ---------- */
let FQ=1,PT=null,PS=11,FI=0,IMO=null,IMY=null; const TS=comma(TOTAL),FEW=TOTAL<900; // 少ない時は、玉で字を作らず、玉を全部並べた上に数字を出す
const RX=40,RY=400,RW=1000,RHH=1180,IS=1.5;
function buildDots(){ const mc=mkc(RW,RHH),m=mc.getContext('2d',{willReadFrequently:true}); num(m,TS,0,0,RW,RHH,'#000'); const d=m.getImageData(0,0,RW,RHH).data; const NUM=TOTAL;
  const gen=(s,ox,oy)=>{const o=[],rh=s*.866; let j=0; for(let y=s*oy;y<RHH;y+=rh,j++)for(let x=s*((j%2?.5:0)+ox*.5);x<RW;x+=s){ if(FEW||d[((y|0)*RW+(x|0))*4+3]>127)o.push([x,y]); } return o;};
  let lo=FEW?20:2,hi=FEW?1100:40; for(let i=0;i<30;i++){const q=(lo+hi)/2; if(gen(q,.5,.5).length>=NUM)lo=q;else hi=q;} 
  // 置き方を少しずつずらして、ちょうど4,717個になる並びを探す
  const r=rng(77); let p=null,ps=lo; for(let i=0;i<(FEW?0:NUM>8000?20:900)&&!p;i++){ ps=lo*(1+(r()-.5)*.004); const g=gen(ps,r(),r()); if(g.length===NUM)p=g; } if(FEW){ const rows=n=>Math.ceil(NUM/n); let nx=1; for(let n=1;n<60;n++)if(Math.min(RW/(n+.5),RHH/(1+(rows(n)-1)*.866))>Math.min(RW/(nx+.5),RHH/(1+(rows(nx)-1)*.866)))nx=n; ps=Math.min(RW/(nx+(NUM>nx?.5:0)),RHH/(1+(rows(nx)-1)*.866),620); const wd=ps*(nx+(NUM>nx?.5:0)),hi2=ps*(1+(rows(nx)-1)*.866); p=Array.from({length:NUM},(_,i)=>{const y=Math.floor(i/nx);return[(RW-wd)/2+ps*(.5+i%nx+(y%2?.5:0)),(RHH-hi2)/2+ps*(.5+y*.866)];}); } if(!p){ ps=lo; do{ ps*=.998; p=gen(ps,.5,.5); }while(p.length<NUM); const inn=(x,y)=>x>=0&&y>=0&&x<RW&&y<RHH&&d[((y|0)*RW+(x|0))*4+3]>127, ed=[],kp=[]; p.forEach(q=>([0,1,2,3,4,5].every(k=>inn(q[0]+ps*Math.cos(k*TAU/6),q[1]+ps*Math.sin(k*TAU/6)))?kp:ed).push(q)); while(ed.length&&kp.length+ed.length>NUM)ed.splice(Math.floor(r()*ed.length),1); p=kp.concat(ed); p.length=Math.min(p.length,NUM); } PS=ps;
  p=p.map(q=>[q[0]+RX,q[1]+RY,r()*TAU]); let bd=-1e9; const sk=Math.ceil(p.length/700); p.forEach((q,i)=>{ if(i%sk)return; let n=0; for(let k2=0;k2<p.length;k2+=Math.ceil(p.length/5000)){const w=p[k2];if(Math.abs(w[0]-q[0])<PS*9&&Math.abs(w[1]-q[1])<PS*16)n++;} const e=n-Math.hypot(q[0]-540,q[1]-900)*.12; if(e>bd){bd=e;FI=i;} }); const f=p[FI]; f[2]=.35; p.forEach(q=>q.push(Math.hypot(q[0]-f[0],q[1]-f[1])/PS)); PT=p; FQ=Math.max(1,...p.slice(0,900).map(q=>q[3]));
  const mk=(s)=>{ const im=mkc(RW*IS+40,RHH*IS+40),x=im.getContext('2d'); const R=Math.min(PS*.49,480)*IS; p.forEach(q=>{ x.save(); x.translate((q[0]-RX)*IS+20,(q[1]-RY)*IS+20); x.rotate(q[2]); x.drawImage(s,-R,-R,R*2,R*2); x.restore(); }); return im; }; IMO=mk(PS>50?SPR[0]:SPR[2]); IMY=mk(PS>50?SPRB:SPRY); }
const dots=(c,im,x,y,w,h)=>c.drawImage(im,x-20/IS*w/RW,y-20/IS*h/RHH,im.width/IS*w/RW,im.height/IS*h/RHH);
function sSum(c,u){ box(c,0,0,W,H,K); const Z0=Math.max(1.05,250/(PS*.47)), t0=3.6*b, x=seg(u,t0,2*B), p=Math.pow(x,1.75), z=Math.exp(Math.log(Z0)*(1-p)), f=PT[FI], sx=lerp(540,f[0],Math.pow(p,3)),sy=lerp(800,f[1],Math.pow(p,3)), done=u>=2*B, v=u-2*B;
  if(!done){ if(z>2.1||FEW){ const mx=560/z+PS*2,my0=(sy+80)/z+PS,my1=(H-sy)/z+PS, r=PS*.47*z; for(let i=0;i<PT.length;i++){ const q=PT[i],dx=q[0]-f[0],dy=q[1]-f[1]; if(i===FI||dx>mx||dx<-mx*1.2||dy<-my0||dy>my1)continue; let k=1; if(FEW||q[3]<7){ k=outB((u-t0-(q[3]-1)*(FEW?Math.min(.12,1.3/FQ):.12)+.02)/.2); if(k<=0)continue; } spr(c,sx+dx*z,sy+dy*z,r*k,q[2]); }
        ball(c,sx,sy-(u<t0?Math.abs(Math.sin(u/b*Math.PI))*110*(u<2*b?1:0):0),r,f[2]+u*.2*(1-p),u<2*b&&u>.03&&(u%b)<.05?.86:1); }
      else dots(c,IMO,sx+(RX-f[0])*z,sy+(RY-f[1])*z,RW*z,RHH*z);
    const o=inC((u-(t0-.27))/.27); if(o<1){ const k=outE((u-.05*b)/.35),k2=outE((u-.9*b)/.35); cell(c,0,1240,W,680,null,()=>{ fit(c,'ボール1つが、',44,1330+(1-k)*600+o*620,992,190,P); fit(c,'シュート1本。',44,1580+(1-k2)*400+o*620,992,190,Y); }); } }
  else { const sq=inC((v-(HOLD-.28)*B)/(.28*B)), HY=760, s=1+.05*Math.exp(-v*7), w=RW*s,h=RHH*s*(1-.012*kickAt(v,6)); const y=lerp(RY-(h-RHH)/2,HY-5,sq), hh=lerp(h,10,sq); dots(c,IMO,RX-(w-RW)/2,y,w,hh);
    // 最初の1個から、黄色い波が2拍ごとに広がる
    if(sq<=0){ c.save(); c.beginPath(); for(let j=0;j<HOLD*2;j++){ const a=v-j*b*2+.06; if(a<=0||a>1.3)continue; const r1=a*1500,r0=Math.max(0,r1-lerp(330,120,clamp(a/1))); c.moveTo(f[0]+r1,f[1]); c.arc(f[0],f[1],r1,0,TAU); if(r0>0){c.moveTo(f[0]+r0,f[1]); c.arc(f[0],f[1],r0,0,TAU,true);} } c.clip(); dots(c,IMY,RX-(w-RW)/2,y,w,hh); c.restore(); }
    if(FEW){ const e=clamp(1-sq*3)*outE((v+.02)/.25), bh=640*e; box(c,0,RY+RHH/2-bh/2,W,bh,K); const nw=TS.length===1?360:TS.length===2?660:920; if(e>.05)num(c,TS,540-nw/2,RY+RHH/2-bh/2+50*e,nw,bh-100*e,Y); }
    const k=outE((v-.02)/.35),o=inC(sq*3); cell(c,0,0,W,380,null,()=>fit(c,'1年で、',44,110-(1-k)*340-o*400,560,200,Y)); cell(c,0,1600,W,320,null,()=>fit(c,'本、打った。',44,1650+(1-k)*300+o*320,992,190,Y)); }
}

/* ---------- 場面8: 1列に並べて、最後の1個まで走る。距離の数字は、走った所までの長さ ---------- */
const RD=2.03, RIN=.9*b, RHIT=5.1*b, RK=3, RM=TOTAL-RK; // 玉の間隔 / 走り出し / 着く時刻 / 数え終わる個数
function ran(u){ const x=clamp((u-RIN)/(RHIT-RIN)); if(RM<=40)return RM-Math.max(4,RM)*(1-(x<.5?2*x*x:1-Math.pow(2-2*x,2)/2)); const R0=Math.min(40,RM/2); if(x<.5){const y=x*2;return (RM-R0)*y*y*(2-y);} return RM-R0*Math.pow(2-2*x,2.4); }
// 列はまっすぐ。最後の1個が0番で、手前へ1, 2, 3…と、打った数だけ続く
const PN=Math.min(TOTAL,1200), JD=Math.min(TOTAL-1,260);
// 走りながら最後の1個まで行き、着いたら振り返って、並べた列を奥まで見わたす。x,z=目の位置 h=高さ a=向き vx=列が消えていく点
function eye(u){ const x=clamp((u-RIN)/(RHIT-RIN)), e=x<.45?.5*Math.pow(x/.45,2.2):1-.5*Math.pow((1-x)/.55,2.6), j=lerp(JD,Math.min(JD,2),e), sw=io((u-1.7*b)/(RHIT-1.5*b)), back=io((u-RHIT-.35*b)/(1.15*b)), g=lerp(1,2.1,1-Math.pow(1-clamp((u-RHIT-1.1*b)/(3*b)),2));
  return {x:lerp(lerp(-1.7,1.75,sw),1.9*g,back),z:lerp(-j*RD-.35-(1-sw)*1.1,3.5*g,back),h:lerp(lerp(2.35,3.5,sw),2.55*g,back),a:-Math.PI*back,vx:lerp(lerp(330,760,sw),330,back),back,v:x>0&&x<1?Math.min(1,Math.sin(x*Math.PI)*1.6):0}; }
function road(c,u,hor){ const F=1000, E=eye(u), sa=Math.sin(E.a),ca=Math.cos(E.a), hit=u-RHIT, rel=(x,z)=>{const dx=x-E.x,dz=z-E.z;return[dx*ca-dz*sa,dx*sa+dz*ca];};
  const quad=(col,z0,z1)=>{ const q=[[-400,z0],[400,z0],[400,z1],[-400,z1]].map(w=>rel(w[0],w[1])),o=[],N0=.6; q.forEach((e,i)=>{const a=q[(i+3)%4],k=(N0-a[1])/(e[1]-a[1]); if((a[1]<N0)!==(e[1]<N0))o.push([lerp(a[0],e[0],k),N0]); if(e[1]>=N0)o.push(e);}); if(o.length<3)return; c.fillStyle=col; c.beginPath(); o.forEach((e,i)=>{const X=E.vx+F*e[0]/e[1],y=hor+F*E.h/e[1];i?c.lineTo(X,y):c.moveTo(X,y);}); c.fill(); };
  cell(c,0,hor,W,H-hor,Y,()=>{ const z0=Math.floor(E.z/5)*5; for(let i=-16;i<=16;i++)quad(YD,z0+i*5,z0+i*5+1.5);
    if(E.back<.6){ quad(K,1.7,2.5); quad(P,1.88,2.32); } // 列の終わりの線
    if(E.v>0){ c.fillStyle=P; c.globalAlpha=E.v; [-9,-5.2,4.6,7.5,12].forEach((X,i)=>{ const o=((u*(5+i)+i*.37)%1),a=lerp(14,.7,o),e=a*2.2,g=(q,s)=>[E.vx+F*(X+s)/q,hor+F*E.h/q]; c.beginPath(); c.moveTo(...g(a,0)); c.lineTo(...g(a,.22)); c.lineTo(...g(e,.1)); c.fill(); }); c.globalAlpha=1; } // 速さの線
    const L=[]; let far=null; for(let i=0;i<PN;i++){ const q=rel(0,-i*RD); if(q[1]<.27)continue; const r=F/q[1],X=E.vx+F*q[0]/q[1]; if(r<2.2){ far=far?[far[0],far[1],X,hor+F*E.h/q[1]-r]:[X,hor+F*E.h/q[1]-r,X,hor]; continue; } if(r<5&&i%2)continue; L.push([q[1],X,hor+F*E.h/q[1],r,i]); }
    if(far){ c.strokeStyle='#D93F0B'; c.lineWidth=4; c.beginPath(); c.moveTo(far[0],far[1]); c.lineTo(far[2],far[3]); c.stroke(); } // いちばん遠くは、1本の線に見える
    L.sort((a,e)=>e[0]-a[0]); const jump=(i,r)=>{ if(hit<=0)return 0; if(hit<1.5*b)return i?0:Math.abs(Math.sin(clamp(hit/(1.6*b))*Math.PI*2))*r*.45*Math.exp(-hit*2.2); const k=hit/b-2-Math.min(i,40)*.07; if(k<0)return 0; const f=k%1; return f<.5?Math.sin(f*TAU)*r*.5:0; }; // 見わたす時は、手前から順に拍に合わせて跳ねる
    for(const q of L){ const r=q[3],X=q[1],y=q[2]-r,last=!q[4],hop=jump(q[4],r); if(X-r>W||X+r*1.5<0||y-r>H)continue; if(r>6){ c.fillStyle='rgba(11,12,15,.9)'; c.beginPath(); c.ellipse(X+r*.35,q[2]-r*.06,r*1.1,r*.2,0,0,TAU); c.fill(); } if(r>90)ball(c,X,y-hop,r,(q[4]*1.7)%TAU,1); else spr(c,X,y-hop,r,(q[4]*1.7)%TAU); if(last&&hit>0)ring(c,X,y,hit/.5,r,r*2.6,P,40); }
    const q=(u-RHIT-1.35*b)/.28; if(q>0){ const k=outB(q,1.5), wd=clamp((TS.length+2)*82,330,560), cx=64+wd/2, cy=hor+610; fit(c,TS+'個目',cx-wd/2*k,cy-62*k,wd*k,124*k,K); } // 最後の1個が、何個目か
  }); }
function sRoad(c,u){ box(c,0,0,W,H,K); const T0=RB*B, op=outE(u/.4), dr=io((u-T0+.12)/.3), hor=lerp(760,H+4,dr); 
  c.save(); if(op<1){c.beginPath();c.rect(0,lerp(755,0,op),W,lerp(10,H,op));c.clip();} road(c,u,hor); c.restore();
  const k=outE((u-.1)/.35),o=dr; cell(c,0,0,W,Math.min(760,hor),null,()=>{ fit(c,'1列に並べると、',44,70-(1-k)*400-o*760,992,140,P); 
    const a=u-1.2*b; if(a>0){ const l=u-RHIT, e=l>=0?DV:Math.max(0,Math.min(DV,DV*(ran(u)+RK)/TOTAL)), s=DS(e), z=lerp(1.5,1,outE(a/.3)), hh=440*z, pu=l>0?1+.08*Math.exp(-l*8):1; const by=700-o*760; num(c,s,250,by-hh*pu,530,hh*pu,Y,O); FAR?fit(c,'km',815,by-205,221,205,Y,N):fit(c,'m',835,by-150,180,150,Y,N); if(l>=0)fit(c,'約',44,by-170,170,170,Y); } });
}

/* ---------- 場面9: レベル95 ---------- */
function sLevel(c,u){ const x=outC(u/(2.6*b)), n=Math.max(1,Math.round(LV*x)), top=H-H*.95*x-(u>2.6*b?Math.sin((u-2.6*b)*7)*10*Math.exp(-(u-2.6*b)*2):0), s1=outE((u)/.3); box(c,0,0,W,H,K);
  const tx=(col)=>{ fit(c,'レベル',44+(1-s1)*-1100,190,992,300,col); const s=String(n),w=s.length<2?480:992,hh=1230*(1-.025*kickAt(u,8)); num(c,s,540-w/2,1830-hh,w,hh,col); };
  tx(Y); cell(c,0,top,W,H-top+1,Y,()=>tx(K)); }

/* ---------- 場面10: 2027 と ロゴ ---------- */
function sEnd(c,u){ const m=io((u-4*b)/(.8*b)), hit=2*b, g2=u-hit;
  box(c,0,0,W,H,K); const C=[[Y,K],[P,K],[O,K],[K,Y]];
  grid(c,m,0,960,(i,x,y,w,h)=>{ const new7=ND[i]!==DG[i]&&g2>0; const sq=new7?lerp(.4,1,spring(g2,2.6,9)):lerp(.6,1,spring(u-i*.03+.03,2.6,9)), wob=1-.05*kickAt(u+(i%2)*b*.5,7)*(u>b?1:0);
    cell(c,x,y,w,h,C[i][0],()=>{ const d=(s,col)=>{const hh=(h-80)*sq*wob;num(c,s,x+lerp(44,26,m),y+h-40-hh,w-lerp(88,52,m),hh,col);}; if(!new7)d(DG[i],C[i][1]); else { const r=outC(g2/.3)*800; c.fillStyle=O; if(r<799){c.beginPath();c.arc(x+w/2,y+h/2,r+60,0,TAU);c.fill();}else box(c,x,y,w,h,O); d(ND[i],K); if(m<.02)ring(c,x+w/2,y+h/2,g2/.4,90,520,K,34);} }); });
  const L=8*b, e=u-L; // 言葉
  const k=outE((u-4.6*b)/.4),k2=outE((u-5.4*b)/.4); if(k>0)cell(c,0,960,W,960,K,()=>{ fit(c,'さあ、',44,1060+(1-k)*900,480,250,P); fit(c,'次の1本。'.slice(0,4),44,1440+(1-k2)*600,800,340,Y); });
  const dot=[948,1716];
  if(e<0){ if(u<hit){ const f=u/hit; ball(c,lerp(540,810,f),lerp(-300,1440,f*f),lerp(420,150,f),u*4); } else { const f=clamp((u-hit)/(2.6*b)); const x=lerp(810,dot[0],f),y=lerp(1440,dot[1],f)-Math.sin(f*Math.PI)*620; const a=u-hit-2.6*b, hop=a>0?Math.abs(Math.sin(a/b*Math.PI))*60*Math.exp(-a*1.2):0; ball(c,x,y-hop,lerp(150,78,f)+Math.sin(f*Math.PI)*60,u*3,a>0&&a<.06?.75:1); } return; }
  // 黄色が広がり、ロゴの文字が拍で組み上がり、ボールが「ロ」に入る
  const r=lerp(78,2300,inC(clamp(e/.42)*.4+.6*clamp(e/.42))); if(e<.42){c.fillStyle=Y;c.beginPath();c.arc(dot[0],dot[1],r,0,TAU);c.fill();} else box(c,0,0,W,H,Y);
  const LW=860,kk=LW/328,ly=930,by=ly+57*kk,land=4*b,a=e-land, pul=a>0?1+.05*Math.exp(-a*7):1;
  c.save(); c.translate(540,ly); c.scale(pul,pul); c.translate(-540,-ly); logo(c,540,ly,LW,K,i=>e>.3?outB((e-(1+i*.5)*b)/.26):0,a>=0?1:0); c.restore();
  if(a<0){ const f=e/land; let x,y,rr; if(f<.45){ const q=f/.45; x=lerp(dot[0],540,q); y=lerp(dot[1],-320,outC(q)); rr=lerp(78,150,q);} else { const q=(f-.45)/.55; x=540; y=lerp(-320,by,q*q); rr=lerp(150,30*kk,q); } ball(c,x,y,rr,e*4); }
  else { const q=clamp(a/.5); if(q<1)ball(c,540,by,30*kk*pul,land*4,1,{se:1-inC(clamp((a-.12)/.38))}); ring(c,540,by,a/.55,90,1250,O,44); ring(c,540,by,(a-.08)/.6,90,1250,P,26); }
}

/* ---------- 並び ---------- */
// [番号, 絵, 小節数, 曲のもとの小節, 途中から始める小節, 揺れ[小節,拍,強さ]]
const PARTS=[]; const add=(id,fn,bars,from,skip,hits)=>PARTS.push({id,fn,bars,from,skip,hits});
add('open',sOpen,2,0,0,[[0,0,.05],[0,1,.04],[0,2,.04],[0,3,.04],[1,0,.03]]);
if(!opt.share){
  if(data.first)add('start',sStart,2,2,0,[[0,2,.035],[1,0,.035]]);
  if(MN>1)add('months',sMonths,MBAR+2,4,0,MO.map((m,i)=>[i*MSL,0,m[1]===MX?.06:.035]));
  if(DAYN>1)add('days',sDays,2,12,0,[[1,0,.03]]);
  if(STREAK>1)add('streak',sStreak,2,14,0,[[0,2.5,.03],[0,3.5,.05]]);
  if(DAYN>1&&BN>1)add('record',sRecord,4,16,0,[[0,0,.055],[0,1,.045],[3,0,.075]]);
  if(FAV&&FAV.attempts>1)add('spot',sSpot,4,20,0,[[0,2,.03],[2,2,.07]]);
}
add('sum',sSum,2+HOLD,24,0,[[2,0,.09]]);
add('road',sRoad,RB,28,0,[[1,1.1,.03]]);
if(!opt.share&&LV)add('level',sLevel,1.5,30.5,0,[[0,2.6,.03]]);
if(opt.share)add('end',sEnd,3,32,1,[[1,0,.03],[3,0,.05]]); else add('end',sEnd,4,32,0,[[0,0,.04],[0,2,.055],[3,0,.05]]);
let bar0=0; for(const q of PARTS){ q.at=bar0; bar0+=q.bars; }
const LEN=at(bar0)+.45, SC=PARTS.map(q=>[at(q.at),q.fn,at(q.skip)]);
// 画面が揺れる強い拍 [時刻, 強さ]
const HIT=[]; PARTS.forEach(q=>q.hits.forEach(h=>{ const k=h[0]-q.skip; if(k>=0)HIT.push([at(q.at+k,h[1]),h[2]]); }));
function draw(c,t){ t=clamp(t,0,LEN-.001); let i=SC.length-1; while(i&&t<SC[i][0]-1e-6)i--; let s=1,r=0; for(const h of HIT){ const d=t-h[0]; if(d>=0&&d<.6){ const e=Math.exp(-d*11); s+=h[1]*e; r+=h[1]*.16*e*Math.sin(d*46+.6); } }
  c.save(); if(s>1.0005){ c.translate(540,960); c.rotate(r); c.scale(s+Math.abs(r)*1.8,s+Math.abs(r)*1.8); c.translate(-540,-960); } SC[i][1](c,Math.max(0,t-SC[i][0])+SC[i][2]); c.restore(); }
async function init(){ MC={}; const mk=(n,o,rot)=>{const s=mkc(n,n);ball(s.getContext('2d'),n/2,n/2,n/2-.5,rot||0,1,o);return s;}, turn=(k,n,o)=>Array.from({length:k},(_,i)=>mk(n,o,i/k*TAU)); SV=[turn(12,96),turn(8,48,{lw:.055,soft:.34}),turn(32,180)]; SPR=[mk(320),mk(96),mk(48,{lw:.055,soft:.34})]; SPRY=mk(48,{lw:.055,soft:.35,fill:Y,shade:Y}); SPRB=mk(320,{fill:Y,shade:YD});
  let c=null; if(DAYN>1&&!opt.share){ IMT=mkc(W,H); c=IMT.getContext('2d'); for(let i=0;i<DAYN;i++){ const x=(i%DC)*CW,y=Math.floor(i/DC)*CH,s=String(i+1),w=CW*(s.length<2?.36:.73); box(c,x+GAP,y+GAP,CW-GAP*2,CH-GAP*2,Y); num(c,s,x+CW/2-w/2,y+CH*.14,w,CH*.72,K); }
  IM56=mkc(W,H); c=IM56.getContext('2d'); box(c,0,0,W,H,K); box(c,0,480,W,H-480,Y); fit(c,'ボールを',44,56,992,170,P); fit(c,'持った日',44,264,992,170,P); const ds=String(DAYN); num(c,ds,44,540,ds.length<2?480:ds.length<3?700:720,1320,K); fit(c,'日',786,1600,250,260,K); }
  B262=Array.from({length:BN},(_,i)=>{const v=Math.sin(i*127.1+3.7)*43758.5453;return[lerp(-60,1140,v-Math.floor(v))];}); buildDots();
  // 貼り付ける絵は、描くのが速い形に変えておく(できない端末ではそのまま使う)
  const im=async x=>{ try{ return await createImageBitmap(x); }catch(e){ return x; } };
  [IMT,IM56,IMO,IMY,SPR[0]]=await Promise.all([IMT,IM56,IMO,IMY,SPR[0]].map(x=>x&&im(x))); SV=await Promise.all(SV.map(v=>Promise.all(v.map(im)))); }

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
    squeak(t,m,d,v){ const g=env(t,.01,.05*v,d*.4,d*.5,dry); send(g,rev,.6); const o=osc('triangle',1750,t,d,g); o.frequency.linearRampToValueAtTime(2550,t+d*.5); o.frequency.linearRampToValueAtTime(2150,t+d); },
    pop(t,m,d,v){ const g=env(t,.003,.3*v,.01,.09,dry); const o=osc('sine',hz(m||72),t,.14,g); o.frequency.exponentialRampToValueAtTime(hz((m||72)+12),t+.07); send(g,rev,.15); }
  };
  return {play(e,w){ const f=I[e[1]]; if(f)f(Math.max(w,ctx.currentTime),e[2],e[3],e[4]); },master}; }

/* ---------- 楽譜 ---------- */
const SCORE=(()=>{ const s=[]; let OFF=0,LO=0,HI=0; const p=(bar,bt,i,m=0,d=.2,v=1)=>{ const x=bar+bt/4; if(x>=LO-1e-6&&x<HI-1e-6)s.push([+(at(bar+OFF,bt)).toFixed(4),i,m,d,v]); };
  const CH={Fm:[53,56,60,65],Db:[53,56,61,65],Ab:[51,56,60,63],Eb:[51,55,58,63],Bbm:[53,58,61,65],F:[53,57,60,65],C:[52,55,60,64]}, RT={Fm:41,Db:37,Ab:44,Eb:39,Bbm:46,F:41,C:36};
  const beat4=(bar,o={})=>{ const k=o.kick||[0,1.5,2.5]; k.forEach((x,i)=>p(bar,x,'kick',0,.2,i?.85:1)); [1,3].forEach(x=>{p(bar,x,'clap',0,.1,o.clap||.85); if(o.snare)p(bar,x,'snare',0,.1,.7);}); for(let i=0;i<8;i++)p(bar,i/2,'hat',0,.05,i%2?.95:.55); if(o.busy)for(let i=0;i<4;i++)p(bar,i+.75,'hat',0,.05,.4); if(o.open)[.5,2.5].forEach(x=>p(bar,x,'ohat',0,.2,.8)); };
  const groove=(bar,c,v=1)=>{ const r=RT[c]; [[0,0,.4],[.75,0,.2],[1.5,12,.2],[2,0,.35],[2.75,0,.2],[3.25,12,.2],[3.5,10,.2]].forEach(n=>p(bar,n[0],'bass',r+n[1],n[2]*b*1.6,v)); };
  const arp=(bar,c,oct,v,st=.5)=>{ const n=CH[c]; for(let i=0;i<4/st;i++)p(bar,i*st,'pluck',n[[0,2,3,1,2,3,1,2][i%8]]+oct,.16,v*(i%4?.7:1)); };
  const HOOK=[[[0,77,.6],[.75,75,.5],[1.5,72,.45],[2,75,.6],[2.75,72,.5],[3.5,68,.45]],[[0,73,.6],[.75,72,.5],[1.5,68,.4],[2,70,.8],[3,72,.7]],[[0,75,.6],[.75,72,.5],[1.5,75,.45],[2,80,.8],[3,79,.7]],[[0,75,.6],[.75,70,.5],[1.5,75,.45],[2,77,.5],[2.75,79,.5],[3.5,82,.45]]];
  const hook=(bar,i,v=1,o=0)=>HOOK[i].forEach(n=>p(bar,n[0],'lead',n[1]+o,n[2]*b,v));
  const four=(k,c,o={})=>{ for(let i=0;i<4;i++)p(k,i,'kick',0,.2,1); [1,3].forEach(x=>{p(k,x,'clap',0,.1,1);p(k,x,'snare',0,.1,.8);}); for(let i=0;i<4;i++)p(k,i+.5,'ohat',0,.2,.9); for(let i=0;i<8;i++)p(k,i/2+.25,'hat',0,.05,.5); const r=RT[c]; for(let i=0;i<8;i++)p(k,i/2,'bass',r+(i%2?12:0),b*.42,1); [[0,.6],[.75,.3],[1.5,.5],[2.5,.3],[3.25,.3]].forEach(x=>p(k,x[0],'stab',CH[c],x[1]*b,o.st||.85)); arp(k,c,12,.42,.25); };
  const MUSIC={open(){
  [0,1,2,3].forEach(i=>{ p(0,i,'ball',[1,1.06,.94,1.12][i],.3,1); p(0,i,'boom',0,1,.5); p(0,i,'stab',[[53,60,65],[53,60,65],[56,60,65],[58,63,67]][i],.2,.9); p(0,i,'bass',[41,41,44,46][i],.3,1); if(i)p(0,i-.5,'hat',0,.05,.7); });
  p(1,0,'ball',1,.3,1); p(1,0,'crash',0,1,.8); p(1,.5,'whoosh',5200,.35,.7); beat4(1,{clap:.7}); groove(1,'Fm'); p(1,0,'stab',CH.Fm,.5,1); [1.5,2.5].forEach(x=>p(1,x,'stab',CH.Fm,.14,.8)); [3,3.25,3.5,3.75].forEach((x,i)=>p(1,x,'snare',1+i*.06,.1,.5+i*.12));
  },start(){
  [2,3].forEach(k=>{ for(let i=0;i<4;i++)p(k,i,'ball',1,.3,.75); }); p(2,0,'sub',29,1.4,.9); p(2,0,'pad',CH.Fm,2*B-.2,1.3); p(2,1.3,'squeak',0,.14,1); p(2,1.45,'whoosh',6000,.4,1); p(2,2,'boom',0,1,.7); p(2,2,'stab',CH.Fm,.3,1); p(3,0,'boom',0,1,.7); p(3,0,'stab',CH.Db,.3,1); p(3,0,'sub',37,1,.8);
  [0,.75,1.5,2.25,3].forEach((x,i)=>{p(2,x+.5>3.9?3.5:x+.5,'pluck',[65,68,72,75,77][i],.2,.6);p(3,x,'pluck',[77,75,72,68,73][i],.2,.7);}); for(let i=0;i<16;i++)p(3,i/4,'hat',0,.05,.25+i*.035); p(3,2.6,'rise',0,1.4*b,.9); p(3,2.9,'whoosh',7000,1.1*b,.9);
  },months(){
  // 月が変わるたびに音が増える
  const SEQ=['Fm','Db','Ab','Eb','Fm','Db'], ch=k=>SEQ[k%6], K1=4+MBAR;
  for(let k=0;k<MBAR;k++){ const c=ch(k),z=MBAR>1?k/(MBAR-1)*5:5; groove(4+k,c); beat4(4+k,{busy:z>1,open:z>2,snare:z>3}); if(z>1)arp(4+k,c,12,.5+.06*z,z>3?.25:.5); }
  MO.forEach((m,i)=>{ const k=4+i*MSL,c=ch(Math.floor(i*MSL)),top=m[1]===MX,late=i>MN*.6; p(k,0,'boom',0,1,top?.95:.6); p(k,0,'crash',0,1,top?.8:.4); p(k,0,'stab',CH[c],.35,1.1); if(MSL===1){ p(k,1.5,'stab',CH[c],.14,.8); if(i)p(k,2.75,'stab',CH[c].map(x=>x+(late?12:0)),.14,.65); } p(k,4*MSL-.45,'whoosh',5200,.45*b,.55); for(let j=0;j<6;j++)p(k,.06+j*.17,'tick',.8+j*.09,.05,.45); });
  ['Ab','Eb'].forEach((c,i)=>{ const k=K1+i; p(k,0,'stab',CH[c],.4,1); p(k,2,'stab',CH[c],.2,.8); groove(k,c,.9); beat4(k,{busy:1,open:1}); }); p(K1,0,'crash',0,1,.5);
  const J=Math.min(1.5,6/MN),SC=[63,68,70,72,75,77,80,82,84]; MO.forEach((m,i)=>{ const n=SC[Math.round(m[1]/MX*8)],x=(i+1)*J; p(K1,x,'ball',1+i*.25/MN,.3,.7); p(K1,x,'bell',n,.5,1); p(K1,x,'pop',n-12,.1,.5); }); p(K1+1,2.2,'rise',0,1.8*b,1); [3,3.25,3.5,3.75].forEach((x,i)=>p(K1+1,x,'tom',1.5-i*.2,.2,.8));
  },days(){
  const T=Math.min(56,DAYN); for(let i=0;i<T;i++)p(12,i*3.55/T,'tick',.7+i/T*.9,.05,.55+.5*(i%7===0)); p(12,0,'pad',CH.Fm,B,1.2); p(12,0,'sub',29,1.5,.9); [0,1,2,3].forEach(i=>p(12,i,'kick',0,.2,.8)); for(let i=0;i<8;i++)p(12,i/2,'bass',41,.12,.5+i*.05);
  p(13,0,'boom',0,1,.9); p(13,0,'crash',0,1,.7); p(13,0,'stab',CH.Db,.5,1.2); groove(13,'Db'); beat4(13,{busy:1,snare:1}); [1.5,2.75].forEach(x=>p(13,x,'stab',CH.Db,.14,.8)); for(let i=0;i<7;i++)p(13,i*.12,'tick',1.6-i*.08,.05,.6);
  },streak(){
  const T=Math.min(12,STREAK),SCL=[65,67,68,70,72,75,77,79,80,82,84,87]; for(let i=0;i<T;i++){ const m=SCL[Math.round(i*(T<=6?5:11)/Math.max(1,T-1))],x=i*3/T; p(14,x,'ball',1+i/T*.42,.3,.95); p(14,x,'stab',[m-12,m-5,m],.14,1); p(14,x,'pluck',m+12,.2,.9); p(14,x,'kick',0,.2,.8); p(14,x,'bass',m-24,.18,.9); } p(14,3,'whoosh',5000,.5*b,.8); p(14,3.5,'boom',0,1,1); p(14,3.5,'crash',0,1,.8); p(14,3.5,'stab',[56,60,65,72,77],.9,1.2); groove(15,'Eb'); beat4(15,{open:1,snare:1}); p(15,0,'stab',CH.Eb,.2,1); p(15,1.5,'stab',CH.Eb,.14,.9);
  for(let i=0;i<6;i++)p(15,i/2,'pop',[67,70,75,79,82,87][i],.1,.55); [3,3.25,3.5,3.75].forEach((x,i)=>p(15,x,'snare',1,.1,.6+i*.13));
  },record(){
  p(16,0,'boom',0,1,1.1); p(16,0,'crash',0,1,.9); p(16,0,'sub',29,b*.9,1.1); p(16,0,'stab',[41,53,60,65],.3,1.2); p(16,1,'boom',0,1,1); p(16,1,'sub',29,b*1.8,1.1); p(16,1,'stab',[41,53,60,68],.4,1.2); p(16,3,'clap',0,.1,1); p(16,3,'snare',0,.1,1); for(let i=0;i<8;i++)p(16,2+i/4,'hat',0,.05,.4+i*.06); p(16,3.25,'whoosh',6000,.75*b,.8);
  const TK=Math.min(88,BN); for(let i=0;i<TK;i++){ const u=(-.25+Math.sqrt(.0625+3*i/TK))/1.5; p(17,u*8,'tick',.75+u*.9,.05,.42+.2*u); }
  [17,18].forEach((k,j)=>{ p(k,0,'sub',j?32:29,b*1.6,1); p(k,2.5,'sub',j?34:29,b*1.2,.95); p(k,0,'kick',0,.2,1); p(k,2.5,'kick',0,.2,.9); p(k,2,'snare',0,.1,1); p(k,2,'clap',0,.1,.9); for(let i=0;i<(j?16:8);i++)p(k,i*(j?.25:.5),'hat',0,.05,.5); p(k,0,'pad',j?CH.Db:CH.Fm,B-.1,1.3); }); for(let i=0;i<16;i++)p(18,2+i/8,'snare',1+i*.015,.1,.16+i*.042); p(17,0,'tone',41,2*B,1.1); p(18,0,'rise',0,B,1.1);
  p(19,0,'boom',0,1,1.3); p(19,0,'crash',0,1,1); p(19,0,'sub',29,b*2,1.1); p(19,0,'stab',[41,53,60,65,72,77],.9,1.3); p(19,1.5,'kick',0,.2,.9); p(19,2,'snare',0,.1,1); p(19,2,'clap',0,.1,1); p(19,2.5,'stab',[41,53,60,68],.16,1.1); p(19,3,'stab',[41,53,60,65],.16,1.1); p(19,3,'kick',0,.2,1); p(19,3,'sub',29,.3,1);
  },spot(){
  // 静かな1本 → だんだん速く → 合計
  [0,1,2].forEach(i=>p(20,i,'gym',1,.4,1.3)); p(20,.05,'pad',[56,60,63],1.2*B,.6); p(20,2,'boom',0,1,.7); p(20,2,'stab',[44,56,60,63],.25,.9); p(20,2.7,'squeak',0,.12,.6); p(20,3,'whoosh',2600,.45,.6); [72,75,80,84].forEach((m,i)=>p(20,3+i*.5,'bell',m,1.2,.4)); p(21,1,'net',0,.5,1.25);
  p(21,1,'pad',[51,55,58,63],1.2*B,1.2); p(21,1,'rise',0,5*b,1.2); p(21,1,'tone',44,5*b,1.2); [2,3].forEach(x=>{p(21,x,'kick',0,.2,.75);p(21,x,'net',0,.4,.6);}); [0,.5,1,1.25,1.5,1.75].forEach(x=>p(22,x,'kick',0,.2,.8)); [2.5,3.5].forEach(x=>p(21,x,'net',0,.4,.45)); [0,.5,1].forEach(x=>p(22,x,'net',0,.3,.45));
  for(let i=0;i<20;i++)p(21,1+i*.25,'pluck',[56,60,63,68,72][i%5]+(i>9?12:0),.12,.45+i*.03); for(let i=0;i<16;i++)p(22,i/8,'snare',1+i*.02,.1,.15+i*.045); for(let i=0;i<14;i++)p(21,2+i*.3,'ball',1+i*.02,.2,.35);
  p(22,2,'boom',0,1,1.2); p(22,2,'crash',0,1,.9); [0,.16,.32,.48].forEach((x,i)=>p(22,2+x,'tom',.8+i*.15,.2,.8)); p(22,2,'stab',[44,51,56,60,63],1,1.3); p(22,2,'sub',32,b*1.6,1); p(22,3,'clap',0,.1,1); p(22,3.5,'kick',0,.2,.9); groove(23,'Eb'); beat4(23,{open:1,snare:1}); p(23,0,'stab',CH.Eb.concat(67),.5,1.1); p(23,1.5,'stab',CH.Eb,.14,.9); [70,75,79].forEach((m,i)=>p(23,1.5+i*.5,'lead',m,.4*b,.7)); p(23,3,'whoosh',900,b,.7);
  },sum(){
  [0,1].forEach(i=>p(24,i,'gym',1,.4,1)); p(24,0,'pad',[49,56,61,65],B,1.1); p(25,0,'pad',[51,58,63,67],B*.93,1.5); p(24,1,'bell',77,1.2,.4); p(24,2,'bell',80,1.2,.45); p(24,2,'gym',1,.4,.6);
  [0,1,2,3,4].forEach(i=>p(24,3.6+i*.24,'pop',65+i*3,.1,.7)); for(let i=0;i<4;i++)p(25,i*.5,'kick',0,.2,.6+i*.06); for(let i=0;i<4;i++)p(25,2+i*.25,'kick',0,.2,.75); for(let i=0;i<12;i++)p(25,i<4?i*.5:2+(i-4)*.1875,'snare',1+i*.03,.1,.22+i*.055); for(let i=0;i<15;i++)p(25,i*.25,'pluck',[61,65,68,73,75][i%5]+(i>7?12:0),.12,.5+i*.045); p(24,3.2,'rise',0,4.55*b,1.3); p(24,3.6,'tone',49,4.1*b,1.5);
  p(26,0,'boom',0,1,1.4); p(26,0,'crash',0,1,1.1); ['Fm','Db'].forEach((c,i)=>{ four(26+i,c); hook(26+i,i); }); [0,2].forEach(x=>{p(26,x,'bell',89,1,.5);p(27,x,'bell',92,1,.5);}); p(HOLD>1?27:26,2.8,'whoosh',700,1.15*b,1);
  },road(){
  ['Ab','Eb'].forEach((c,i)=>{ four(28+i,c); hook(28+i,i+2); }); if(RB>2)four(30,'Bbm');
  p(28,0,'boom',0,1,1); p(28,0,'crash',0,1,.8); for(let i=0;i<8;i++)p(28,1.5+i*.42,'tick',.9+i*.08,.05,.6); p(29,1.1,'ball',1,.3,1.1); p(29,1.1,'boom',0,1,.7); p(28,.9,'whoosh',6500,1.6*b,.9); p(28,1,'rise',0,4*b,.7); p(29,1.9,'ball',1.08,.3,.6); p(29,1.1,'bell',87,1,.8); p(29,1.1,'bell',91,1,.6);
  },level(){
  four(30,'Bbm'); HOOK[0].slice(0,3).forEach(n=>p(30,n[0],'lead',n[1],n[2]*b,1)); p(30,1.8,'whoosh',6500,.6*b,.8); [58,61,65,70,73,77,82,85,89].forEach((m,i)=>p(30,2+i*.27,'lead',m,.22*b,.75)); p(31,.6,'boom',0,1,1); p(31,.6,'crash',0,1,.7); p(31,.6,'stab',CH.Eb.concat(70,75),1.2*b,1.2); [0,1,2,3].forEach(i=>p(31,i,'kick',0,.2,1)); [1,3].forEach(x=>p(31,x,'clap',0,.1,1)); for(let i=0;i<8;i++){p(31,i/2,'bass',39+(i%2?12:0),b*.42,1);p(31,i/2,'hat',0,.05,.7);} [2,2.5,3,3.25,3.5,3.75].forEach((x,i)=>p(31,x,'snare',1+i*.05,.1,.5+i*.1)); p(31,2,'rise',0,2*b,.9);
  },end(){
  four(32,'Db',{st:.7}); p(32,0,'boom',0,1,.9); p(32,0,'crash',0,1,.7); p(32,1,'whoosh',900,b,.8); p(32,2,'ball',1,.3,1.2); p(32,2,'boom',0,1,1.1); p(32,2,'crash',0,1,.9); [[0,77],[.75,75],[1.5,73],[2,80]].forEach(n=>p(32,n[0],'lead',n[1],.5*b,1)); p(32,3,'lead',79,.8*b,1);
  four(33,'Eb',{st:.7}); [[0,75],[.75,77],[1.5,79],[2,82]].forEach(n=>p(33,n[0],'lead',n[1],.55*b,1)); p(33,3,'lead',79,.8*b,.9); p(33,.6,'ball',1,.3,.9); p(33,1.6,'ball',1.05,.3,.6);
  p(34,0,'boom',0,1,.8); p(34,0,'whoosh',5200,.5,.9); p(34,0,'pad',[49,56,61,65,68],B*.5,1.5); p(34,2,'pad',[51,58,63,67,70],B*.5,1.8); p(34,0,'sub',25,b*1.8,.9); p(34,2,'sub',27,b*1.7,.9); [68,72,73,75,79,80].forEach((m,i)=>{p(34,1+i*.5,'tom',.8+i*.12,.2,.8);p(34,1+i*.5,'stab',[m-12,m-5,m],.13,.9);p(34,1+i*.5,'pluck',m+12,.2,.8);}); for(let i=0;i<8;i++)p(34,3+i/8,'snare',1+i*.02,.1,.25+i*.07); p(34,1.5,'rise',0,2.5*b,1);
  p(35,0,'net',0,.5,1.2); p(35,0,'ball',1,.3,1.2); p(35,0,'boom',0,1,1.3); p(35,0,'crash',0,1,1.1); p(35,0,'sub',29,b*4,1); p(35,0,'stab',[41,53,57,60,65,69,72],b*3,1.3); p(35,0,'pad',[53,57,60,65,69],b*3.6,1.6); [77,81,84,89].forEach((m,i)=>p(35,i*.25,'bell',m,1.8,.7));
  }};
  PARTS.forEach(q=>{ LO=q.from+q.skip; HI=q.id==='end'?99:q.from+q.skip+q.bars; OFF=q.at-LO; MUSIC[q.id](); });
  return s.sort((a,z)=>a[0]-z[0]); })();
return {len:LEN,fonts:['400 40px "Anton"','400 40px "Dela Gothic One"'],init,draw,score:SCORE,synth,parts:PARTS.map(q=>[q.id,at(q.at)])};
};
