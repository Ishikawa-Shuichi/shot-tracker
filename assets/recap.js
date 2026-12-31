/* 1年のふりかえり(動画風の全画面再生)。index.html から、押した人にだけ読み込まれる。
   - 画面はすべて「再生時刻 t(秒)」だけで決まる(seekで同じ絵が必ず再現できる)。一時停止・前後への移動・動画への書き出しが同じ仕組みで済む。
   - 使い方: ShotRecap.play(data, {name, onClose})。data はサーバーの getYearRecap の返り値。
   - 記録が少ない人には、成り立たない場面(月の比較・場所の確率など)を出さない。 */
(function(){
'use strict';
var Y='#FFD400', K='#0B0C0F', O='#FF5A1F', W='#F4F5F7';
var LOGO='<g transform="translate(0 0)"><path d="M0 0L36 8V34L0 26ZM0 34L36 42V67L0 59ZM0 72H40L67 0H100L62 100H0Z"/></g><g transform="translate(114 0)"><path d="M4 30H80V74H100V100H0V74H50V56H4Z"/></g><g transform="translate(228 0)"><path d="M0 37H100V66H0Z"/></g><g transform="translate(0 114)"><path d="M0 0H33V26L100 47V82L33 60V100H0Z"/></g><g transform="translate(114 114)"><path d="M0 0H100V100H0Z"/></g><g transform="translate(228 114)"><path d="M20 0H100V29L63 100H11L60 29H42L31.3 64H.3ZM60 -27H76V-6H60ZM84 -27H100V-6H84Z"/></g>';
function logo(){ return '<svg class="rc-logo" viewBox="0 0 328 214" aria-label="シュートログ"><g fill="currentColor">'+LOGO+'</g><circle class="rc-logoball" cx="164" cy="164" r="30" fill="'+O+'"/></svg>'; }
// 縫い目: 縦横の線の交わる所に向かって左右の曲線がすぼまり、上下に行くほど開く
function ball(fill, line){ return '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="'+fill+'"/><g fill="none" stroke="'+line+'" stroke-width="3.4"><path d="M50 2V98M2 50H98M17 15Q46 50 17 85M83 15Q54 50 83 85"/></g></svg>'; }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function comma(n){ return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g,','); }
// 桁が増えても画面からはみ出さないように、数字の大きさを文字数で決める(単位は画面幅の1%)
function fit(s,max,w){ s=String(s); var len=0; for(var i=0;i<s.length;i++) len+=/[,.]/.test(s[i])?.36:.86; return 'font-size:calc(var(--u)*'+Math.min(max,Math.round(w/len*10)/10)+')'; }
function md(d){ var p=d.split('-'); return Number(p[1])+'月'+Number(p[2])+'日'; }
function clamp(x){ return x<0?0:x>1?1:x; }
function outCubic(x){ x=clamp(x); return 1-Math.pow(1-x,3); }
function outBack(x){ x=clamp(x); var c=1.9; return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2); }
function inOut(x){ x=clamp(x); return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2; }
// 落ちて弾む: 0→1 で床に着いて止まる
function bounce(x){ x=clamp(x); var n=7.5625,d=2.75; if(x<1/d) return n*x*x; if(x<2/d){x-=1.5/d;return n*x*x+.75;} if(x<2.5/d){x-=2.25/d;return n*x*x+.9375;} x-=2.625/d; return n*x*x+.984375; }

// 1年の記録から「タイプ」を1つ決める。上から順に、いちばんその人らしい特徴を選ぶ(どれもほめ言葉。少なさには触れない)
function typeOf(d){
  var fav=d.favorite, spotTotal=d.spotTotal||0, best=d.days.reduce(function(a,b){return b.attempts>a?b.attempts:a;},0);
  if(d.total<100) return ['はじまりの1本','最初の1本を打った人だけが、\n次の1本を打てる。'];
  if(d.bestStreak>=7) return ['毎日コツコツ型',d.bestStreak+'日つづけて打った。\nつづける力が、いちばんの武器。'];
  if(d.total>=3000) return ['シュートマシン','1年で'+comma(d.total)+'本。\n打った数は、うそをつかない。'];
  if(fav && spotTotal && fav.attempts/spotTotal>=.5) return ['ひとすじ職人',fav.name+'を'+comma(fav.attempts)+'本。\nここぞの1か所を持つ人は強い。'];
  if(best>=200) return ['一日集中型','1日で'+comma(best)+'本打った日がある。\n火がついたら、止まらない。'];
  return ['どこからでも型','いろいろな場所から打ってきた。\nどこでボールをもらっても、打てる。'];
}

