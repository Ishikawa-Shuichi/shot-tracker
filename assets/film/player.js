/* 1年のふりかえり動画の全画面プレーヤー。index.html から、押した人にだけ読み込まれる。
   使い方: await ShotFilm.play(記録, {name, audio, onShare})。動画の中身は year.js の makeShotFilm が作る。
   - 準備に失敗したら画面を片付けてエラーを返す(呼んだ側が、前の動画 recap.js に切り替える)。
   - onShare を渡した時だけ「友だちに共有する」を出す。見終わらなくても押せるよう、再生中も右上に出す。 */
(function () {
'use strict';
var FONT = 'https://fonts.googleapis.com/css2?family=Anton&family=Dela+Gothic+One&display=swap';
var CSS = '#shotFilm{position:fixed;inset:0;z-index:99999;background:#0B0C0F;color:#fff;font:700 16px/1.5 "Hiragino Sans","Noto Sans JP","Yu Gothic UI",sans-serif;letter-spacing:0;text-shadow:none;overflow:hidden;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation}'
+ '#shotFilm *{box-sizing:border-box}#shotFilm [hidden]{display:none!important}#shotFilm .sf-stage{position:absolute;inset:0;margin:auto;width:min(100vw,56.25vh);width:min(100vw,56.25svh);aspect-ratio:9/16;max-height:100%}#shotFilm canvas{display:block;width:100%;height:100%}'
+ '#shotFilm .sf-wait{position:absolute;inset:0;display:grid;place-items:center;background:#0B0C0F}'
+ '#shotFilm button{font:inherit;color:#fff;border:0;box-shadow:none;text-shadow:none;clip-path:none;margin:0;cursor:pointer}#shotFilm button:focus-visible{outline:3px solid #6EA0FF;outline-offset:2px}'
+ '#shotFilm .sf-ui{position:absolute;left:0;right:0;top:0;padding:max(8px,env(safe-area-inset-top)) 10px 0;pointer-events:none}#shotFilm .sf-bar{height:3px;border-radius:2px;background:rgba(11,12,15,.45);overflow:hidden}#shotFilm .sf-bar i{display:block;height:100%;background:#fff;transform-origin:0 50%;transform:scaleX(0)}'
+ '#shotFilm .sf-ctl{display:flex;justify-content:flex-end;gap:6px;margin-top:6px}#shotFilm .sf-ctl button{pointer-events:auto;width:44px;height:44px;padding:11px;border-radius:50%;background:rgba(11,12,15,.62)}#shotFilm .sf-ctl svg{display:block;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}'
+ '#shotFilm .sf-ctl .sf-topshare{width:auto;height:44px;padding:0 16px;border-radius:22px;background:#FFD400;color:#0B0C0F;font-weight:900}'
+ '#shotFilm.sf-load .sf-bar,#shotFilm.sf-load .sf-ctl button:not(.sf-x):not(.sf-topshare){visibility:hidden}#shotFilm .sf-ctl button:not(.sf-x):not(.sf-topshare){transition:opacity .25s}#shotFilm.sf-quiet .sf-ctl button:not(.sf-x):not(.sf-topshare):not(:focus-visible){opacity:0;pointer-events:none}'
+ '#shotFilm .sf-end{position:absolute;left:0;right:0;bottom:0;padding:48px 20px max(20px,env(safe-area-inset-bottom));background:linear-gradient(transparent,rgba(11,12,15,.92) 34%)}#shotFilm .sf-end div{display:grid;grid-template-columns:1fr 1fr;gap:10px;max-width:420px;margin:0 auto}#shotFilm .sf-end button{min-height:50px;border-radius:8px;background:#2A2D34}#shotFilm .sf-end .sf-share{grid-column:1/-1;background:#FFD400;color:#0B0C0F}';
var ICON = {
  pause: '<path d="M8 5V19M16 5V19"/>', play: '<path d="M8 5L19 12L8 19Z" fill="currentColor"/>', x: '<path d="M5 5L19 19M19 5L5 19"/>',
  sound: '<path d="M4 9.5V14.5H8L13 19V5L8 9.5Z"/><path d="M17 9Q19.5 12 17 15"/>', mute: '<path d="M4 9.5V14.5H8L13 19V5L8 9.5Z"/><path d="M17 9.5L22 14.5M22 9.5L17 14.5"/>'
};
function svg(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg>'; }
function later(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
// 動画の字を読み込む。遅い・つながらない時は待ちすぎず、スマホの字で出す
function loadFonts(film, name) {
  if (!document.getElementById('sfFont')) { var l = document.createElement('link'); l.id = 'sfFont'; l.rel = 'stylesheet'; l.href = FONT; document.head.appendChild(l); }
  var l2 = document.getElementById('sfFont'), chars = [], seen = {};
  (String(window.makeShotFilm) + String(name || '') + '0123456789,.').split('').forEach(function (c) { if (c > ' ' && !seen[c]) { seen[c] = 1; chars.push(c); } });
  var css = l2.sheet ? Promise.resolve() : new Promise(function (r) { l2.addEventListener('load', r); l2.addEventListener('error', r); });
  return Promise.race([css.then(function () { return Promise.all(film.fonts.map(function (f) { return document.fonts.load(f, chars.join('')); })); }).catch(function () {}), later(9000)]);
}
async function play(d, opts) {
  opts = opts || {};
  var film = window.makeShotFilm(d, { name: opts.name }), vol = .6, parts = film.parts.map(function (p) { return p[1]; });
  var old = document.getElementById('shotFilm'); if (old) old.remove();
  if (!document.getElementById('sfStyle')) { var st = document.createElement('style'); st.id = 'sfStyle'; st.textContent = CSS; document.head.appendChild(st); }
  var root = document.createElement('div'); root.id = 'shotFilm'; root.className = 'sf-load'; root.tabIndex = -1; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', d.year + '年のふりかえり');
  root.innerHTML = '<div class="sf-stage"><canvas role="img" aria-label="1年のふりかえり動画"></canvas></div><div class="sf-wait" role="status">動画を準備しています</div><div class="sf-end" hidden><div><button type="button" class="sf-share" hidden>友だちに共有する</button><button type="button" class="sf-again">もう一度見る</button><button type="button" class="sf-close">とじる</button></div></div>'
    + '<div class="sf-ui"><div class="sf-bar"><i></i></div><div class="sf-ctl"><button type="button" class="sf-topshare" hidden>共有する</button><button type="button" class="sf-mute"></button><button type="button" class="sf-pause"></button><button type="button" class="sf-x" aria-label="とじる">' + svg('x') + '</button></div></div>';
  document.body.appendChild(root);
  var q = function (s) { return root.querySelector(s); }, cv = q('canvas'), c = cv.getContext('2d'), actx = opts.audio || null;
  var T = 0, playing = false, hold = false, closed = false, ended = false, raf = 0, prev = 0, lastA = null, quiet = 0, syn = null, si = 0, muted = false;
  var score = film.score.slice().sort(function (a, b) { return a[0] - b[0]; });
  try { muted = localStorage.getItem('recap_mute') === '1'; } catch (e) {}

  function size() { var w = Math.min(1080, Math.round(cv.clientWidth * Math.min(3, window.devicePixelRatio || 1))) || 1, h = Math.round(w * 16 / 9); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } }
  function paint(t) { size(); c.setTransform(cv.width / 1080, 0, 0, cv.height / 1920, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, 1080, 1920); c.save(); film.draw(c, t); c.restore(); q('.sf-bar i').style.transform = 'scaleX(' + Math.min(1, t / film.len) + ')'; }
  // 鳴っている音を消し、次に鳴らす音を今の位置に合わせる
  function cue() { if (syn) { var g = syn.master; try { g.gain.cancelScheduledValues(0); g.gain.setTargetAtTime(0, actx.currentTime, .015); } catch (e) {} setTimeout(function () { try { g.disconnect(); } catch (e) {} }, 150); syn = null; } si = 0; while (si < score.length && score[si][0] < T - .01) si++; }
  function wake() { if (actx && actx.state !== 'running' && actx.resume) { var p = actx.resume(); if (p && p.catch) p.catch(function () {}); } }
  function music() { if (muted || !actx || actx.state !== 'running') return; if (!syn) { var g = actx.createGain(); g.gain.value = vol; g.connect(actx.destination); syn = film.synth(actx, g); } while (si < score.length && score[si][0] < T + .12) { syn.play(score[si], actx.currentTime + Math.max(.005, score[si][0] - T)); si++; } }
  function running() { return playing && !hold && !document.hidden; }
  function tick(now) {
    if (closed) return; var dt = Math.min(.1, (now - prev) / 1000 || 0); prev = now;
    // 音が鳴っている間は、音の時計に合わせて絵を進める(長く見てもずれない)
    if (actx && actx.state === 'running' && !muted) { var a = actx.currentTime; if (lastA !== null) dt = Math.min(.5, a - lastA); lastA = a; } else lastA = null;
    if (running()) { T += dt; if (T >= film.len) { T = film.len - .01; finish(); } paint(T); if (playing) try { music(); } catch (e) { muted = true; } }
    root.classList.toggle('sf-quiet', running() && now > quiet); raf = requestAnimationFrame(tick);
  }
  function finish() { playing = false; ended = true; try { localStorage.setItem('recap_seen_' + d.year, '1'); } catch (e) {} cue(); q('.sf-end').hidden = false; q('.sf-share').hidden = !opts.onShare; buttons(); }
  function buttons() { var p = q('.sf-pause'), m = q('.sf-mute'); p.innerHTML = svg(playing ? 'pause' : 'play'); p.setAttribute('aria-label', playing ? '一時停止' : '再生'); m.innerHTML = svg(muted ? 'mute' : 'sound'); m.setAttribute('aria-label', muted ? '音を出す' : '音を消す'); m.hidden = !actx; }
  function show() { quiet = performance.now() + 2500; }
  function seek(t) { T = Math.max(0, Math.min(film.len - .01, t)); ended = false; q('.sf-end').hidden = true; cue(); paint(T); }
  function setPlaying(v) { if (v && ended) seek(0); playing = v; cue(); if (v) wake(); buttons(); show(); }
  function jump(n) { var i = parts.length - 1; while (i > 0 && parts[i] > T) i--; if (n < 0 && T - parts[i] > 1.2) n = 0; if (i + n < parts.length) { seek(parts[Math.max(0, i + n)]); if (!playing) setPlaying(true); } show(); }
  function close() { if (closed) return; closed = true; cancelAnimationFrame(raf); cue(); if (actx && actx.close) setTimeout(function () { try { var p = actx.close(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }, 200); document.removeEventListener('keydown', key); document.removeEventListener('visibilitychange', vis); root.remove(); if (opts.onClose) opts.onClose(); }
  function key(e) { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') jump(1); else if (e.key === 'ArrowLeft') jump(-1); else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); setPlaying(!playing); } }
  function vis() { cue(); if (!document.hidden) wake(); }
  q('.sf-x').addEventListener('click', close); q('.sf-close').addEventListener('click', close);
  buttons();

  // 準備。終わるまでに閉じられたら何もしない。失敗したら片付けてから知らせる(音の出口は、呼んだ側が次に使うので閉じない)
  try {
    await loadFonts(film, opts.name); await film.init();
    // 先に全部の場面を1回ずつ描いておき、再生中の引っかかりを減らす
    for (var k = 0; k < 40 && !closed; k++) { paint((k + .5) / 40 * film.len); if (k % 5 === 4) await new Promise(requestAnimationFrame); }
  } catch (e) { if (closed) return; closed = true; root.remove(); throw e; }
  if (closed) return;
  q('.sf-wait').remove(); root.classList.remove('sf-load');

  var downAt = 0, downX = 0;
  root.addEventListener('pointerdown', function (e) { if (e.target.closest('button') || ended) return; downAt = Date.now(); downX = e.clientX; hold = true; cue(); });
  root.addEventListener('pointercancel', function () { hold = false; downAt = 0; cue(); });
  root.addEventListener('pointerup', function (e) { if (!downAt) return; hold = false; cue(); wake(); var quick = Date.now() - downAt < 350; downAt = 0; show(); if (quick && Math.abs(e.clientX - downX) < 40) jump(e.clientX < window.innerWidth * .33 ? -1 : 1); }); // 長押しは一時停止、短いタップは前後の場面へ
  root.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  q('.sf-again').addEventListener('click', function () { setPlaying(true); });
  q('.sf-pause').addEventListener('click', function () { setPlaying(!playing); });
  q('.sf-mute').addEventListener('click', function () { muted = !muted; try { localStorage.setItem('recap_mute', muted ? '1' : '0'); } catch (e) {} cue(); wake(); buttons(); show(); });
  q('.sf-topshare').hidden = !opts.onShare;
  var doShare = function () { try { localStorage.setItem('recap_seen_' + d.year, '1'); } catch (e) {} opts.onShare({ year: d.year, total: d.total }); };
  q('.sf-share').addEventListener('click', doShare); q('.sf-topshare').addEventListener('click', doShare);
  document.addEventListener('keydown', key); document.addEventListener('visibilitychange', vis);
  try { root.focus({ preventScroll: true }); } catch (e) {}
  seek(0); setPlaying(true); prev = performance.now(); raf = requestAnimationFrame(tick);
  return { seek: seek, close: close, state: function () { return { t: T, playing: playing, ended: ended, closed: closed, len: film.len }; } };
}
window.ShotFilm = { play: play };
})();
