/* 動画の書き出し。makeShotFilm / makeShareFilm が返す動画を、スマホの中でMP4にする(どこにも送らない)。
   使い方: const {blob, how} = await ShotShare.make(film, {onProgress})
   1. 新しい仕組み(WebCodecs)で映像と音を書き出す。遅いスマホだと分かったら、途中で2に切り替える
   2. 音の書き出しが無いスマホ(iOS 26より前など)は、再生しながら録画する(動画の長さだけ待つ)
   3. どちらもだめなら、音なしの動画にする */
(function () {
'use strict';
var W = 1080, H = 1920, FPS = 30, SR = 48000;
function err(m) { var e = new Error(m); e.share = true; return e; }
async function videoConfig() {
  if (!window.VideoEncoder || !window.VideoFrame) return null;
  var list = ['avc1.640028', 'avc1.64002a', 'avc1.4d0028', 'avc1.42e028'];
  for (var i = 0; i < list.length; i++) {
    var c = { codec: list[i], width: W, height: H, bitrate: 9e6, framerate: FPS, avc: { format: 'avc' } };
    try { var r = await VideoEncoder.isConfigSupported(c); if (r.supported) return c; } catch (e) {}
  }
  return null;
}
async function audioConfig() {
  if (!window.AudioEncoder || !window.AudioData) return null;
  var c = { codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 160000 };
  try { var r = await AudioEncoder.isConfigSupported(c); return r.supported ? c : null; } catch (e) { return null; }
}
async function renderAudio(film) {
  var o = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, Math.ceil(film.len * SR), SR), g = o.createGain();
  g.gain.value = film.vol || .8; g.connect(o.destination); var s = film.synth(o, g);
  film.score.slice().sort(function (a, b) { return a[0] - b[0]; }).forEach(function (e) { s.play(e, Math.max(.001, e[0])); });
  return o.startRendering();
}
function canvas() { var c = document.createElement('canvas'); c.width = W; c.height = H; return c; }
function paint(c, film, t) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, W, H); c.save(); film.draw(c, t); c.restore(); }
async function byCodecs(film, vc, ac, onProgress, limit) {
  var fail = null, bad = function (e) { fail = fail || e; }, target = new Mp4Muxer.ArrayBufferTarget();
  var mux = new Mp4Muxer.Muxer({ target: target, fastStart: 'in-memory', firstTimestampBehavior: 'offset', video: { codec: 'avc', width: W, height: H, frameRate: FPS }, audio: ac ? { codec: 'aac', sampleRate: SR, numberOfChannels: 2 } : undefined });
  var ve = new VideoEncoder({ output: function (k, m) { mux.addVideoChunk(k, m); }, error: bad }); ve.configure(vc);
  if (ac) {
    var ae = new AudioEncoder({ output: function (k, m) { mux.addAudioChunk(k, m); }, error: bad }); ae.configure(ac);
    var buf = await renderAudio(film), L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L, N = 4096;
    for (var i = 0; i < L.length && !fail; i += N) { var n = Math.min(N, L.length - i), d = new Float32Array(n * 2); d.set(L.subarray(i, i + n), 0); d.set(R.subarray(i, i + n), n); var a = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i / SR * 1e6), data: d }); ae.encode(a); a.close(); }
    await ae.flush(); ae.close();
  }
  var cv = canvas(), c = cv.getContext('2d'), total = Math.ceil(film.len * FPS), t0 = performance.now();
  for (var f = 0; f < total; f++) {
    if (fail) throw fail;
    if (limit && f === 45 && (performance.now() - t0) / 1000 / f * total > limit) { try { ve.close(); } catch (e) {} var slow = err('遅い'); slow.slow = true; throw slow; } // このまま続けると、録画より時間がかかる
    paint(c, film, Math.min(film.len - .001, f / FPS));
    var v = new VideoFrame(cv, { timestamp: Math.round(f * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); ve.encode(v, { keyFrame: f % (FPS * 2) === 0 }); v.close();
    if (f % 3 === 0) { onProgress(f / total); await new Promise(function (r) { setTimeout(r, 0); }); }
    while (ve.encodeQueueSize > 6 && !fail) await new Promise(function (r) { setTimeout(r, 8); });
  }
  await ve.flush(); ve.close(); if (fail) throw fail; mux.finalize();
  return new Blob([target.buffer], { type: 'video/mp4' });
}
function recType() { if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return ''; return ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4'].filter(function (t) { return MediaRecorder.isTypeSupported(t); })[0] || ''; }
// 再生しながら録画する。ctx は、押した時に作っておいた音の出口(iPhoneでは、押した時でないと音が動かない)
async function byRecorder(film, type, ctx, onProgress) {
  var cv = canvas(), c = cv.getContext('2d'); cv.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:4px;opacity:.01;pointer-events:none'; document.body.appendChild(cv);
  try {
    var dest = ctx.createMediaStreamDestination(), g = ctx.createGain(); g.gain.value = film.vol || .8; g.connect(dest); var s = film.synth(ctx, g), score = film.score.slice().sort(function (a, b) { return a[0] - b[0]; }), si = 0;
    paint(c, film, 0); var st = cv.captureStream(FPS); dest.stream.getAudioTracks().forEach(function (t) { st.addTrack(t); });
    var parts = [], rec = new MediaRecorder(st, { mimeType: type, videoBitsPerSecond: 9e6, audioBitsPerSecond: 160000 }); rec.ondataavailable = function (e) { if (e.data.size) parts.push(e.data); };
    var done = new Promise(function (ok, no) { rec.onstop = ok; rec.onerror = function (e) { no(e.error || err('録画できませんでした')); }; });
    rec.start(1000); var t0 = ctx.currentTime + .05;
    await new Promise(function (ok, no) { (function step() { if (document.hidden) { no(err('画面を切り替えたので、作るのを止めました。もう一度押してください')); return; } var t = ctx.currentTime - t0; while (si < score.length && score[si][0] < t + .25) { s.play(score[si], t0 + score[si][0]); si++; } paint(c, film, Math.max(0, Math.min(film.len - .001, t))); onProgress(Math.max(0, Math.min(1, t / film.len))); if (t >= film.len) ok(); else requestAnimationFrame(step); })(); });
    rec.stop(); await done; st.getTracks().forEach(function (t) { t.stop(); }); return new Blob(parts, { type: 'video/mp4' });
  } finally { cv.remove(); }
}
async function make(film, o) {
  o = o || {}; var p = o.onProgress || function () {}, vc = await videoConfig(), ac = await audioConfig(), type = recType(), force = o.force;
  if ((!force || force === 'codecs') && vc && ac) { try { return { blob: await byCodecs(film, vc, ac, p, !force && type && o.audioContext ? film.len * 1.6 : 0), how: 'codecs' }; } catch (e) { if (force) throw e; } }
  if ((!force || force === 'recorder') && type && o.audioContext) { try { if (o.onSlow) o.onSlow(film.len); return { blob: await byRecorder(film, type, o.audioContext, p), how: 'recorder' }; } catch (e) { if (force || e.share) throw e; } }
  if (vc) return { blob: await byCodecs(film, vc, null, p), how: 'silent' };
  throw err('このスマホのブラウザでは、動画を作れませんでした');
}
window.ShotShare = { make: make, canShare: function (file) { try { return !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { return false; } } };
})();