function buildScenes(d, name){
  if(!d.total) return buildGuestScenes(d, name);
  var S=[];
  var n=esc(name||'きみ'), long=String(name||'').length>8;
  var best=d.days.reduce(function(a,b){return !a||b.attempts>a.attempts?b:a;},null);
  var activeMonths=d.months.filter(function(v){return v>0;}).length;

  S.push({bg:Y,fg:K,dur:4.5,mood:0,sfx:[[.6,'thud',1],[1.06,'thud',.6],[1.29,'thud',.35],[1.5,'pop',.5]],html:'<div class="rc-mid">'+logo()+'<div class="rc-year" data-a="up,1.5"><b>'+d.year+'</b></div><div class="rc-h'+(long?' rc-long':'')+'" data-a="up,1.8">'+n+'の1年</div></div>',
    draw:function(t,el){ var b=el.querySelector('.rc-logoball'); b.setAttribute('cy',164-330*(1-bounce((t-.15)/1.25))); }});

  if(d.first) S.push({bg:O,fg:K,dur:4.5,mood:1,sfx:[[.7,'pop',.6]],html:'<div class="rc-top"><div class="rc-h" data-a="up,.35">はじまりは、</div><div class="rc-date" data-a="up,.7"><b style="'+fit(md(d.first.date).replace(/\D/g,''),29,58)+'">'+Number(d.first.date.slice(5,7))+'</b><i>月</i><b style="'+fit(md(d.first.date).replace(/\D/g,''),29,58)+'">'+Number(d.first.date.slice(8))+'</b><i>日</i></div>'+(d.first.spot?'<p data-a="up,1.5">最初の1本は、'+esc(d.first.spot)+'から。</p>':'')+'</div><div class="rc-roll">'+ball(Y,K)+'</div>',
    draw:function(t,el){ var x=outCubic((t-.2)/2.6), r=el.querySelector('.rc-roll'); r.style.transform='translateX('+(-115+x*115)+'%) rotate('+(-300+x*300+t*3)+'deg)'; }});

  S.push({bg:K,fg:'#fff',dur:5.5,mood:2,sfx:pileSfx(d.total).concat([[2.6,'ding',.8]]),html:'<canvas class="rc-pile"></canvas><div class="rc-top"><div class="rc-h" data-a="up,.35">この1年で<br>打ったシュートは</div><div class="rc-num" style="color:'+Y+'" data-a="fade,.6"><b class="rc-count" style="'+fit(comma(d.total),25,72)+'"></b><i>本</i></div><p data-a="up,2.7">ボールを1列に並べると、約'+lengthText(d.total)+'。</p></div>',
    draw:function(t,el){ el.querySelector('.rc-count').textContent=comma(d.total*outCubic((t-.6)/2)); drawPile(el.querySelector('canvas'),t-.5,Math.round(Math.max(6,Math.min(64,d.total/40))),el.querySelector('p')); }});

  if(activeMonths>=2){
    var from=d.months.findIndex(function(v){return v>0;}), to=11; while(!d.months[to]) to--;
    var ms=d.months.slice(from,to+1), top=ms.indexOf(Math.max.apply(null,ms)), max=ms[top];
    S.push({bg:Y,fg:K,dur:6,mood:2,sfx:hopSfx(ms.length,top).concat([[3,'ding',1]]),html:'<div class="rc-top"><div class="rc-h" data-a="up,.35">いちばん打った月は</div><div class="rc-date" data-a="pop,3"><b>'+(from+top+1)+'</b><i>月</i></div></div><div class="rc-bars">'+ms.map(function(v,i){return '<div class="rc-bar'+(i===top?' is-top':'')+'"><s></s><em>'+(from+i+1)+'</em></div>';}).join('')+'<span class="rc-hop">'+ball(O,K)+'</span></div>'+'<div class="rc-foot" data-a="up,3.3">'+comma(max)+'本</div>',
      draw:function(t,el){
        var bars=el.querySelectorAll('.rc-bar'), box=el.querySelector('.rc-bars'), H=box.clientHeight-26, hop=el.querySelector('.rc-hop'), size=hop.offsetWidth, tops=[], xs=[];
        bars.forEach(function(b,i){ var h=Math.max(4,ms[i]/max*(H-size*1.9))*outBack((t-.5-i*.08)/.6); b.firstChild.style.height=h+'px'; tops.push(h); xs.push(b.offsetLeft+b.offsetWidth/2); b.classList.toggle('lit',i===top&&t>2.9); });
        // ボールが左から棒の上をはねていき、最後にいちばん高い棒へ乗る
        var path=[]; for(var i=0;i<ms.length;i++) path.push(i); for(i=ms.length-2;i>=top;i--) path.push(i);
        var step=1.7/Math.max(1,path.length-1), k=(t-1.2)/step, a=Math.floor(k), f=k-a, x,y;
        if(k<0){ x=xs[0]; y=tops[0]+(1-clamp((t-.8)/.4))*H; } else if(a>=path.length-1){ x=xs[top]; y=tops[top]+Math.abs(Math.sin((k-path.length+1)*step*5))*H*.16*Math.exp(-(k-path.length+1)*step*2.2); }
        else { x=xs[path[a]]+(xs[path[a+1]]-xs[path[a]])*f; y=tops[path[a]]+(tops[path[a+1]]-tops[path[a]])*f+4*f*(1-f)*H*.13; }
        hop.style.transform='translate('+(x-size/2)+'px,'+(-y-26)+'px) rotate('+(k*70)+'deg)'; hop.style.opacity=t>.8?1:0;
      }});
  }

  if(d.days.length>=2) S.push({bg:W,fg:K,dur:6,mood:2,sfx:tickSfx(d.days.length).concat([[3,'ding',1]]),html:'<div class="rc-top"><div class="rc-h" data-a="up,.35">ボールを持った日</div><div class="rc-num" data-a="up,.6"><b class="rc-count"></b><i>日</i></div></div>'+calendarHtml(d,best)+'<div class="rc-foot2" data-a="up,3.1">いちばん打ったのは、<br><strong>'+md(best.date)+'の'+comma(best.attempts)+'本</strong></div>',
    draw:function(t,el){ el.querySelector('.rc-count').textContent=Math.round(d.days.length*inOut((t-.8)/1.9)); var on=el.querySelectorAll('.rc-cal .on'), m=on.length; on.forEach(function(c,i){ var p=clamp((t-.8-1.9*i/m)/.25); c.style.backgroundColor=p>0?O:''; c.style.transform='scale('+(p>0?1+.7*Math.sin(p*Math.PI):1)+')'; });
      var bx=el.querySelector('.rc-cal .best'), q=outBack((t-3)/.5); if(bx&&t>3){ bx.style.backgroundColor=K; bx.style.transform='scale('+(1+.55*q)+')'; } }});

  if(d.favorite) { var f=d.favorite, hot=d.sure&&d.sure.name!==f.name?d.sure:null;
    S.push({bg:O,fg:K,dur:6,mood:2,sfx:shotSfx(),html:'<div class="rc-top"><div class="rc-h" data-a="up,.35">いちばん通った場所</div><div class="rc-spot'+(f.name.length>7?' rc-long':'')+'" data-a="up,.65">'+esc(f.name)+'</div><div class="rc-pair" data-a="up,1.1"><span><b style="'+fit(comma(f.attempts)+f.pct,13,58)+'">'+comma(f.attempts)+'</b>本</span><span><b style="'+fit(comma(f.attempts)+f.pct,13,58)+'">'+f.pct+'</b>%</span></div>'+(hot?'<p data-a="up,3.6">いちばん入ったのは、'+esc(hot.name)+'<br><strong>'+hot.pct+'%</strong></p>':'')+'</div>'+courtHtml(f),
      draw:function(t,el){ drawShots(el,t,f); }}); }

  if(d.team.people>=2&&d.team.total>d.total) S.push({bg:K,fg:'#fff',dur:5.5,mood:1,sfx:[[2.6,'ding',.9]],html:'<div class="rc-top"><div class="rc-h" data-a="up,.35">チームみんなで</div><div class="rc-num" data-a="up,.6"><b class="rc-count" style="'+fit(comma(d.team.total),25,72)+'"></b><i>本</i></div><p data-a="up,2.6">そのうち<strong style="color:'+Y+'">'+comma(d.total)+'本</strong>は、<br>'+n+'が打った。</p></div>'+teamHtml(d),
    draw:function(t,el){ el.querySelector('.rc-count').textContent=comma(d.team.total*outCubic((t-.6)/1.8)); var c=el.querySelectorAll('.rc-dots i'), N=c.length, mine=Number(el.querySelector('.rc-dots').dataset.mine);
      c.forEach(function(x,i){ x.style.opacity=clamp((t-.5-i/N*1.5)/.2); var p=i<mine?clamp((t-2.6-i/Math.max(1,mine)*.7)/.3):0; x.style.backgroundColor=p>0?Y:''; x.style.transform='scale('+(1+.5*Math.sin(p*Math.PI))+')'; }); }});

  var ty=typeOf(d);
  S.push({bg:Y,fg:K,dur:5,mood:3,sfx:[[1.35,'stamp',1]],html:'<div class="rc-mid"><div class="rc-h" data-a="up,.35">'+n+'の'+d.year+'年は</div><div class="rc-type'+(ty[0].length>7?' rc-long':'')+'" data-a="stamp,1.1">'+esc(ty[0])+'</div><p data-a="up,2">'+esc(ty[1]).replace(/\n/g,'<br>')+'</p></div><div class="rc-corner">'+ball(O,K)+'</div>',
    draw:function(t,el){ el.querySelector('.rc-corner').style.transform='rotate('+(t*14)+'deg) scale('+(1+.05*Math.exp(-Math.max(0,t-1.35)*4)*(t>1.35?Math.sin((t-1.35)*30):0))+')'; }});

  var cells=[['打った本数',comma(d.total),'本'],['ボールを持った日',d.days.length,'日']];
  if(d.bestStreak>=2) cells.push(['最長の連続',d.bestStreak,'日']);
  if(d.level) cells.push(['レベル','Lv.'+d.level,'']);
  if(d.days.length>=2) cells.push(['1日の最多',comma(best.attempts),'本']);
  if(d.favorite) cells.push([d.favorite.name,d.favorite.pct,'%']);
  S.push({bg:W,fg:K,dur:4.5,mood:4,last:true,html:'<div class="rc-card">'+logo()+'<div class="rc-cname" data-a="up,.5">'+n+'の'+d.year+'年</div><div class="rc-ctype" data-a="up,.6">'+esc(ty[0])+'</div><dl>'+cells.map(function(c,i){return '<div data-a="up,'+(.7+i*.09).toFixed(2)+'"><dt>'+esc(c[0])+'</dt><dd><b style="'+fit(c[1],9.4,29)+'">'+esc(c[1])+'</b>'+c[2]+'</dd></div>';}).join('')+'</dl><div class="rc-bye" data-a="up,1.6">'+(d.year+1)+'年も、打とう。</div></div><div class="rc-end" data-a="up,2.1"><span>この画面をスクショして、仲間に見せよう</span><div><button type="button" class="rc-again">もう一度見る</button><button type="button" class="rc-close2">とじる</button></div></div>'});
  return S;
}
// まだ1本も記録していない人に見せる版。個人の数字が無いので、チームの1年を見せて、最後に「1本目」へ誘う
function buildGuestScenes(d, name){
  var S=[], N=d.team.people, shown=Math.min(N,24), cols=N>15?5:4;
  S.push({bg:Y,fg:K,dur:4.5,mood:0,sfx:[[.6,'thud',1],[1.06,'thud',.6],[1.29,'thud',.35],[1.5,'pop',.5]],html:'<div class="rc-mid">'+logo()+'<div class="rc-year" data-a="up,1.5"><b>'+d.year+'</b></div><div class="rc-h" data-a="up,1.8">チームの1年</div></div>',
    draw:function(t,el){ el.querySelector('.rc-logoball').setAttribute('cy',164-330*(1-bounce((t-.15)/1.25))); }});
  S.push({bg:K,fg:'#fff',dur:5.5,mood:2,sfx:pileSfx(d.team.total).concat([[2.6,'ding',.8]]),html:'<canvas class="rc-pile"></canvas><div class="rc-top"><div class="rc-h" data-a="up,.35">この1年で<br>チームが打ったのは</div><div class="rc-num" style="color:'+Y+'" data-a="fade,.6"><b class="rc-count" style="'+fit(comma(d.team.total),25,72)+'"></b><i>本</i></div><p data-a="up,2.7">ボールを1列に並べると、約'+lengthText(d.team.total)+'。</p></div>',
    draw:function(t,el){ el.querySelector('.rc-count').textContent=comma(d.team.total*outCubic((t-.6)/2)); drawPile(el.querySelector('canvas'),t-.5,Math.round(Math.max(6,Math.min(64,d.team.total/40))),el.querySelector('p')); }});
  var balls=''; for(var i=0;i<shown;i++) balls+='<i>'+ball(Y,K)+'</i>';
  S.push({bg:O,fg:K,dur:6,mood:2,sfx:tickSfx(shown).concat([[3.2,'ding',1]]),html:'<div class="rc-top"><div class="rc-h" data-a="up,.35">打ったのは、</div><div class="rc-num" data-a="up,.6"><b class="rc-count"></b><i>人</i></div><div class="rc-h" data-a="up,3.4">'+(N+1)+'人目は、あなた。</div></div><div class="rc-team" style="grid-template-columns:repeat('+cols+',1fr)">'+balls+'<i class="rc-you"></i></div>',
    draw:function(t,el){ el.querySelector('.rc-count').textContent=Math.round(N*inOut((t-.8)/1.9)); el.querySelectorAll('.rc-team i').forEach(function(x,k){ var you=k===shown, q=you?outBack((t-3.2)/.5):outBack((t-.8-1.9*k/shown)/.35); x.style.transform='scale('+(q*(you?1+.07*Math.sin(Math.max(0,t-3.7)*5):1))+')'; x.style.opacity=q>0?1:0; }); }});
  S.push({bg:Y,fg:K,dur:5,mood:3,sfx:[[1.35,'stamp',1]],html:'<div class="rc-mid"><div class="rc-h" data-a="up,.35">'+(d.year+1)+'年は、</div><div class="rc-type" data-a="stamp,1.1">あなたの番</div><p data-a="up,2">入っても、外れても、<br>1本は1本。</p></div><div class="rc-corner">'+ball(O,K)+'</div>',
    draw:function(t,el){ el.querySelector('.rc-corner').style.transform='rotate('+(t*14)+'deg) scale('+(1+.05*Math.exp(-Math.max(0,t-1.35)*4)*(t>1.35?Math.sin((t-1.35)*30):0))+')'; }});
  S.push({bg:W,fg:K,dur:4.5,mood:4,last:true,html:'<div class="rc-card">'+logo()+'<div class="rc-cname" data-a="up,.5">'+esc(name||'あなた')+(name?'さん':'')+'へ</div><div class="rc-bye" data-a="up,.8">最初の1本を、<br>待ってる。</div><p data-a="up,1.3">1本記録すると、あなただけの1年が始まります。'+(d.year+1)+'年の終わりには、あなたの動画ができます。</p></div><div class="rc-end" data-a="up,2.1"><div><button type="button" class="rc-close2">1本目を打つ</button><button type="button" class="rc-again">もう一度見る</button></div></div>'});
  return S;
}
// ---- 効果音の時刻(絵の動きと同じ式から出す) ----
function pileSfx(total){ var a=[]; for(var i=0;i<10;i++) a.push([1.1+i*.22,'thud',.28]); return a.slice(0,Math.max(3,Math.min(10,Math.round(total/150)))); }
function hopSfx(n,top){ var hops=n-1+(n-1-top), step=1.7/Math.max(1,hops), a=[]; for(var i=0;i<=hops;i++) a.push([1.2+i*step,'hop',.55,i/Math.max(1,hops)]); return a; }
function tickSfx(n){ var m=Math.min(16,n), a=[]; for(var i=0;i<m;i++) a.push([.85+1.9*i/m,'hop',.3,i/m]); return a; }
function shotSfx(){ var a=[]; for(var i=0;i<4;i++) for(var k=0;k<2;k++){ var t=1.6+i*.42+k*1.68+.8; if(t<5.6) a.push([t,'swish',.6]); } return a; }

// ---- 音楽 ----
// 音源ファイルは使わず、その場で合成する(自作なので権利の心配がなく、読み込みも増えない)。
// 楽譜 = [時刻, 種類, 高さ, 長さ, 強さ] の並び。120BPM(1拍0.5秒・1小節2秒)。場面の mood で楽器を足し引きする:
//   0=静かに始まる 1=リズムが入る 2=全部 3=ためてから決める 4=終わりの和音
function buildScore(scenes){
  var N=[], end=scenes[scenes.length-1].at, ROOT=[41,43,40,45], CH=[[65,69,72],[67,71,74],[64,67,71],[69,72,76]], ARP=[0,1,2,1,3,2,1,2];
  function moodAt(t){ for(var i=scenes.length-1;i>0;i--) if(t>=scenes[i].at-1e-6) return scenes[i]; return scenes[0]; }
  for(var s=0;s*.25<end-1e-6;s++){ // 8分音符ごと
    var t=s*.25, sc=moodAt(t), m=sc.mood, lt=t-sc.at, bar=Math.floor(t/2)%4, e=s%8, ch=CH[bar], roll=m===3&&lt<1.25;
    if(!roll){ var k=ARP[e], n=k===3?ch[0]+12:ch[k]; N.push([t,'pluck',n+(m===2&&bar%2?0:0),.3,m===0?.5:.42]); }
    if(e===0) N.push([t,'pad',ch,2,m===1||m===0?.8:.5]);
    if(m===0){ if(e===0) N.push([t,'bass',ROOT[bar],1.4,.6]); continue; }
    if(roll){ N.push([t,'snare',0,.1,.25+lt*.45]); N.push([t+.125,'snare',0,.1,.3+lt*.45]); continue; }
    if(s%2===0) N.push([t,'kick',0,.2,m===1?.7:.95]);
    if(s%2===1) N.push([t,'hat',0,.05,.5]); else if(m!==1) N.push([t+.125,'hat',0,.03,.22]);
    if(m!==1&&s%4===2) N.push([t,'clap',0,.15,.7]);
    if(m===1){ if(s%4===0) N.push([t,'bass',ROOT[bar],.7,.7]); } else if([0,3,4,6].indexOf(e)>=0) N.push([t,'bass',ROOT[bar]+(e===6?12:0),e===3?.2:.24,.85]);
  }
  // 終わり: IV→V と上がって、主和音で伸ばして閉じる
  [[0,41,[65,69,72,77]],[1,43,[67,71,74,79]],[2,36,[60,67,72,76,84]]].forEach(function(x){ var t=end+x[0], big=x[0]===2; N.push([t,'kick',0,.2,1],[t,'bass',x[1],big?2.2:.8,.9],[t,'pad',x[2],big?2.4:1,1]); if(big) N.push([t,'crash',0,1.6,.6]); x[2].forEach(function(n,i){ N.push([t+i*(big?.07:.03),'pluck',n,big?1.4:.5,.5]); }); });
  scenes.forEach(function(sc,i){ if(i) N.push([sc.at,'whoosh',0,.5,.55]); if(sc.mood===2&&scenes[i-1].mood===1) N.push([sc.at,'crash',0,1.2,.4]); (sc.sfx||[]).forEach(function(f){ N.push([sc.at+f[0],f[1],f[3]||0,0,f[2]]); }); });
  return N.sort(function(a,b){return a[0]-b[0];});
}
function makeSynth(ctx, dest){
  var master=ctx.createGain(), comp=ctx.createDynamicsCompressor(), bus=ctx.createGain(); master.gain.value=.5; comp.threshold.value=-14; comp.ratio.value=5; comp.attack.value=.004; comp.release.value=.16;
  bus.connect(master); master.connect(comp); comp.connect(dest);
  var dl=ctx.createDelay(1), fb=ctx.createGain(), wet=ctx.createGain(); dl.delayTime.value=.375; fb.gain.value=.32; wet.gain.value=.28; dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(bus);
  var len=ctx.sampleRate*2, nb=ctx.createBuffer(1,len,ctx.sampleRate), nd=nb.getChannelData(0), seed=7; for(var i=0;i<len;i++){ seed=(seed*16807)%2147483647; nd[i]=seed/1073741823.5-1; }
  function hz(n){ return 440*Math.pow(2,(n-69)/12); }
  function env(t,a,peak,d){ var g=ctx.createGain(); g.gain.setValueAtTime(.0001,t); g.gain.exponentialRampToValueAtTime(Math.max(.0002,peak),t+a); g.gain.exponentialRampToValueAtTime(.0001,t+a+d); g.connect(bus); return g; }
  function osc(type,f,t,d,g){ var o=ctx.createOscillator(); o.type=type; o.frequency.setValueAtTime(f,t); o.connect(g); o.start(t); o.stop(t+d+.05); return o; }
  function noise(t,d,type,f,q,g){ var s=ctx.createBufferSource(), b=ctx.createBiquadFilter(); s.buffer=nb; b.type=type; b.frequency.setValueAtTime(f,t); b.Q.value=q; s.connect(b); b.connect(g); s.start(t,(t*7.13)%1); s.stop(t+d+.05); return b; }
  function lp(f,g){ var b=ctx.createBiquadFilter(); b.type='lowpass'; b.frequency.value=f; b.connect(g); return b; }
  var P={
    kick:function(t,n,d,v){ var o=osc('sine',150,t,.28,env(t,.002,.95*v,.24)); o.frequency.exponentialRampToValueAtTime(46,t+.11); },
    snare:function(t,n,d,v){ noise(t,.12,'bandpass',1900,.8,env(t,.001,.55*v,.11)); },
    clap:function(t,n,d,v){ [0,.012,.024].forEach(function(x,i){ noise(t+x,.16,'bandpass',1500,1.1,env(t+x,.001,(i===2?.6:.35)*v,i===2?.15:.02)); }); },
    hat:function(t,n,d,v){ noise(t,.06,'highpass',8200,.7,env(t,.001,.22*v,.045)); },
    crash:function(t,n,d,v){ noise(t,d,'highpass',5200,.5,env(t,.003,.3*v,d)); },
    bass:function(t,n,d,v){ var g=env(t,.006,.5*v,d+.06), f=lp(620,g); osc('sawtooth',hz(n),t,d+.1,f); osc('sine',hz(n),t,d+.1,g); },
    pluck:function(t,n,d,v){ var g=env(t,.004,.3*v,d+.12), f=lp(2600,g); osc('triangle',hz(n+12),t,d+.2,f); osc('square',hz(n),t,d+.2,lp(1100,f)); g.connect(dl); },
    pad:function(t,ns,d,v){ var g=ctx.createGain(), f=lp(1300,g); g.gain.setValueAtTime(.0001,t); g.gain.linearRampToValueAtTime(.05*v,t+.18); g.gain.setValueAtTime(.05*v,t+Math.max(.2,d-.25)); g.gain.linearRampToValueAtTime(.0001,t+d); g.connect(bus); ns.forEach(function(n){ osc('sawtooth',hz(n-12)*1.003,t,d,f); osc('sawtooth',hz(n-12)*.997,t,d,f); }); },
    whoosh:function(t,n,d,v){ var g=ctx.createGain(); g.gain.setValueAtTime(.0001,t); g.gain.linearRampToValueAtTime(.32*v,t+.2); g.gain.linearRampToValueAtTime(.0001,t+.55); g.connect(bus); noise(t,.55,'bandpass',500,1.2,g).frequency.exponentialRampToValueAtTime(5200,t+.45); },
    thud:function(t,n,d,v){ var o=osc('sine',190,t,.2,env(t,.002,.7*v,.16)); o.frequency.exponentialRampToValueAtTime(72,t+.09); noise(t,.05,'lowpass',900,.7,env(t,.001,.25*v,.04)); },
    hop:function(t,x,d,v){ var o=osc('triangle',520+x*520,t,.12,env(t,.002,.3*v,.1)); o.frequency.exponentialRampToValueAtTime(330+x*330,t+.09); },
    pop:function(t,n,d,v){ var o=osc('sine',420,t,.14,env(t,.003,.4*v,.11)); o.frequency.exponentialRampToValueAtTime(980,t+.07); },
    ding:function(t,n,d,v){ [84,88,91].forEach(function(m,i){ osc('sine',hz(m),t+i*.06,.9,env(t+i*.06,.003,.2*v,.75)); }); },
    swish:function(t,n,d,v){ noise(t,.26,'bandpass',4200,.9,env(t,.03,.3*v,.2)).frequency.exponentialRampToValueAtTime(1700,t+.24); },
    stamp:function(t,n,d,v){ P.kick(t,0,0,1); P.crash(t,0,1.3,.7); noise(t,.12,'lowpass',1400,.7,env(t,.001,.7*v,.1)); }
  };
  return { play:function(e,t){ P[e[1]](t,e[2],e[3],e[4]); }, master:master };
}
// 楽譜どおりに、いまの再生時刻に合わせて少し先まで鳴らす。止める・飛ばすと、鳴っている音ごと入れ替える
function makeMusic(ctx, scenes){
  var score=buildScore(scenes), i=0, syn=null, muted=false;
  function fresh(){ if(syn){ var g=syn.master, t=ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value,t); g.gain.linearRampToValueAtTime(0,t+.06); setTimeout(function(){ try{ g.disconnect(); }catch(e){} },150); } syn=null; }
  return {
    jump:function(T){ fresh(); i=0; while(i<score.length&&score[i][0]<T-.02) i++; },
    run:function(T){ if(ctx.state!=='running') return; if(muted){ while(i<score.length&&score[i][0]<T+.16) i++; return; } if(!syn) syn=makeSynth(ctx,ctx.destination); while(i<score.length&&score[i][0]<T+.16){ syn.play(score[i],ctx.currentTime+Math.max(.01,score[i][0]-T+.02)); i++; } },
    mute:function(v){ muted=v; if(v) fresh(); }, stop:fresh
  };
}
// ボール(7号・直径約24cm)を並べた長さ
function lengthText(n){ var m=n*.24; return m>=1000?(Math.round(m/100)/10)+'km':m>=100?comma(Math.round(m/10)*10)+'m':Math.max(1,Math.round(m))+'m'; }
function calendarHtml(d,best){
  var a=d.days[0].date.split('-').map(Number), start=new Date(Date.UTC(a[0],a[1]-1,1)), end=new Date(Date.UTC(a[0],11,31)), last=d.days[d.days.length-1].date;
  // 記録のある月だけを縦に並べる(1行=1か月)
  var on={}; d.days.forEach(function(x){on[x.date]=1;});
  var h=''; for(var m=start.getUTCMonth();m<=Number(last.slice(5,7))-1;m++){ h+='<div class="rc-mrow"><em>'+(m+1)+'月</em>'; var dn=new Date(Date.UTC(a[0],m+1,0)).getUTCDate();
    for(var i=1;i<=31;i++){ var k=a[0]+'-'+('0'+(m+1)).slice(-2)+'-'+('0'+i).slice(-2); h+=i>dn?'<i class="none"></i>':'<i class="'+(on[k]?'on':'')+(k===best.date?' best':'')+'"></i>'; } h+='</div>'; }
  var rows=Number(last.slice(5,7))-start.getUTCMonth(); return '<div class="rc-cal" style="--g:'+Math.max(1.2,Math.min(5,(66-rows*6)/rows)).toFixed(2)+';--h:'+(rows<=3?12:6)+'">'+h+'</div>';
}
function teamHtml(d){ var N=240, mine=Math.max(1,Math.round(d.total/d.team.total*N)), h=''; for(var i=0;i<N;i++) h+='<i></i>'; return '<div class="rc-dots" data-mine="'+mine+'">'+h+'</div>'; }
// 場所の座標はアプリのコートと同じ(左上が0,0・右下が100,100。上がゴール側)
function courtHtml(){ return '<div class="rc-court"><svg viewBox="0 0 100 78"><g fill="none" stroke="'+K+'" stroke-width="1.3"><path d="M0 3H100M35 3V41H65V3M10 3V20A41 47 0 0 0 90 20V3"/><circle cx="50" cy="41" r="12"/><path d="M43 7H57" stroke-width="2"/></g><circle class="rc-rim" cx="50" cy="11" r="4.2" fill="none" stroke="'+K+'" stroke-width="1.6"/><g class="rc-me"><circle r="4.6" fill="#fff"/><circle r="2.2" fill="'+K+'"/></g><g class="rc-balls">'+[0,1,2,3].map(function(){return '<g><circle r="3.4" fill="'+Y+'" stroke="'+K+'" stroke-width="1"/></g>';}).join('')+'</g></svg></div>'; }
function drawShots(el,t,f){
  var x=Math.max(5,Math.min(95,f.x)), y=Math.max(6,Math.min(72,f.y*.86+3)), me=el.querySelector('.rc-me'), p=outBack((t-.9)/.5);
  me.setAttribute('transform','translate('+x+' '+y+') scale('+p+')');
  var gs=el.querySelectorAll('.rc-balls > g'), rim=0;
  gs.forEach(function(g,i){ var u=((t-1.6)-i*.42)%1.68/.85; if(t-1.6-i*.42<0||u>1||t>5.75){ g.setAttribute('opacity',0); return; }
    var up=4*u*(1-u); g.setAttribute('opacity',1); g.setAttribute('transform','translate('+(x+(50-x)*u)+' '+(y+(11-y)*u-up*14)+') scale('+(1+up*.75-u*.25)+')'); if(u>.9) rim=(u-.9)*10; });
  el.querySelector('.rc-rim').setAttribute('r',4.2+Math.sin(rim*Math.PI)*1.6);
}
// ボールが上から降ってきて、下に積み重なる
function drawPile(cv,t,n,above){
  var w=cv.clientWidth,h=cv.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1); if(!w||!cv.getContext) return;
  if(cv.width!==Math.round(w*dpr)){ cv.width=Math.round(w*dpr); cv.height=Math.round(h*dpr); }
  var c=cv.getContext('2d'); if(!c||!c.setTransform) return; c.setTransform(dpr,0,0,dpr,0,0); c.clearRect(0,0,w,h);
  var per=8,r=w/(per*2),row=r*1.72;
  // 山は文字のすぐ下までにする(背の低い画面で文字に重ならないように)
  var room=h-(above.offsetTop+above.offsetHeight+above.offsetParent.offsetTop)-r, rows=Math.max(1,Math.floor((room-2*r)/row)+1); n=Math.min(n,Math.floor(rows/2)*(per*2-1)+(rows%2?per:0));
  for(var i=0;i<n;i++){
    var k=i%(per*2-1),R=Math.floor(i/(per*2-1))*2,col=k; if(k>=per){R++;col=k-per;}
    // 並ぶ順をばらして、端から順に落ちてくる感じを消す
    var cols=R%2?per-1:per; col=(col*3+R)%cols; if(cols%3===0) col=(k%cols);
    var X=r+col*r*2+(R%2?r:0), Yy=h-r-R*row, p=(t-i*(2.2/n))/.75; if(p<=0) continue;
    var y=-r+(Yy+r)*bounce(p), a=(i*47%360)*Math.PI/180+(1-clamp(p))*3;
    c.save(); c.translate(X,y); c.rotate(a); c.beginPath(); c.arc(0,0,r-1,0,7); c.fillStyle=O; c.fill(); c.strokeStyle=K; c.lineWidth=Math.max(1.4,r*.075); c.beginPath(); c.moveTo(0,-r+1);c.lineTo(0,r-1);c.moveTo(-r+1,0);c.lineTo(r-1,0);
    var q=r-1; c.moveTo(-q*.68,-q*.72);c.quadraticCurveTo(-q*.08,0,-q*.68,q*.72);c.moveTo(q*.68,-q*.72);c.quadraticCurveTo(q*.08,0,q*.68,q*.72); c.stroke(); c.restore();
  }
}

var CSS='#shotRecap{position:fixed;inset:0;z-index:99999;background:#0B0C0F;color:#0B0C0F;--u:min(1vw,.56vh);--u:min(1vw,.56svh);font-family:"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic UI",sans-serif;font-weight:800;line-height:1.5;overflow:hidden;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation;letter-spacing:0;text-align:left;text-shadow:none}'
+'#shotRecap *{box-sizing:border-box;margin:0;padding:0}#shotRecap .rc-stage{position:absolute;inset:0;margin:auto;width:min(100vw,calc(100vh*.62));width:min(100vw,calc(100svh*.62));overflow:hidden}'
+'#shotRecap .rc-s{position:absolute;inset:0;overflow:hidden;display:none}#shotRecap b{font-family:"Dela Gothic One","Hiragino Sans","Noto Sans JP",sans-serif;font-weight:400;letter-spacing:-.03em}#shotRecap i,#shotRecap em{font-style:normal}#shotRecap [data-a]{will-change:transform,opacity}'
+'#shotRecap .rc-top{position:absolute;left:calc(var(--u)*8);right:calc(var(--u)*5);top:calc(var(--u)*27)}#shotRecap .rc-mid{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;padding:0 calc(var(--u)*8) calc(var(--u)*14)}'
+'#shotRecap .rc-h{font-size:calc(var(--u)*7.6);line-height:1.4}#shotRecap .rc-h.rc-long{font-size:calc(var(--u)*5.6)}#shotRecap p{font-size:calc(var(--u)*4.9);line-height:1.65;margin-top:calc(var(--u)*4)}#shotRecap p strong{font-size:1.25em}'
+'#shotRecap .rc-logo{display:block;width:calc(var(--u)*66);overflow:visible}#shotRecap .rc-year{font-size:calc(var(--u)*25);line-height:1.1;margin-top:calc(var(--u)*9)}'
+'#shotRecap .rc-date,#shotRecap .rc-num{white-space:nowrap;line-height:1.15;margin-top:calc(var(--u)*2)}#shotRecap .rc-date b{font-size:calc(var(--u)*29)}#shotRecap .rc-date i{font-size:calc(var(--u)*9);margin:0 calc(var(--u)*2) 0 calc(var(--u)*1)}#shotRecap .rc-num b{font-size:calc(var(--u)*24)}#shotRecap .rc-num i{font-size:calc(var(--u)*8);margin-left:calc(var(--u)*2)}'
+'#shotRecap .rc-roll{position:absolute;width:calc(var(--u)*92);left:calc(var(--u)*-14);bottom:calc(var(--u)*-22)}#shotRecap svg{display:block;width:100%}#shotRecap .rc-pile{position:absolute;inset:0;width:100%;height:100%}'
+'#shotRecap .rc-bars{position:absolute;left:calc(var(--u)*7);right:calc(var(--u)*7);bottom:calc(var(--u)*24);height:46%;display:flex;justify-content:center;align-items:flex-end;gap:calc(var(--u)*2)}#shotRecap .rc-bar{flex:1;max-width:calc(var(--u)*26);text-align:center;font-size:14px;line-height:26px}#shotRecap .rc-bar s{display:block;background:#0B0C0F;border-radius:calc(var(--u)*1.2) calc(var(--u)*1.2) 0 0}#shotRecap .rc-bar em{display:block;height:26px;font-size:calc(var(--u)*4)}#shotRecap .rc-bar.lit s{background:#FF5A1F}#shotRecap .rc-hop{position:absolute;left:0;bottom:0;width:calc(var(--u)*11)}'
+'#shotRecap .rc-foot{position:absolute;left:0;right:0;bottom:calc(var(--u)*9);text-align:center;font-size:calc(var(--u)*8)}'
+'#shotRecap .rc-cal{position:absolute;left:calc(var(--u)*7);right:calc(var(--u)*6);top:calc(var(--u)*76)}#shotRecap .rc-mrow{display:flex;gap:calc(var(--u)*.55);align-items:center;margin-bottom:calc(var(--u)*var(--g))}#shotRecap .rc-mrow em{width:calc(var(--u)*9);font-size:calc(var(--u)*3.4);line-height:1;white-space:nowrap}#shotRecap .rc-mrow i{flex:1;height:calc(var(--u)*var(--h));border-radius:calc(var(--u)*.7);background:#D5DAE1}#shotRecap .rc-mrow i.none{visibility:hidden}'
+'#shotRecap .rc-foot2{position:absolute;left:calc(var(--u)*8);bottom:calc(var(--u)*13);font-size:calc(var(--u)*5)}#shotRecap .rc-foot2 strong{font-size:calc(var(--u)*7.6)}'
+'#shotRecap .rc-spot{font-size:calc(var(--u)*13);line-height:1.25;font-weight:900;margin-top:calc(var(--u)*1)}#shotRecap .rc-spot.rc-long{font-size:calc(var(--u)*8.4)}#shotRecap .rc-pair{display:flex;gap:calc(var(--u)*6);white-space:nowrap;font-size:calc(var(--u)*5.4);line-height:1.2;margin-top:calc(var(--u)*3)}#shotRecap .rc-pair b{font-size:calc(var(--u)*13);margin-right:.08em}#shotRecap .rc-court{position:absolute;left:50%;width:calc(var(--u)*86);margin-left:calc(var(--u)*-43);bottom:calc(var(--u)*7)}#shotRecap .rc-court svg{overflow:visible}'
+'#shotRecap .rc-dots{position:absolute;left:calc(var(--u)*8);right:calc(var(--u)*8);bottom:calc(var(--u)*13);display:grid;grid-template-columns:repeat(20,1fr);gap:calc(var(--u)*1.1)}#shotRecap .rc-dots i{aspect-ratio:1;border-radius:50%;background:#454954}'
+'#shotRecap .rc-type{display:inline-block;align-self:flex-start;background:#0B0C0F;color:#FFD400;font-weight:900;font-size:calc(var(--u)*10.4);line-height:1.2;padding:calc(var(--u)*4) calc(var(--u)*4.5);margin-top:calc(var(--u)*5);white-space:nowrap}#shotRecap .rc-type.rc-long{font-size:calc(var(--u)*9)}#shotRecap .rc-corner{position:absolute;width:calc(var(--u)*76);right:calc(var(--u)*-26);bottom:calc(var(--u)*-32)}'
+'#shotRecap .rc-card{position:absolute;left:calc(var(--u)*8);right:calc(var(--u)*8);top:calc(var(--u)*17)}#shotRecap .rc-card .rc-logo{width:calc(var(--u)*34)}#shotRecap .rc-cname{font-size:calc(var(--u)*6);margin-top:calc(var(--u)*6)}#shotRecap .rc-ctype{display:inline-block;background:#FFD400;font-size:calc(var(--u)*5);padding:calc(var(--u)*1) calc(var(--u)*3);margin-top:calc(var(--u)*1.5)}#shotRecap dl{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:calc(var(--u)*3.8) calc(var(--u)*4);margin-top:calc(var(--u)*6)}#shotRecap dt{font-size:calc(var(--u)*3.7);line-height:1.3;color:#555B66;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#shotRecap dd{font-size:calc(var(--u)*4.4);line-height:1.2;white-space:nowrap}#shotRecap dd b{font-size:calc(var(--u)*9.4);margin-right:.08em}#shotRecap .rc-bye{font-size:calc(var(--u)*6.6);margin-top:calc(var(--u)*7)}'
+'#shotRecap .rc-team{position:absolute;left:calc(var(--u)*8);right:calc(var(--u)*8);bottom:calc(var(--u)*9);display:grid;gap:calc(var(--u)*2.6);justify-items:center}#shotRecap .rc-team i{display:block;width:calc(var(--u)*13.5);height:calc(var(--u)*13.5);opacity:0}#shotRecap .rc-team svg{display:block;width:100%;height:100%}#shotRecap .rc-you{border:calc(var(--u)*.9) dashed #0B0C0F;border-radius:50%;box-sizing:border-box}'
+'#shotRecap .rc-end{position:absolute;left:calc(var(--u)*8);right:calc(var(--u)*8);bottom:max(calc(var(--u)*6),env(safe-area-inset-bottom));z-index:3}#shotRecap .rc-end span{display:block;font-size:calc(var(--u)*3.7);color:#555B66;text-align:center;margin-bottom:calc(var(--u)*2.5)}#shotRecap .rc-end div{display:flex;gap:10px}#shotRecap .rc-end button{flex:1;min-height:48px;font:inherit;font-size:16px;border:0;border-radius:12px;background:#0B0C0F;color:#fff;box-shadow:none;text-shadow:none;clip-path:none}#shotRecap .rc-end button+button{background:#DDE1E7;color:#0B0C0F}'
+'#shotRecap .rc-ui{position:absolute;left:0;right:0;top:0;padding:calc(max(10px,env(safe-area-inset-top))) 12px 0;z-index:4;pointer-events:none}#shotRecap .rc-prog{display:flex;gap:4px}#shotRecap .rc-prog i{flex:1;height:3px;border-radius:2px;background:currentColor;opacity:1;position:relative;overflow:hidden;background:color-mix(in srgb,currentColor 26%,transparent)}#shotRecap .rc-prog i u{position:absolute;inset:0;background:currentColor;transform-origin:0 50%;transform:scaleX(0)}'
+'#shotRecap .rc-ctl{display:flex;justify-content:flex-end;margin:2px -6px 0 0}#shotRecap .rc-ctl button{pointer-events:auto;width:48px;height:48px;border:0;background:none;color:inherit;box-shadow:none;border-radius:0;clip-path:none;padding:12px}#shotRecap button:focus-visible{outline:3px solid #2F6BFF;outline-offset:-3px}#shotRecap .rc-ctl svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round}';

function loadFont(){
  // 数字用の太い字。文字は固定の一覧だけを送る(名前などは送らない)。読めなければ端末の字で出す
  try{ if(!document.getElementById('rcFont')){ var l=document.createElement('link'); l.id='rcFont'; l.rel='stylesheet'; l.href='https://fonts.googleapis.com/css2?family=Dela+Gothic+One&text='+encodeURIComponent('0123456789,.Lv')+'&display=swap'; document.head.appendChild(l); }
    return Promise.race([new Promise(function(r){ var k=0; (function w(){ document.fonts.load('40px "Dela Gothic One"','0123').then(function(f){ (f&&f.length)||k++>15?r():setTimeout(w,80); },r); })(); }), new Promise(function(r){setTimeout(r,1500);})]);
  }catch(e){ return Promise.resolve(); }
}

function play(d, opts){
  opts=opts||{};
  d.spotTotal=d.spotTotal||d.total;
  var old=document.getElementById('shotRecap'); if(old) old.remove();
  if(!document.getElementById('rcStyle')){ var st=document.createElement('style'); st.id='rcStyle'; st.textContent=CSS; document.head.appendChild(st); }
  var scenes=buildScenes(d,opts.name), total=0; scenes.forEach(function(s){ s.at=total; total+=s.dur; });
  var still=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
  var root=document.createElement('div'); root.id='shotRecap'; root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label',d.year+'年のふりかえり'); root.tabIndex=-1;
  root.innerHTML='<div class="rc-stage">'+scenes.map(function(s){return '<section class="rc-s" style="background:'+s.bg+';color:'+s.fg+'">'+s.html+'</section>';}).join('')+'<div class="rc-ui"><div class="rc-prog">'+scenes.map(function(){return '<i><u></u></i>';}).join('')+'</div><div class="rc-ctl"><button type="button" class="rc-mute"></button><button type="button" class="rc-pause" aria-label="一時停止"><svg viewBox="0 0 24 24"><path d="M8 5V19M16 5V19"/></svg></button><button type="button" class="rc-x" aria-label="とじる"><svg viewBox="0 0 24 24"><path d="M5 5L19 19M19 5L5 19"/></svg></button></div></div></div>';
  document.body.appendChild(root);
  var el=[].slice.call(root.querySelectorAll('.rc-s')), bars=[].slice.call(root.querySelectorAll('.rc-prog u')), ui=root.querySelector('.rc-ui'), anims=el.map(function(e){ return [].slice.call(e.querySelectorAll('[data-a]')).map(function(x){ var a=x.dataset.a.split(','); return {x:x,k:a[0],at:Number(a[1])}; }); });
  var actx=opts.audio||null, music=null, muted=false; try{ muted=localStorage.getItem('recap_mute')==='1'; }catch(e){}
  if(actx) try{ music=makeMusic(actx,scenes); music.mute(muted); }catch(e){ music=null; }
  var WIPE=.55, T=0, cur=-1, paused=false, hold=false, raf=0, prev=0, closed=false;
  function sceneAt(t){ for(var i=scenes.length-1;i>0;i--) if(t>=scenes[i].at) return i; return 0; }
  function paint(i,t){
    if(still) t=99;
    anims[i].forEach(function(a){ var p=(t-a.at)/.55, s=a.x.style, e=outCubic(p); s.opacity=clamp(p*1.6);
      s.transform=a.k==='up'?'translateY('+(1-e)*36+'px)':a.k==='pop'?'scale('+Math.max(0,outBack(p))+')':a.k==='stamp'?'rotate(-3deg) scale('+(p<=0?2.6:1+1.6*Math.pow(1-clamp(p*1.9),3))+')':'none'; });
    if(scenes[i].draw) scenes[i].draw(t,el[i]);
  }
  function seek(t){
    T=Math.max(0,Math.min(total,t)); var i=sceneAt(T), lt=T-scenes[i].at;
    if(i!==cur){ el.forEach(function(e,j){ e.style.display=(j===i||j===i-1)?'block':'none'; e.style.zIndex=j===i?2:1; if(j!==i) e.style.clipPath='none'; }); cur=i; ui.style.color=scenes[i].fg; }
    // 場面の切り替え: 次の色の丸(ボール)が下から広がって画面をおおう
    var w=i&&!still?inOut(lt/WIPE):1; el[i].style.clipPath=w<1?'circle('+(w*130)+'% at 50% 88%)':'none'; if(i&&w>=1) el[i-1].style.display='none'; else if(i) el[i-1].style.display='block';
    paint(i,lt);
    bars.forEach(function(b,j){ b.style.transform='scaleX('+(j<i?1:j>i?0:clamp(lt/scenes[i].dur))+')'; });
  }
  function tick(now){ if(closed) return; var dt=Math.min(.1,(now-prev)/1000); prev=now; if(!paused&&!hold&&T<total){ seek(T+dt); if(music) try{ music.run(T); }catch(e){ music=null; } } raf=requestAnimationFrame(tick); }
  function go(i){ seek(scenes[Math.max(0,Math.min(scenes.length-1,i))].at+(i>0?.001:0)); if(music) music.jump(T); }
  // 止めている間は音も止め、続きから鳴らす。スマホ側に音を止められていたら、触った時に再開を試みる
  function syncAudio(){ if(!actx) return; if(music) music.jump(T); if(!paused&&!hold&&actx.state!=='running'&&actx.resume){ var p=actx.resume(); if(p&&p.catch) p.catch(function(){}); } }
  function setMuted(v){ muted=v; if(music){ music.mute(v); if(!v) music.jump(T); } try{ localStorage.setItem('recap_mute',v?'1':'0'); }catch(e){} var b=root.querySelector('.rc-mute'); b.style.display=music?'':'none'; b.setAttribute('aria-label',v?'音を出す':'音を消す'); b.innerHTML='<svg viewBox="0 0 24 24"><path d="M4 9.5V14.5H8L13 19V5L8 9.5Z" stroke-linejoin="round"/>'+(v?'<path d="M17 9.5L22 14.5M22 9.5L17 14.5"/>':'<path d="M17 9Q19.5 12 17 15"/>')+'</svg>'; }
  function setPaused(v){ paused=v; syncAudio(); var b=root.querySelector('.rc-pause'); b.setAttribute('aria-label',v?'再生':'一時停止'); b.innerHTML=v?'<svg viewBox="0 0 24 24"><path d="M8 5L19 12L8 19Z" fill="currentColor"/></svg>':'<svg viewBox="0 0 24 24"><path d="M8 5V19M16 5V19"/></svg>'; }
  function close(){ if(closed) return; closed=true; cancelAnimationFrame(raf); if(music) music.stop(); if(actx&&actx.close) setTimeout(function(){ try{ var p=actx.close(); if(p&&p.catch) p.catch(function(){}); }catch(e){} },200); document.removeEventListener('keydown',key); document.removeEventListener('visibilitychange',vis); root.remove(); if(opts.onClose) opts.onClose(); }
  function key(e){ if(e.key==='Escape') close(); else if(e.key==='ArrowRight') go(cur+1); else if(e.key==='ArrowLeft') go(cur-1); else if(e.key===' '&&e.target.tagName!=='BUTTON'){ e.preventDefault(); setPaused(!paused); } }
  function vis(){ hold=document.hidden; syncAudio(); }
  var downAt=0, downX=0;
  root.addEventListener('pointerdown',function(e){ if(e.target.closest('button')) return; downAt=Date.now(); downX=e.clientX; hold=true; syncAudio(); });
  root.addEventListener('pointercancel',function(){ hold=false; downAt=0; syncAudio(); });
  root.addEventListener('pointerup',function(e){ hold=false; if(downAt) syncAudio(); if(!downAt) return; var quick=Date.now()-downAt<350; downAt=0; if(!quick||Math.abs(e.clientX-downX)>40) return; // 長押しは一時停止、短いタップは前後へ
    if(e.clientX<window.innerWidth*.33) go(T-scenes[cur].at>1.2?cur:cur-1); else if(cur<scenes.length-1) go(cur+1); });
  root.addEventListener('contextmenu',function(e){ e.preventDefault(); });
  root.querySelector('.rc-x').addEventListener('click',close); root.querySelector('.rc-close2').addEventListener('click',close);
  root.querySelector('.rc-again').addEventListener('click',function(){ seek(0); setPaused(false); });
  root.querySelector('.rc-pause').addEventListener('click',function(){ setPaused(!paused); });
  root.querySelector('.rc-mute').addEventListener('click',function(){ setMuted(!muted); }); setMuted(muted);
  document.addEventListener('keydown',key); document.addEventListener('visibilitychange',vis);
  seek(0); try{ root.focus({preventScroll:true}); }catch(e){}
  var ready=loadFont(); if(!opts.manual) ready.then(function(){ prev=performance.now(); raf=requestAnimationFrame(tick); });
  return { seek:seek, total:total, scenes:scenes.map(function(s){return {at:s.at,dur:s.dur};}), ready:ready, close:close, state:function(){ return {t:T,scene:cur,paused:paused,closed:closed}; } };
}
window.ShotRecap={ play:play, _typeOf:typeOf, _lengthText:lengthText, _score:buildScore, _synth:makeSynth, _scenes:function(d,n){ var t=0,s=buildScenes(d,n); s.forEach(function(x){x.at=t;t+=x.dur;}); return s; } };
})();
