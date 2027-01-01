// 使い方: node client_tests.js <index_inline.js>
const { makeClient, loadScript, flush } = require('./client_harness.js');
const assert = require('assert');
const SCRIPT = process.argv[2];
let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('PASS ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n     ') : e)); }
}
const ME = 'Uself', X = 'Ux', Y = 'Uy', YM = '2026-09';
const SPOTS = [
  { id: 's1', name: '左コーナー', x: 10, y: 18, order: 0, scope: 'shared', ownerId: '', situations: [] },
  { id: 's2', name: 'トップ', x: 50, y: 68, order: 1, scope: 'shared', ownerId: '', situations: [] },
  { id: 'p1', name: 'マイ練習', x: 30, y: 30, order: 2, scope: 'personal', ownerId: ME, situations: ['HO'] },
];
function stats(period, spotVals, granularity) { // spotVals: {spotId:[makes,attempts]}
  const spots = SPOTS.map((sp) => { const v = spotVals[sp.id] || [0, 0]; return { spotId: sp.id, name: sp.name, scope: sp.scope, makes: v[0], attempts: v[1], pct: v[1] ? Math.round(v[0] / v[1] * 1000) / 10 : 0, live: { unlocked: false, ever: false }, situations: null }; });
  const tm = spots.reduce((a, s) => a + s.makes, 0), ta = spots.reduce((a, s) => a + s.attempts, 0);
  return { granularity: granularity || 'month', period, spots, situations: [], hasLiveRecords: false, weekAttempts: ta, total: { makes: tm, attempts: ta, pct: ta ? Math.round(tm / ta * 1000) / 10 : 0 } };
}
function fest(sunday) { return { enabled: true, name: 'シュートフェス', range: { monday: '2026-09-21', sunday: sunday || '2026-09-27' }, isSunday: true, isOver: false, tiers: [1000, 2000, 3000], tierReached: 2, rawTotal: 2500, displayTotal: 2500, multiplierApplied: false, myContribution: 100, mode: 'double', extra: null }; }
const HIST = [
  { id: 'h1', date: '2026-09-20', ym: YM, spotId: 's1', spot: '左コーナー', makes: 4, attempts: 10, pct: 40, situation: '' },
  { id: 'h2', date: '2026-09-19', ym: YM, spotId: 's2', spot: 'トップ', makes: 6, attempts: 10, pct: 60, situation: '' },
];
function initData(isHost) {
  return { spots: SPOTS, ym: YM, serverTime: new Date().toISOString(), isHost: !!isHost, myStats: stats(YM, { s1: [4, 10], s2: [6, 10] }),
    history: JSON.parse(JSON.stringify(HIST)), streak: 2, bestStreak: 5, myTrophies: [], trophyTotal: 34, trophyFamilies: [], myGoal: { weeklyGoal: 0, public: false },
    myLevel: { num: 3, tier: 'green', next: 307 }, members: [{ userId: ME, name: '自分' }, { userId: X, name: 'Xさん' }, { userId: Y, name: 'Yさん' }], fest: fest() };
}
async function boot(opts) {
  opts = opts || {};
  // 新年の「全員を一度だけ切り替える」処理は済んだ端末として起動する(初回の動きは専用のテストで見る)
  const c = makeClient({ userId: opts.userId || ME, localStorage: opts.firstSkinSwitch ? opts.localStorage : Object.assign({ skin_ganjitsu2027_forced_v1: '1' }, opts.localStorage) });
  c.handlers.init = (b) => { const d = initData(opts.isHost); return opts.patchInit ? opts.patchInit(d, b) : d; };
  c.handlers.getMyStats = (b) => {
    const who = b.targetUserId || ME;
    const period = b.granularity && b.granularity !== 'month' ? b.period : (b.ym || null);
    const base = who === X ? { s1: [1, 10] } : who === Y ? { s1: [9, 10] } : who === '__team__' ? { s1: [50, 100] } : { s1: [4, 10], s2: [6, 10] };
    return stats(period, base, b.granularity);
  };
  c.handlers.getHistory = (b) => ({ items: b.targetUserId === X ? [{ id: 'x1', date: '2026-09-18', ym: YM, spotId: 's1', spot: '左コーナー', makes: 1, attempts: 10, pct: 10, situation: '' }] : JSON.parse(JSON.stringify(HIST)) });
  c.handlers.getTrend = (b) => ({ points: [{ key: '2026-09', makes: b.targetUserId === X ? 1 : 4, attempts: 10, pct: b.targetUserId === X ? 10 : 40 }] });
  loadScript(c, SCRIPT);
  await flush(60);
  return c;
}
const myTotal = (c) => c.el('myTotal').textContent;
const myStatsHtml = (c) => c.el('myStats').innerHTML;
const n = (c, action) => c.calls.filter((x) => x.action === action).length;

(async () => {
  await test('起動: 自分・月の統計が入り、じぶんタブの合計が描かれている', async () => {
    const c = await boot();
    assert.strictEqual(c.ctx.state.myStats.period, YM);
    assert.strictEqual(myTotal(c), '合計 10/20 (50%)');
  });

  await test('じぶんタブ(自分・月): 通信を待たずに手元の値で即描画される', async () => {
    const c = await boot();
    c.el('myTotal').textContent = '(消した)';
    c.delays.push(500); // 最新化の応答は遅い
    c.run('loadMyView()');
    assert.strictEqual(myTotal(c), '合計 10/20 (50%)', '同期的に描かれていない');
  });

  await test('ホストが初めて見る人: 前の人の数字を残さず「読み込み中」→届いたらその人の数字', async () => {
    const c = await boot({ isHost: true });
    c.run('fillMyStatsWhoSelector()');
    c.el('myStatsWho').value = X;
    c.delays.push(80);
    c.run('loadMyView()');
    assert.ok(/読み込み中/.test(myStatsHtml(c)), '読み込み中になっていない: ' + myStatsHtml(c));
    assert.strictEqual(myTotal(c), '', '前の人の合計が残っている');
    await flush(150);
    assert.strictEqual(myTotal(c), '合計 1/10 (10%)');
  });

  await test('応答順の入れ替わり: X→Yと切り替え、Xの応答が後から届いてもYの表示のまま', async () => {
    const c = await boot({ isHost: true });
    c.el('myStatsWho').value = X; c.delays.push(200); c.run('loadMyView()');
    c.el('myStatsWho').value = Y; c.delays.push(20); c.run('loadMyView()');
    await flush(300);
    assert.strictEqual(myTotal(c), '合計 9/10 (90%)', 'Xの古い応答で上書きされた');
  });

  await test('2回目以降は控えで即表示(通信を待たない)', async () => {
    const c = await boot({ isHost: true });
    c.el('myStatsWho').value = X; c.run('loadMyView()'); await flush(60);
    c.el('myStatsWho').value = 'me'; c.run('loadMyView()'); await flush(60);
    c.el('myStatsWho').value = X; c.delays.push(500); c.run('loadMyView()');
    assert.strictEqual(myTotal(c), '合計 1/10 (10%)', '控えで即表示されていない');
  });

  await test('週表示中に記録の応答が来ても、週表示を自分・月で上書きしない', async () => {
    const c = await boot();
    c.run("state.myGranularity='week'"); c.el('myPeriodDate').value = '2026-09-24';
    c.handlers.getMyStats = (b) => stats(b.granularity === 'week' ? b.period : b.ym, b.granularity === 'week' ? { s1: [2, 4] } : { s1: [4, 10], s2: [6, 10] }, b.granularity);
    c.run('loadMyView()'); await flush(60);
    assert.strictEqual(myTotal(c), '合計 2/4 (50%)');
    c.run("applyMyStats(" + JSON.stringify(stats(YM, { s1: [5, 11], s2: [6, 10] })) + ")");
    assert.strictEqual(myTotal(c), '合計 2/4 (50%)', '週表示が上書きされた');
    assert.strictEqual(c.ctx.state.myStats.total.attempts, 21, '自分・月の状態は更新されるべき');
  });

  await test('月を切り替えた後に届いた前の月の応答は使わない', async () => {
    const c = await boot();
    c.run("state.ym='2026-08'");
    c.run("applyMyStats(" + JSON.stringify(stats('2026-09', { s1: [99, 100] })) + ")");
    assert.notStrictEqual(c.ctx.state.myStats.total.makes, 99);
  });

  await test('確率への足し引きの規則: 共通スポットのシチュエーション記録・別の月は数えず、マイスポットのシチュエーションは数える', async () => {
    const c = await boot();
    const s = JSON.parse(JSON.stringify(stats(YM, { s1: [4, 10] })));
    c.ctx.__s = s;
    assert.strictEqual(c.run("addRecToStats(__s, {spotId:'s1', makes:1, attempts:2, ym:'2026-09', situation:'HO'}, 1)"), false);
    assert.strictEqual(c.run("addRecToStats(__s, {spotId:'s1', makes:1, attempts:2, ym:'2026-08', situation:''}, 1)"), false);
    assert.strictEqual(c.run("addRecToStats(__s, {spotId:'p1', makes:1, attempts:2, ym:'2026-09', situation:'HO'}, 1)"), true);
    assert.strictEqual(c.run("addRecToStats(__s, {spotId:'s1', makes:1, attempts:2, ym:'2026-09', situation:''}, 1)"), true);
    assert.strictEqual(s.total.attempts, 14); assert.strictEqual(s.spots[0].attempts, 12); assert.strictEqual(s.spots[2].attempts, 2);
  });

  await test('フェスの即時反映: 倍になるのは日曜の日付の記録だけ', async () => {
    const c = await boot();
    const before = c.ctx.state.fest.displayTotal;
    c.run("applyOptimisticFest({date:'2026-09-24', attempts:10, userId:'Uself'})");
    assert.strictEqual(c.ctx.state.fest.displayTotal - before, 10, '平日の記録が倍になった');
    c.run("applyOptimisticFest({date:'2026-09-27', attempts:10, userId:'Uself'})");
    assert.strictEqual(c.ctx.state.fest.displayTotal - before, 30, '日曜の記録が倍になっていない');
  });


  await test('フェスの即時反映: 3倍デーのときは日曜の記録が3倍・バナーも「3倍デー」と出る(倍率が返らない古いサーバーなら2倍のまま)', async () => {
    const c = await boot({ patchInit: (d) => { d.fest.multiplier = 3; return d; } });
    assert.ok(c.el('festDoubleBanner').textContent.includes('本日は3倍デー') && c.el('festDoubleBanner').textContent.includes('3倍でチーム目標'), 'バナー: ' + c.el('festDoubleBanner').textContent);
    const before = c.ctx.state.fest.displayTotal;
    c.run("applyOptimisticFest({date:'2026-09-24', attempts:10, userId:'Uself'})");
    assert.strictEqual(c.ctx.state.fest.displayTotal - before, 10, '平日の記録は倍にならない');
    c.run("applyOptimisticFest({date:'2026-09-27', attempts:10, userId:'Uself'})");
    assert.strictEqual(c.ctx.state.fest.displayTotal - before, 40, '日曜の記録は3倍(10 + 30)');
    const old = await boot();   // fest() は multiplier を持たない(古いサーバー)
    assert.ok(old.el('festDoubleBanner').textContent.includes('本日は2倍デー'), '倍率が返らないときは2倍');
    const b2 = old.ctx.state.fest.displayTotal; old.run("applyOptimisticFest({date:'2026-09-27', attempts:10, userId:'Uself'})");
    assert.strictEqual(old.ctx.state.fest.displayTotal - b2, 20, '倍率が返らないときは2倍');
  });

  await test('送信済み記録の編集: その場で閉じて反映し、通信は裏で(完了を待たない)', async () => {
    const c = await boot();
    c.handlers.updateShot = (b) => ({ id: b.shotId, myStats: stats(YM, { s1: [8, 10], s2: [6, 10] }), history: HIST.map((h) => (h.id === 'h1' ? Object.assign({}, h, { makes: 8, pct: 80 }) : h)), streak: 2, fest: fest() });
    c.run("openEditShot(state.historyItems[0])");
    c.run("rec = {makes: 8, attempts: 10}");
    c.el('recSheetBg').classList.add('open');
    c.delays.push(300);
    const p = c.fire('recSave');
    assert.ok(!c.el('recSheetBg').classList.contains('open'), '通信を待たずに閉じていない');
    assert.strictEqual(c.ctx.state.myStats.total.makes, 14, '確率に即時反映されていない(10→14)');
    assert.strictEqual(c.ctx.state.historyItems[0].makes, 8);
    await p; await flush(400);
    assert.strictEqual(n(c, 'updateShot'), 1);
    assert.strictEqual(c.ctx.state.myStats.total.makes, 14);
  });

  await test('同じ記録を続けて2回編集: 送信は操作した順番どおり(2回目は1回目の完了後)', async () => {
    const c = await boot();
    const got = [];
    c.handlers.updateShot = (b) => { got.push(b.makes); return { id: b.shotId, myStats: stats(YM, { s1: [b.makes, 10], s2: [6, 10] }), history: HIST, streak: 2, fest: fest() }; };
    c.run("openEditShot(state.historyItems[0]); rec = {makes: 7, attempts: 10}");
    c.delays.push(200); c.fire('recSave');
    c.run("openEditShot(state.historyItems[0]); rec = {makes: 3, attempts: 10}");
    c.delays.push(10); c.fire('recSave');
    await flush(400);
    assert.deepStrictEqual(got, [7, 3], '送信順が入れ替わった: ' + JSON.stringify(got));
    const t = c.calls.filter((x) => x.action === 'updateShot').map((x) => x.t);
    assert.ok(t[1] >= t[0] + 150, '2回目が1回目の完了前に送られた');
  });

  await test('編集中に電波が切れた: 未送信キューに入り、履歴に「未送信」の印', async () => {
    const c = await boot();
    c.handlers.updateShot = () => { throw { network: true }; };
    c.run("openEditShot(state.historyItems[0]); rec = {makes: 2, attempts: 10}");
    await c.fire('recSave'); await flush(200);
    assert.strictEqual(c.ctx.state.pendingOps.length, 1);
    assert.strictEqual(c.ctx.state.pendingOps[0].action, 'updateShot');
    assert.strictEqual(c.ctx.state.historyItems[0].pendingEdit, true);
  });

  await test('編集がサーバーに拒否された: 正しい値に戻すため全体を取り直す', async () => {
    const c = await boot();
    c.handlers.updateShot = () => { throw { app: 'この記録を編集する権限がありません' }; };
    c.reset();
    c.run("openEditShot(state.historyItems[0]); rec = {makes: 9, attempts: 10}");
    await c.fire('recSave'); await flush(200);
    assert.ok(n(c, 'getMyStats') >= 1 && n(c, 'getHistory') >= 1, '取り直していない');
    assert.strictEqual(c.ctx.state.myStats.total.makes, 10, '拒否後に正しい値に戻っていない');
  });

  await test('送信済み記録の削除: その場で履歴から消え、確率から引かれ、削除は裏で送る', async () => {
    const c = await boot();
    c.handlers.deleteShot = (b) => ({ id: b.shotId, myStats: stats(YM, { s2: [6, 10] }), history: HIST.slice(1), streak: 1, fest: fest() });
    c.run("openEditShot(state.historyItems[0])");
    c.delays.push(300);
    c.fire('recDeleteBtn');
    assert.strictEqual(c.ctx.state.historyItems.length, 1, '履歴から即座に消えていない');
    assert.strictEqual(c.ctx.state.myStats.total.attempts, 10, '確率から即座に引かれていない');
    await flush(400);
    assert.strictEqual(n(c, 'deleteShot'), 1);
  });

  await test('月の切替: 月に関係のない「最近の記録」は取り直さない。前に見た月は控えで即コート反映', async () => {
    const c = await boot();
    c.run("state.ym='2026-08'; onYmChanged()"); await flush(60);   // 8月を1回見る(控えができる)
    c.run("state.ym='2026-09'; onYmChanged()"); await flush(60);
    c.reset();
    c.delays.push(500);
    c.run("state.ym='2026-08'; onYmChanged()");
    assert.strictEqual(c.ctx.state.myStats.period, '2026-08', '控えで即反映されていない');
    await flush(600);
    assert.strictEqual(n(c, 'getHistory'), 0, '履歴を取り直した');
    assert.strictEqual(n(c, 'getMyStats'), 1);
  });

  await test('推移: 初回は「読み込み中」、2回目は控えで即表示。古い応答で上書きしない', async () => {
    const c = await boot({ isHost: true });
    c.el('trendSpotSel').value = 's1';
    c.delays.push(80); c.run('loadTrend()');
    assert.ok(/読み込み中/.test(c.el('trendTable').innerHTML));
    await flush(150);
    assert.ok(!/読み込み中/.test(c.el('trendTable').innerHTML));
    c.el('trendWho').value = X; c.delays.push(200); c.run('loadTrend()');
    c.el('trendWho').value = 'me'; c.delays.push(500); c.run('loadTrend()');
    assert.strictEqual(c.ctx.state.trendPoints[0].pct, 40, '自分の推移が控えで即表示されていない');
    await flush(300);
    assert.strictEqual(c.ctx.state.trendPoints[0].pct, 40, 'Xの古い応答で上書きされた');
  });

  await test('推移の先読み: 控えが無ければ1回だけ取り、あれば取らない', async () => {
    const c = await boot();
    c.el('trendSpotSel').value = 's1';
    c.reset(); await c.run('prefetchTrendIfMissing()');
    assert.strictEqual(n(c, 'getTrend'), 1);
    c.reset(); await c.run('prefetchTrendIfMissing()');
    assert.strictEqual(n(c, 'getTrend'), 0);
  });

  await test('代理記録の相手切替: 統計と履歴を並行して取り、揃うまでコートに自分の数字を出さない', async () => {
    const c = await boot({ isHost: true });
    c.reset();
    c.delays.push(100, 100);
    c.run("state.recordingAs = {userId:'Ux', name:'Xさん'}");
    const p = c.run('switchProxyTarget()');
    await flush(20);
    assert.strictEqual(n(c, 'getMyStats') + n(c, 'getHistory'), 2, '並行して送られていない');
    assert.strictEqual(c.run('state.proxyStats'), null, '相手の統計が無いのに何か入っている');
    assert.ok(/読み込み中/.test(c.el('histCount').textContent), '履歴が読み込み中になっていない');
    await p;
    assert.strictEqual(c.ctx.state.proxyStats.total.makes, 1);
    assert.strictEqual(c.ctx.state.historyItems[0].id, 'x1');
  });

  await test('代理記録: 控えの相手の統計はライブ解放の判定に使わない', async () => {
    const c = await boot({ isHost: true });
    c.run("state.recordingAs = {userId:'Ux', name:'Xさん'}; state.proxyStats = {spots:[], __fromCache:true}; state.proxyStatsUserId='Ux'");
    assert.strictEqual(c.run('liveStatsSource()'), null);
    c.run("state.proxyStats.__fromCache = false");
    assert.ok(c.run('liveStatsSource()'));
  });

  await test('控えの件数上限: 81件目を書くと一番古いものから消える', async () => {
    const c = await boot();
    const baseKeys = JSON.parse(c.localStorage.getItem('tabCacheIndex_v1') || '[]').length;
    for (let i = 0; i < 90; i++) c.run("writeTabCache('k" + i + "', {v:" + i + "})");
    const idx = JSON.parse(c.localStorage.getItem('tabCacheIndex_v1'));
    assert.strictEqual(idx.length, 80);
    assert.strictEqual(c.localStorage.getItem('tabCache_v1_k0'), null, '古い控えが消えていない');
    assert.ok(c.localStorage.getItem('tabCache_v1_k89'));
    assert.ok(baseKeys >= 0);
  });

  await test('控えの履歴ではライブ解放の即時判定をしない(誤発火防止)', async () => {
    // 演出が実際に出る(解放画面が開く)かどうかで判定する。前提として、最新の履歴なら演出が出る条件を作る
    const mk = async (fresh) => {
      const c = await boot();
      const today = c.run('todayStr()'), ym = today.slice(0, 7);
      c.run("state.historyItems = [{id:'hh', date:'" + today + "', ym:'" + ym + "', spotId:'s1', spot:'左コーナー', makes:25, attempts:29, pct:86, situation:''}]");
      c.run('state.historyFresh = ' + fresh);
      c.run("predictLiveUnlock({situation:'', spotName:'左コーナー', ym:'" + ym + "', date:'" + today + "', userId:'Uself', spotId:'s1', makes:1, attempts:1, clientId:'c1'})");
      return c.el('unlockBg').classList.contains('open');
    };
    assert.strictEqual(await mk(true), true, '前提: 最新の履歴なら演出が出るはず');
    assert.strictEqual(await mk(false), false, '控えの履歴で演出が出た');
  });

  await test('編集前の値が取れない異常時でも、削除・編集は必ず送信される(画面からだけ消えて送られない、を防ぐ)', async () => {
    const c = await boot();
    c.handlers.deleteShot = (b) => ({ id: b.shotId, myStats: stats(YM, { s2: [6, 10] }), history: HIST.slice(1), streak: 1, fest: fest() });
    c.handlers.updateShot = (b) => ({ id: b.shotId, myStats: stats(YM, { s1: [4, 10], s2: [6, 10] }), history: HIST, streak: 2, fest: fest() });
    c.run("openEditShot(state.historyItems[0]); state.editingItem = null");
    await c.fire('recDeleteBtn'); await flush(100);
    assert.strictEqual(n(c, 'deleteShot'), 1, '削除が送信されなかった');
    c.run("openEditShot(state.historyItems[0]); state.editingItem = null; rec = {makes: 3, attempts: 10}");
    await c.fire('recSave'); await flush(100);
    assert.strictEqual(n(c, 'updateShot'), 1, '編集が送信されなかった');
  });

  await test('編集の保存を二度押し: 送信は1回・画面への反映も1回だけ', async () => {
    const c = await boot();
    c.handlers.updateShot = (b) => ({ id: b.shotId, myStats: stats(YM, { s1: [8, 10], s2: [6, 10] }), history: HIST, streak: 2, fest: fest() });
    c.run("openEditShot(state.historyItems[0]); rec = {makes: 8, attempts: 10}");
    c.delays.push(300, 300);
    c.fire('recSave'); c.fire('recSave');
    assert.strictEqual(c.ctx.state.myStats.total.makes, 14, '差分が二重に反映された(10→14のはず)');
    await flush(700);
    assert.strictEqual(n(c, 'updateShot'), 1, '二度送られた');
  });

  await test('削除を二度押し: 送信は1回・確率から引くのも1回だけ(未送信記録の取り消しでも同じ)', async () => {
    const c = await boot();
    c.handlers.deleteShot = (b) => ({ id: b.shotId, myStats: stats(YM, { s2: [6, 10] }), history: HIST.slice(1), streak: 1, fest: fest() });
    c.run("openEditShot(state.historyItems[0])");
    c.delays.push(300, 300);
    c.fire('recDeleteBtn'); c.fire('recDeleteBtn');
    assert.strictEqual(c.ctx.state.myStats.total.attempts, 10, '二重に引かれた(20→10のはず)');
    await flush(700);
    assert.strictEqual(n(c, 'deleteShot'), 1, '二度送られた');
    // 未送信記録の取り消し: 1回目でキューから消え、2回目が「送信済みの削除」として送られてしまわないこと
    c.reset();
    c.run("state.pendingShots.push({clientId:'pp1', userId:'Uself', spotId:'s1', spotName:'左コーナー', makes:2, attempts:5, date:'2026-09-25', ym:'2026-09', situation:''}); applyOptimisticShot(state.pendingShots[state.pendingShots.length-1])");
    const before = c.ctx.state.myStats.total.attempts;
    c.run("openEditShot({id:'pp1', spotId:'s1', spot:'左コーナー', makes:2, attempts:5, date:'2026-09-25', ym:'2026-09', situation:'', pending:true})");
    c.fire('recDeleteBtn'); c.fire('recDeleteBtn');
    await flush(100);
    assert.strictEqual(c.ctx.state.myStats.total.attempts, before - 5, '未送信記録の取り消しが二重に引かれた');
    assert.strictEqual(n(c, 'deleteShot'), 0, '未送信記録の削除がサーバーに送られた');
  });

  // ---- 初回案内(まだ1本も記録していない人に、最初の1記録をその場で終えてもらう) ----
  const FT = { id: 's3', name: 'フリースロー', x: 50, y: 40, order: 5, scope: 'shared', ownerId: '', situations: [] };
  const firstRun = (d) => { d.spots = SPOTS.concat([FT]); d.history = []; d.myStats = stats(YM, {}); d.streak = 0; return d; };
  const lastChips = (c) => c.el('firstRunChips')._children.slice(-6);
  const tapChip = (chip) => chip._listeners.click[0]({ preventDefault() {} });

  await test('初回案内: 履歴0件の人には「フリースロー」で5本の案内が出て、入った数をタップすると記録シートが5本/3本で開く', async () => {
    const c = await boot({ patchInit: firstRun });
    assert.ok(!c.el('firstRunCard').classList.contains('hidden'), '初回案内が出ていない');
    assert.ok(/フリースロー/.test(c.el('firstRunDesc').textContent), c.el('firstRunDesc').textContent);
    const chips = lastChips(c);
    assert.strictEqual(chips.length, 6);
    assert.strictEqual(chips[3].textContent, '3本');
    tapChip(chips[3]);
    assert.ok(c.el('recSheetBg').classList.contains('open'), '記録シートが開いていない');
    assert.ok(/フリースロー/.test(c.el('recSpotName').textContent), c.el('recSpotName').textContent);
    assert.strictEqual(String(c.el('valAttempts').textContent), '5');
    assert.strictEqual(String(c.el('valMakes').textContent), '3');
  });

  await test('初回案内: 「フリースロー」という名前のスポットが無ければ共通スポットの先頭を使う', async () => {
    const c = await boot({ patchInit: (d) => { d.history = []; return d; } });
    assert.ok(!c.el('firstRunCard').classList.contains('hidden'));
    assert.ok(/左コーナー/.test(c.el('firstRunDesc').textContent), c.el('firstRunDesc').textContent);
  });

  await test('初回案内: 記録がある人・ホストには出ない', async () => {
    const c1 = await boot();
    assert.ok(c1.el('firstRunCard').classList.contains('hidden'), '記録がある人に出ている');
    const c2 = await boot({ isHost: true, patchInit: (d) => { d.history = []; return d; } });
    assert.ok(c2.el('firstRunCard').classList.contains('hidden'), 'ホストに出ている');
  });

  await test('初回案内: 1本目を保存した瞬間に案内が消え、はじめての記録として祝う(サーバー応答を待たない・応答後も戻らない)', async () => {
    const c = await boot({ patchInit: firstRun });
    c.handlers.recordShot = (b) => ({ id: b.clientId, myStats: stats(YM, { s3: [3, 5] }), history: [{ id: b.clientId, date: b.date, ym: YM, spotId: 's3', spot: 'フリースロー', makes: 3, attempts: 5, pct: 60, situation: '' }], streak: 1 });
    tapChip(lastChips(c)[3]);
    c.delays.push(500);
    c.fire('recSave');
    assert.ok(c.el('firstRunCard').classList.contains('hidden'), '保存直後に案内が消えていない');
    assert.ok(/はじめての記録/.test(c.el('toast').textContent), c.el('toast').textContent);
    await flush(700);
    assert.ok(c.el('firstRunCard').classList.contains('hidden'), 'サーバー応答後に案内が戻った');
    assert.strictEqual(n(c, 'recordShot'), 1);
    assert.strictEqual(c.calls.find((x) => x.action === 'recordShot').body.attempts, 5);
  });

  // ---- フェスのカウントダウン(開催前も「次の山」が見える) ----
  const nextFest = { name: 'シュートフェス', monday: '2026-10-19', sunday: '2026-10-25', daysUntil: 7, tiers: [1000, 2000, 3000] };
  await test('フェス開催前: 7日前からカードに「次のシュートフェス・あと7日・10/19(月)〜10/25(日)」が出て、メーターは隠れる。開催中の値が来たら戻る', async () => {
    const c = await boot({ patchInit: (d) => { d.fest = { enabled: false, next: nextFest }; return d; } });
    assert.ok(!c.el('festCard').classList.contains('hidden'), 'カードが隠れている');
    assert.strictEqual(c.el('festTierBadge').textContent, 'あと7日');
    assert.strictEqual(c.el('festSub').textContent, '10/19(月)〜10/25(日)');
    assert.ok(c.el('festMeterWrap').classList.contains('hidden'), 'メーターが見えている');
    assert.ok(/3000/.test(c.el('festNextBody').textContent));
    c.run('applyFestStatus(' + JSON.stringify(fest()) + ')');
    assert.ok(!c.el('festMeterWrap').classList.contains('hidden'), '開催中なのにメーターが隠れたまま');
    assert.ok(c.el('festNextBody').classList.contains('hidden'));
    assert.strictEqual(c.el('festTierBadge').textContent, '2/3段階');
  });

  await test('フェス終了後: 結果と一緒に「次回は◯/◯〜」が出る。前日は「明日から！」。nextも無ければカード自体を隠す', async () => {
    const c = await boot({ patchInit: (d) => { d.fest = Object.assign(fest(), { isSunday: false, isOver: true, next: nextFest }); return d; } });
    assert.ok(/次回は 10\/19\(月\)〜10\/25\(日\)/.test(c.el('festSub').textContent), c.el('festSub').textContent);
    c.run('applyFestStatus({enabled:false, next:' + JSON.stringify(Object.assign({}, nextFest, { daysUntil: 1 })) + '})');
    assert.strictEqual(c.el('festTierBadge').textContent, '明日から！');
    c.run('applyFestStatus({enabled:false})');
    assert.ok(c.el('festCard').classList.contains('hidden'));
    c.run('applyFestStatus(' + JSON.stringify(fest()) + ')');
    c.run('applyFestStatus({enabled:false, next:' + JSON.stringify(Object.assign({}, nextFest, { daysUntil: 8 })) + '})');
    assert.ok(c.el('festCard').classList.contains('hidden'), '開催の8日前なのにフェスのカードが出ている');
  });

  // ---- Google側の一時的な不調(doGetの返事が混ざる・エラーページ)で記録を失わない ----
  const DOGET = () => ({ status: 'alive', time: '2026-10-08T07:07:30.817Z', version: '2026-10-02a' });
  const okRecord = (b) => ({ id: b.clientId, myStats: stats(YM, { s1: [4, 10], s2: [9, 15] }), history: [{ id: b.clientId, date: b.date, ym: YM, spotId: 's2', spot: 'トップ', makes: 3, attempts: 5, pct: 60, situation: '' }].concat(HIST), streak: 3 });
  function saveOne(c) { c.run("openRecord(state.spots[1], {attempts:5, makes:3})"); return c.fire('recSave'); }

  await test('不調1: 保存の返事にdoGetの返事が混ざっても、同じclientIdでやり直して保存され、エラー表示もキュー残りも無い', async () => {
    const c = await boot();
    let k = 0;
    c.handlers.recordShot = (b) => (k++ === 0 ? DOGET() : okRecord(b));
    saveOne(c);
    await flush(150);
    const sent = c.calls.filter((x) => x.action === 'recordShot');
    assert.strictEqual(sent.length, 2, '再試行していない: ' + sent.length);
    assert.strictEqual(sent[0].body.clientId, sent[1].body.clientId, 'やり直しで別の記録として送っている');
    assert.ok(!/保存できませんでした/.test(c.el('toast').textContent), c.el('toast').textContent);
    assert.strictEqual(c.ctx.state.pendingShots.length, 0);
    assert.strictEqual(c.ctx.state.historyItems[0].id, sent[0].body.clientId);
  });

  await test('不調2: 何度やってもdoGetの返事なら、記録は消さずに未送信キューへ回す', async () => {
    const c = await boot();
    c.handlers.recordShot = () => DOGET();
    saveOne(c);
    await flush(150);
    assert.strictEqual(c.ctx.state.pendingShots.length, 1, '記録が消えた');
    assert.ok(/未送信/.test(c.el('toast').textContent), c.el('toast').textContent);
  });

  await test('不調3: エラーページ(JSONでない返事)も通信エラー扱いで再試行され、保存される', async () => {
    const c = await boot();
    let k = 0;
    c.handlers.recordShot = (b) => { if (k++ === 0) throw { html: 404 }; return okRecord(b); };
    saveOne(c);
    await flush(150);
    assert.strictEqual(n(c, 'recordShot'), 2);
    assert.strictEqual(c.ctx.state.pendingShots.length, 0);
    assert.ok(!/保存できませんでした/.test(c.el('toast').textContent), c.el('toast').textContent);
  });

  await test('不調4: 未送信キューの自動送信でdoGetの返事が来ても、キューから消さない(以前は「送信しました」と出して消えていた)', async () => {
    const c = await boot();
    c.handlers.recordShot = () => DOGET();
    c.run("state.pendingShots.push({clientId:'pq1', actingUserId:'Uself', userId:'Uself', displayName:'自分', spotId:'s1', spotName:'左コーナー', makes:2, attempts:5, date:'2026-09-25', ym:'2026-09', situation:''})");
    c.reset();
    await c.run('trySyncPending()');
    assert.strictEqual(n(c, 'recordShot'), 1);
    assert.strictEqual(c.ctx.state.pendingShots.length, 1, '未送信の記録が消えた');
    assert.ok(!/送信しました/.test(c.el('toast').textContent), c.el('toast').textContent);
  });

  await test('照合: 未送信キューの記録がサーバーの履歴に既にあれば(確認の返事だけ届かなかった)、キューから外し、確率に二重に足さない', async () => {
    const pend = { clientId: 'c-dup', actingUserId: ME, userId: ME, displayName: '自分', spotId: 's1', spotName: '左コーナー', makes: 2, attempts: 5, date: '2026-09-25', ym: YM, situation: '' };
    const c = await boot({
      localStorage: { pendingShots_v1: JSON.stringify([pend]) },
      patchInit: (d) => { d.history = [{ id: 'c-dup', date: '2026-09-25', ym: YM, spotId: 's1', spot: '左コーナー', makes: 2, attempts: 5, pct: 40, situation: '' }].concat(d.history); return d; },
    });
    assert.strictEqual(c.ctx.state.pendingShots.length, 0, 'キューに残っている');
    assert.strictEqual(c.ctx.state.myStats.total.attempts, 20, '二重に足された: ' + c.ctx.state.myStats.total.attempts);
    assert.strictEqual(n(c, 'recordShot'), 0, '保存済みの記録をもう一度送った');
  });

  // ---- 初めて開いた端末(前回の控えが無い): サーバーの返事を待たずに記録できる ----
  async function bootSlow(opts) { // 最初のinitの返事を遅らせて起動する(返事が来る前の状態を見るため)
    opts = opts || {};
    const c = makeClient({ userId: ME, localStorage: opts.localStorage });
    c.handlers.init = (b) => { const d = initData(false); if (opts.initFail) throw { network: true }; return opts.patchInit ? opts.patchInit(d, b) : d; };
    c.handlers.getMyStats = () => stats(YM, {});
    c.handlers.getHistory = () => ({ items: [] });
    c.delays.push(opts.initDelay == null ? 600 : opts.initDelay);
    loadScript(c, SCRIPT);
    await flush(60);
    return c;
  }
  const noHistory = (d) => { d.history = []; d.myStats = stats(YM, {}); d.streak = 0; return d; };

  await test('初回の端末: 起動データの返事が来る前でも、内蔵の共通スポット8つでコートが描かれ、初回案内が出る', async () => {
    const c = await bootSlow({ patchInit: noHistory });
    assert.strictEqual(c.ctx.state.bootstrapping, true, '内蔵スポットで仮表示になっていない');
    assert.strictEqual(c.ctx.state.spots.length, 8);
    assert.ok(c.ctx.state.spots.some((s) => s.name === 'フリースロー'));
    assert.ok(c.el('courtWrap')._children.length >= 8, 'コートにスポットが描かれていない: ' + c.el('courtWrap')._children.length);
    assert.ok(!c.el('firstRunCard').classList.contains('hidden'), '初回案内が出ていない');
    assert.ok(/フリースロー/.test(c.el('firstRunDesc').textContent));
  });

  await test('初回の端末: 返事を待たずに1本目を記録でき、記録は返事を待たずに送られる。返事が届いたら本物のスポットに置き換わる', async () => {
    const c = await bootSlow({ patchInit: noHistory, initDelay: 800 });
    c.handlers.recordShot = (b) => ({ id: b.clientId, myStats: stats(YM, { s1: [3, 5] }), history: [{ id: b.clientId, date: b.date, ym: YM, spotId: 's1', spot: '左コーナー', makes: 3, attempts: 5, pct: 60, situation: '' }], streak: 1 });
    c.run("openRecord(state.spots.filter(function(s){return s.name==='フリースロー';})[0], {attempts:5, makes:3})");
    c.fire('recSave');
    await flush(50);
    assert.ok(c.ctx.state.bootstrapping, 'まだ返事前のはず');
    assert.strictEqual(n(c, 'recordShot'), 1, '返事を待たずに送られていない');
    const sent = c.calls.find((x) => x.action === 'recordShot').body;
    assert.strictEqual(sent.spotName, 'フリースロー');
    assert.strictEqual(sent.spotId, '185a2225-041b-4cc4-95fd-166c0f0e946c');
    assert.ok(c.el('firstRunCard').classList.contains('hidden'), '保存後も初回案内が出ている');
    await flush(900);
    assert.strictEqual(c.ctx.state.bootstrapping, false);
    assert.strictEqual(c.ctx.state.spots.length, 3, '本物のスポットに置き換わっていない');
  });

  await test('初回の端末: 起動データの取得が失敗しても、エラー画面にせず内蔵スポットのまま記録でき、記録は未送信キューに入る', async () => {
    const c = await bootSlow({ initFail: true, initDelay: 5 });
    await flush(250);
    assert.ok(!c.el('loadErrorBg').classList.contains('open'), '記録できるのにエラー画面が出ている');
    assert.strictEqual(c.ctx.state.bootstrapping, true);
    c.handlers.recordShot = () => { throw { network: true }; };
    c.run("openRecord(state.spots[0], {attempts:5, makes:2})");
    c.fire('recSave');
    await flush(250);
    assert.strictEqual(c.ctx.state.pendingShots.length, 1, '未送信キューに入っていない');
  });

  await test('送信中の記録: 返事待ちの間に起動データ(その記録を含まない)が届いても、確率と履歴から消えず「送信中」と出る。返事が来たら普通の行になる', async () => {
    const c = await boot();
    c.handlers.recordShot = (b) => ({ id: b.clientId, myStats: stats(YM, { s1: [7, 15], s2: [6, 10] }), history: [{ id: b.clientId, date: b.date, ym: YM, spotId: 's1', spot: '左コーナー', makes: 3, attempts: 5, pct: 60, situation: '' }].concat(HIST), streak: 3 });
    c.delays.push(800);
    c.run("openRecord(state.spots[0], {attempts:5, makes:3})");
    c.el('recDate').value = '2026-09-25'; // 表示中の月(YM)の日付にする(実行日が別の月だと確率に数えられないため)
    c.fire('recSave');
    await flush(40);
    assert.strictEqual(c.ctx.state.myStats.total.attempts, 25);
    c.run('applyBootData(' + JSON.stringify(initData()) + ')'); // 記録を含まない起動データが、返事待ちの間に届く
    assert.strictEqual(c.ctx.state.myStats.total.attempts, 25, '送信中の記録が確率から消えた: ' + c.ctx.state.myStats.total.attempts);
    assert.ok(/送信中/.test(c.el('historyList')._children.map((x) => x.innerHTML).join('')), '履歴に「送信中」が出ていない');
    await flush(900);
    assert.ok(!/送信中/.test(c.el('historyList')._children.map((x) => x.innerHTML).join('')), '返事が来たのに送信中のまま');
    assert.strictEqual(Object.keys(c.ctx.state.inFlight).length, 0);
  });

  await test('保存直後の履歴: 返事を待つ間は「送信中」の行がすぐ出て、通信できなければ「未送信」の行に切り替わる(以前は何も出なかった)', async () => {
    const c = await boot();
    const rows = () => c.el('historyList')._children.map((x) => x.innerHTML).join('');
    c.handlers.recordShot = () => { throw { network: true }; };
    c.delays.push(100);
    c.run("openRecord(state.spots[0], {attempts:5, makes:3})");
    c.el('recDate').value = '2026-09-25';
    c.fire('recSave');
    await flush(20);
    assert.ok(/送信中/.test(rows()), '保存直後に履歴へ出ていない: ' + rows().slice(0, 120));
    await flush(500);
    assert.ok(/未送信/.test(rows()) && !/送信中/.test(rows()), '未送信に切り替わっていない: ' + rows().slice(0, 160));
    assert.strictEqual(c.ctx.state.pendingShots.length, 1);
  });

  // ---- 利用状況(開いた事実・待ち時間)を次の起動データ取得にまとめて送る ----
  await test('利用状況: 開いた事実がinitに載って送られ、サーバーが受け取った件数だけ端末から消える。古いサーバー(件数を返さない)なら残して次回また送る', async () => {
    let seen = null;
    const c = await boot({ patchInit: (d, b) => { seen = b; d.usageAccepted = (b.usage || []).length; return d; } });
    assert.ok(seen && Array.isArray(seen.usage) && seen.usage.some((u) => u.k === 'open' && u.v === c.run('APP_VERSION')), JSON.stringify(seen));
    assert.strictEqual(c.run('usageQueue.length'), 0, '届いたのに端末に残っている');
    const c2 = await boot({ patchInit: (d) => d });
    assert.ok(c2.run('usageQueue.length') >= 1, '届いたか分からないのに消した');
  });

  await test('利用状況: 開いている間の通信の秒数と成否が集計され、次に開いた時に「前回分」としてまとめて送られる', async () => {
    const c1 = await boot({ patchInit: (d) => d });
    c1.handlers.getHistory = () => { throw { network: true }; };
    await c1.run("api('getHistory', {userId:'Uself', targetUserId:'Uself', limit:20}).catch(function(){})");
    const cur = JSON.parse(c1.store.get('usageCurrent_v1'));
    assert.ok(cur.calls.init && cur.calls.init.ok >= 1, 'initの成功が記録されていない');
    assert.ok(cur.calls.getHistory && cur.calls.getHistory.fail === 1 && cur.calls.getHistory.retried === 1, JSON.stringify(cur.calls));
    assert.ok(typeof cur.freshMs === 'number', '最新データが届くまでの秒数が記録されていない');
    let seen = null;
    const c2 = await boot({ localStorage: Object.fromEntries(c1.store), patchInit: (d, b) => { seen = b; d.usageAccepted = (b.usage || []).length; return d; } });
    const sums = seen.usage.filter((u) => u.k === 'sum');
    assert.strictEqual(sums.length, 1, '前回分の集計が送られていない: ' + JSON.stringify(seen.usage.map((u) => u.k)));
    assert.ok(sums[0].calls.getHistory.fail === 1);
    assert.ok(c2.run('usageQueue.length') === 0);
  });

  // ---- 代理記録だけできる人(canProxy): 他の人の記録を追加できるが、その人の成績・履歴は見られない ----
  const recorderInit = (d) => { d.isHost = false; d.canProxy = true; return d; };
  const selectProxy = async (c, uid) => { c.el('proxySel').value = uid; await c.fire('proxySel', 'change'); await flush(80); };

  await test('代理記録だけできる人: 「記録対象」が出て(新しい人の追加は無し)、他の人を選んでも成績・履歴を取りに行かない', async () => {
    const c = await boot({ patchInit: recorderInit });
    assert.ok(!c.el('proxyCard').classList.contains('hidden'), '記録対象が出ていない');
    const opts = c.el('proxySel').options.map((o) => o.value);
    assert.ok(opts.includes(X), '他の人が選べない: ' + JSON.stringify(opts));
    assert.ok(!opts.includes('__add__'), '代理メンバーの作成が出ている');
    c.reset();
    await selectProxy(c, X);
    assert.strictEqual(n(c, 'getMyStats') + n(c, 'getHistory'), 0, '他人の成績・履歴をサーバーに問い合わせている');
    assert.ok(/表示されません/.test(c.el('proxyHint').textContent), c.el('proxyHint').textContent);
    assert.ok(/記録として保存されます/.test(c.el('courtHint').textContent), c.el('courtHint').textContent);
  });

  await test('代理記録だけできる人: 相手の分として記録を送り(持ち主=相手、操作者=自分)、保存できたことを伝える。成績・履歴は取りに行かない', async () => {
    const c = await boot({ patchInit: recorderInit });
    c.handlers.recordShot = (b) => ({ id: b.clientId, myStats: stats(YM, { s1: [4, 10], s2: [6, 10] }), history: JSON.parse(JSON.stringify(HIST)), streak: 2, trophyOwner: b.userId });
    await selectProxy(c, X);
    c.reset();
    c.run("openRecord(state.spots[0], {attempts:5, makes:3})");
    c.el('recDate').value = '2026-09-25';
    c.fire('recSave');
    await flush(200);
    const sent = c.calls.find((x) => x.action === 'recordShot').body;
    assert.strictEqual(sent.userId, X);
    assert.strictEqual(sent.actingUserId, ME);
    assert.strictEqual(n(c, 'getHistory') + n(c, 'getMyStats'), 0, '保存後に他人の成績・履歴を取りに行っている');
    assert.ok(/記録を保存しました/.test(c.el('toast').textContent) && /Xさん/.test(c.el('toast').textContent), c.el('toast').textContent);
    assert.ok(!/保存できませんでした/.test(c.el('toast').textContent));
  });

  await test('代理記録: 普通の選手には「記録対象」が出ない。ホストには新しい人の追加も出て、相手の成績を取りに行く', async () => {
    const p = await boot();
    assert.ok(p.el('proxyCard').classList.contains('hidden'), '普通の選手に出ている');
    const h = await boot({ isHost: true });
    assert.ok(!h.el('proxyCard').classList.contains('hidden'));
    assert.ok(h.el('proxySel').options.some((o) => o.value === '__add__'), 'ホストに「新しい人を追加」が無い');
    h.reset();
    await selectProxy(h, X);
    assert.ok(h.calls.some((x) => x.action === 'getMyStats' && x.body.targetUserId === X), 'ホストが相手の成績を取りに行っていない');
  });

  // ---- 運営が表示名を固定している人(だいちゃん): ヘッダー・設定・記録に付く名前が、LINEの表示名ではなく固定名になる ----
  await test('名前の固定: initが固定名を返す人は、ヘッダー・設定の名前欄・端末の控えが固定名になり、記録にもその名前が付く。固定が無い人は変わらない', async () => {
    const c = await boot({ patchInit: (d) => { d.displayNameOverride = 'だいちゃん'; return d; } });
    assert.strictEqual(c.el('who').textContent, 'だいちゃん さん');
    assert.strictEqual(c.el('displayNameInput').value, 'だいちゃん');
    assert.strictEqual(c.ctx.state.user.displayName, 'だいちゃん');
    assert.strictEqual(c.store.get('displayNameOverride_' + ME), 'だいちゃん');
    c.handlers.recordShot = (b) => ({ id: b.clientId, myStats: stats(YM, { s1: [7, 15], s2: [6, 10] }), history: JSON.parse(JSON.stringify(HIST)), streak: 2 });
    c.run("openRecord(state.spots[0], {attempts:5, makes:3})");
    c.el('recDate').value = '2026-09-25';
    c.fire('recSave');
    await flush(150);
    assert.strictEqual(c.calls.find((x) => x.action === 'recordShot').body.displayName, 'だいちゃん');
    const plain = await boot();
    assert.strictEqual(plain.el('who').textContent, '自分 さん', '固定のない人の名前が変わった: ' + plain.el('who').textContent);
    assert.strictEqual(plain.store.get('displayNameOverride_' + ME), undefined, '固定のない人に名前の控えが作られた');
  });

  await test('名前の固定: 設定で別の名前を入れて保存しても、サーバーが決めた名前(固定名)が画面に出る。固定のない人は入れた名前になる', async () => {
    const c = await boot({ patchInit: (d) => { d.displayNameOverride = 'だいちゃん'; return d; } });
    c.handlers.renameUser = () => ({ updated: 0, displayName: 'だいちゃん' });
    c.el('displayNameInput').value = 'ほかの名前';
    await c.fire('saveNameBtn');
    await flush(80);
    assert.strictEqual(c.el('who').textContent, 'だいちゃん さん');
    assert.strictEqual(c.el('displayNameInput').value, 'だいちゃん');
    const p = await boot();
    p.handlers.renameUser = (b) => ({ updated: 3, displayName: b.displayName });
    p.el('displayNameInput').value = '新しい名前';
    await p.fire('saveNameBtn');
    await flush(80);
    assert.strictEqual(p.el('who').textContent, '新しい名前 さん');
  });

  // ---- 着せ替え(ジャンル+色違い。端末ごとに保存・サーバーには送らない) ----
  const attr = (c, k) => c.document.documentElement.getAttribute(k);
  const skinAttr = (c) => attr(c, 'data-skin');
  const toneAttr = (c) => attr(c, 'data-tone');
  const fontLinks = (c) => c.document.head._children.filter((x) => x.rel === 'stylesheet').map((x) => x.href);
  const sheetBtns = (c) => c.el('skinSheetBody')._children[0]._children;
  const genreBtn = (c, id) => sheetBtns(c).find((b) => b.dataset.skin === id);
  const toneBtn = (c, id) => sheetBtns(c).find((b) => b.dataset.tone === id);
  const isOpen = (c) => c.el('skinSheetBg').classList.contains('open');
  const tapEl = (el) => Promise.all((el._listeners.click || []).map((f) => f({ preventDefault() {}, target: el })));
  const TESTER = 'Ub47dc7fc4f136b8bd1551dbb2df86d68'; // 試験期間中に着せ替えを使える人(index.html の SKIN_TESTER_IDS)

  await test('着せ替え: 何も選んでいない端末はデフォルト(DEFAULT_SKIN_ID)になる。色違いの印(data-tone)は付けない', async () => {
    const c = await boot({ userId: TESTER });
    assert.strictEqual(c.ctx.currentSkinId, c.run('DEFAULT_SKIN_ID'));
    assert.strictEqual(skinAttr(c), c.run('DEFAULT_SKIN_ID'));
    assert.strictEqual(toneAttr(c), null);
  });

  await test('着せ替え: お正月の初回だけ「お正月」に切り替わる。新春2027への切り替え後に自分で選んだ人と、その後に選び直した人の選択は残る', async () => {
    const start = (localStorage) => boot({ userId: TESTER, firstSkinSwitch: true, localStorage });
    const c = await start({ skin_v1: 'arcade', tone_v1: 'red' });
    assert.strictEqual(c.ctx.currentSkinId, 'ganjitsu');
    assert.strictEqual(toneAttr(c), null);
    const again = await start(Object.assign(Object.fromEntries(c.store), { skin_v1: 'arcade', tone_v1: 'red' }));
    assert.strictEqual(again.ctx.currentSkinId, 'arcade', '選び直した着せ替えが次の起動で戻された');
    assert.strictEqual((await start({})).ctx.currentSkinId, 'ganjitsu', '初めて開いた人');
    assert.strictEqual((await start({ skin_shinnen2027_forced_v1: '1', skin_v1: 'shinnen', tone_v1: 'kohaku' })).ctx.currentSkinId, 'ganjitsu', '自動で新春2027になっていた人');
    const own = await start({ skin_shinnen2027_forced_v1: '1', skin_v1: 'manga', tone_v1: 'standard' });
    assert.strictEqual(own.ctx.currentSkinId, 'manga', '元日の昼のあと自分で選んだ着せ替えを上書きした');
  });

  await test('着せ替え: 記録がある場所だけに印(has-rec)が付く。見本の絵の指定が style の途中で切れない。使う絵のファイルが全部ある', async () => {
    const c = await boot({ userId: TESTER });
    const marks = c.el('courtWrap')._children.filter((e) => /^spot/.test(e.className)).map((e) => /記録<\/div>/.test(e.innerHTML) === !/has-rec/.test(e.className));
    assert.ok(marks.length > 1 && marks.every(Boolean), '印と本数が合っていない: ' + marks.join());
    await tapEl(c.el('skinOpenBtn'));
    const html = genreBtn(c, 'ganjitsu').innerHTML;
    assert.ok(/url\('assets\/ganjitsu-daruma-red/.test(html) && !/url\("/.test(html), html.slice(0, 300));
    const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
    const files = new Set((fs.readFileSync(path.join(root, 'index.html'), 'utf8').match(/assets\/ganjitsu-[a-z-]+\.svg/g)) || []);
    assert.ok(files.size >= 16, '絵の数: ' + files.size);
    files.forEach((f) => assert.ok(fs.existsSync(path.join(root, f)), f + ' がない'));
  });

  await test('着せ替え: 保存済みの「ネオンアーケード/レッド」は起動直後に当たり、その着せ替え用のフォントだけ1回読み込む', async () => {
    const c = await boot({ userId: TESTER, localStorage: { skin_v1: 'arcade', tone_v1: 'red' } });
    assert.strictEqual(skinAttr(c), 'arcade');
    assert.strictEqual(toneAttr(c), 'red');
    const links = fontLinks(c);
    assert.strictEqual(links.length, 1, 'フォントの読み込みが1回でない: ' + links.join(','));
    assert.ok(/DotGothic16/.test(links[0]), links[0]);
  });

  await test('着せ替え: 色違いが標準・未保存・別ジャンルの色なら、そのジャンルの標準色になる。知らないジャンルはデフォルトに戻す', async () => {
    const a = await boot({ userId: TESTER, localStorage: { skin_v1: 'arcade' } });
    assert.strictEqual(skinAttr(a), 'arcade');
    assert.strictEqual(toneAttr(a), null, '色違いが未保存なのに印が付いた');
    const b = await boot({ userId: TESTER, localStorage: { skin_v1: 'arcade', tone_v1: 'amber' } }); // amberはスコアボードの色
    assert.strictEqual(skinAttr(b), 'arcade');
    assert.strictEqual(toneAttr(b), null, '別ジャンルの色違いが当たった');
    const c = await boot({ userId: TESTER, localStorage: { skin_v1: 'neon<script>', tone_v1: 'red' } });
    assert.strictEqual(c.ctx.currentSkinId, c.run('DEFAULT_SKIN_ID'));
    assert.strictEqual(skinAttr(c), c.run('DEFAULT_SKIN_ID'));
    assert.strictEqual(toneAttr(c), null);
    const d = await boot({ userId: TESTER, localStorage: { skin_v1: 'classic', tone_v1: 'blue' } });
    assert.strictEqual(skinAttr(d), 'classic', '「いつもの」の色違いはジャンルの印も要る');
    assert.strictEqual(toneAttr(d), 'blue');
  });

  await test('着せ替え(一般ユーザー): カードは出るが選択肢は PUBLIC_SKIN_IDS だけ。それ以外の保存はデフォルトに戻り、色違いは標準色に寄る', async () => {
    const c = await boot({ localStorage: { skin_v1: 'arcade', tone_v1: 'red' } }); // 一般ユーザー(Uself)で、選べない着せ替えが残っている端末
    assert.ok(!c.el('skinCard').classList.contains('hidden'), '一般ユーザーにカードが出ていない');
    assert.strictEqual(skinAttr(c), c.run('DEFAULT_SKIN_ID'), '選べない着せ替えの保存がデフォルトに戻っていない');
    assert.strictEqual(toneAttr(c), null, '一般ユーザーに色違いが残っている');
    assert.strictEqual(c.store.get('skin_v1'), undefined);
    assert.strictEqual(c.store.get('tone_v1'), undefined);
    // ピッカーは公開中のものだけ(その順)
    await tapEl(c.el('skinOpenBtn'));
    assert.deepStrictEqual(sheetBtns(c).map((b) => b.dataset.skin), JSON.parse(c.run('JSON.stringify(PUBLIC_SKIN_IDS)')), '一般ユーザーの選択肢が公開中のものと違う');
    assert.strictEqual(genreBtn(c, c.run('DEFAULT_SKIN_ID'))._attrs['aria-pressed'], 'true');
    // 「いつもの」をタップすると色選択を挟まず黒×オレンジに切り替わり、シートが閉じる
    await tapEl(genreBtn(c, 'classic'));
    assert.strictEqual(c.ctx.currentSkinId, 'classic');
    assert.strictEqual(c.ctx.currentToneId, 'orange');
    assert.strictEqual(skinAttr(c), null, '「いつもの」の標準色は印なしのはず');
    assert.strictEqual(c.store.get('skin_v1'), 'classic');
    assert.strictEqual(c.store.get('tone_v1'), 'orange');
    assert.ok(!isOpen(c), '選んだらシートが閉じる');
    assert.strictEqual(c.el('skinNowName').textContent, 'いつもの');
    // 体育館の床に戻せる
    await tapEl(c.el('skinOpenBtn'));
    await tapEl(genreBtn(c, 'hardwood'));
    assert.strictEqual(skinAttr(c), 'hardwood');
    assert.strictEqual(c.store.get('skin_v1'), 'hardwood');
    // 「いつもの」の色違いが保存されていたら黒×オレンジの標準色に寄る
    const d = await boot({ localStorage: { skin_v1: 'classic', tone_v1: 'blue' } });
    assert.strictEqual(d.ctx.currentSkinId, 'classic');
    assert.strictEqual(d.ctx.currentToneId, 'orange', '一般ユーザーの「いつもの」が黒×オレンジに寄っていない');
    assert.strictEqual(d.store.get('tone_v1'), 'orange');
    // 運営IDになると全ジャンルが出る
    c.run("SKIN_TESTER_IDS.push('Uself')");
    await tapEl(c.el('skinOpenBtn'));
    assert.strictEqual(sheetBtns(c).length, c.run('SKINS.length'), '運営に全ジャンルが出ていない');
  });

  await test('着せ替え: 「変える」でシートが開き、ジャンル→色の順に選べる。選ぶとその場で変わり端末に保存され、通信は発生しない', async () => {
    const c = await boot({ userId: TESTER });
    c.reset();
    await tapEl(c.el('skinOpenBtn'));
    assert.ok(isOpen(c), 'シートが開かない');
    assert.strictEqual(sheetBtns(c).length, c.run('SKINS.length'), 'ジャンル一覧の数が合わない');
    assert.strictEqual(genreBtn(c, c.run('DEFAULT_SKIN_ID'))._attrs['aria-pressed'], 'true', 'デフォルトが選択中になっていない');
    assert.ok(c.el('skinSheetBack').classList.contains('hidden'), 'ジャンル一覧に「もどる」が出ている');
    // 色違いのあるジャンルを押す → 色の一覧になる(まだ変わらない)
    await tapEl(genreBtn(c, 'arcade'));
    assert.strictEqual(skinAttr(c), c.run('DEFAULT_SKIN_ID'), 'ジャンルを押しただけで変わった');
    assert.ok(!c.el('skinSheetBack').classList.contains('hidden'), '色の一覧に「もどる」が無い');
    assert.strictEqual(sheetBtns(c).length, c.run('SKIN_TONE_IDS.arcade.length'), '色の数が合わない');
    await tapEl(toneBtn(c, 'red'));
    assert.strictEqual(skinAttr(c), 'arcade');
    assert.strictEqual(toneAttr(c), 'red');
    assert.strictEqual(c.store.get('skin_v1'), 'arcade');
    assert.strictEqual(c.store.get('tone_v1'), 'red');
    assert.ok(/ネオンアーケード／レッド/.test(c.el('toast').textContent), c.el('toast').textContent);
    assert.ok(isOpen(c), '色を選んだらシートは開いたまま(続けて試せる)');
    assert.strictEqual(toneBtn(c, 'red')._attrs['aria-pressed'], 'true');
    assert.strictEqual(toneBtn(c, 'blue')._attrs['aria-pressed'], 'false');
    assert.strictEqual(c.el('skinNowName').textContent, 'ネオンアーケード／レッド');
    await tapEl(toneBtn(c, 'blue')); // 標準色に戻す → 色の印だけ消える
    assert.strictEqual(skinAttr(c), 'arcade');
    assert.strictEqual(toneAttr(c), null);
    // もどる → ジャンル一覧。1種類だけのジャンルは、押すとそのまま変わってシートが閉じる
    await tapEl(c.el('skinSheetBack'));
    assert.strictEqual(sheetBtns(c).length, c.run('SKINS.length'));
    await tapEl(genreBtn(c, 'chalk'));
    assert.strictEqual(skinAttr(c), 'chalk');
    assert.strictEqual(toneAttr(c), null);
    assert.ok(!isOpen(c), '1種類のジャンルを選んだらシートが閉じる');
    // 「いつもの」の標準色に戻すと、印が全部消える
    await tapEl(c.el('skinOpenBtn'));
    await tapEl(genreBtn(c, 'classic'));
    await tapEl(toneBtn(c, 'blue'));
    assert.strictEqual(skinAttr(c), 'classic');
    assert.strictEqual(toneAttr(c), 'blue');
    await tapEl(toneBtn(c, 'orange'));
    assert.strictEqual(skinAttr(c), null);
    assert.strictEqual(toneAttr(c), null);
    assert.strictEqual(c.store.get('skin_v1'), 'classic');
    assert.strictEqual(fontLinks(c).filter((h) => /DotGothic16/.test(h)).length, 1, '同じフォントを二度読み込んだ');
    // 背景(シートの外)を押すと閉じる
    await Promise.all((c.el('skinSheetBg')._listeners.click || []).map((f) => f({ target: { id: 'skinSheetBg' } })));
    assert.ok(!isOpen(c), '背景を押しても閉じない');
    await flush(30);
    assert.strictEqual(c.calls.length, 0, '着せ替えで通信が発生した: ' + c.calls.map((x) => x.action).join(','));
  });

  await test('着せ替え: グラフ用の色変換は いつもの色で以前と同じ値になる', async () => {
    const c = await boot({ userId: TESTER });
    assert.strictEqual(c.run("colorWithAlpha('#ff7a1a', .15)"), 'rgba(255,122,26,0.15)');
    assert.strictEqual(c.run("skinColor('--accent', '#ff7a1a')"), '#ff7a1a', '色を読めない環境で いつもの色にならない');
  });

  await test('着せ替え: 一覧・許可リスト・見た目の定義(CSS)・見本がそろい、全種類で文字と背景の読みやすさ(コントラスト比4.5以上)を満たす', async () => {
    const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
    const c = await boot({ userId: TESTER });
    const skins = JSON.parse(JSON.stringify(c.run('SKINS')));
    const toneIds = JSON.parse(JSON.stringify(c.run('SKIN_TONE_IDS')));
    assert.deepStrictEqual(skins.map((x) => x.id), Object.keys(toneIds), '一覧(SKINS)と許可リストの順番・中身がずれている');
    skins.forEach((sk) => {
      assert.deepStrictEqual(sk.tones.map((t) => t.id), toneIds[sk.id], sk.id + ' の色違いの一覧がずれている');
      assert.ok(sk.prev.parts.length >= 3, sk.id + ' の見本が空');
      sk.tones.forEach((t) => assert.strictEqual(t.sw.length, 3, sk.id + '/' + t.id + ' の見本の色が3つでない'));
    });
    // CSSの切り出し(ブロックの先頭〜次の「改行+2スペース+}」)
    const blockAt = (head) => { const from = html.indexOf(head); if (from < 0) return null; return html.slice(from + head.length, html.indexOf('\n  }', from)); };
    const varsOf = (body) => { const o = {}; (body.match(/--[a-z0-9-]+:[^;]+;/g) || []).forEach((d) => { const i = d.indexOf(':'); o[d.slice(0, i)] = d.slice(i + 1, -1).trim(); }); return o; };
    const root = varsOf(blockAt(':root{'));
    const mustHave = ['--bg', '--card', '--fg', '--muted', '--accent', '--on-accent', '--spot-bg', '--spot-fg', '--nav-bg', '--toast-bg', '--court-line'];
    const hexToRgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map((x) => x + x).join(''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
    const lum = (rgb) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); };
    const ratio = (a, b) => { const la = lum(hexToRgb(a)), lb = lum(hexToRgb(b)); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
    const PAIRS = [['--fg', '--bg'], ['--fg', '--card'], ['--fg', '--card2'], ['--muted', '--bg'], ['--muted', '--card'], ['--muted', '--card2'],
      ['--accent', '--card'], ['--accent', '--card2'], ['--accent2', '--card'], ['--good', '--card'], ['--bad', '--card'], ['--gold', '--card'],
      ['--tier-green', '--card'], ['--tier-purple', '--card'], ['--on-accent', '--accent'], ['--on-accent-chip', '--accent'],
      ['--spot-fg', '--spot-bg'], ['--nav-fg', '--nav-bg'], ['--nav-active', '--nav-bg'], ['--toast-fg', '--toast-bg']];
    const bad = [];
    skins.forEach((sk) => {
      const famBody = sk.id === 'classic' ? '' : blockAt('html[data-skin="' + sk.id + '"]{');
      assert.ok(famBody !== null, sk.id + ' の見た目の定義がない');
      const fam = varsOf(famBody);
      sk.tones.forEach((t, idx) => {
        let toneVars = {};
        if (idx > 0) {
          const tb = blockAt('html[data-skin="' + sk.id + '"][data-tone="' + t.id + '"]{');
          assert.ok(tb !== null, sk.id + '/' + t.id + ' の色違いの定義がない');
          toneVars = varsOf(tb);
        }
        const merged = Object.assign({}, root, fam, toneVars);
        const ver = Object.assign({}, merged);
        // 定義していない変数名を使っていないか(打ち間違いで色が効かなくなるのを防ぐ)
        Object.keys(fam).concat(Object.keys(toneVars)).forEach((v) => assert.ok(Object.prototype.hasOwnProperty.call(root, v), sk.id + '/' + t.id + ' が未定義の変数 ' + v + ' を使っている'));
        if (sk.id !== 'classic') mustHave.forEach((v) => assert.ok(Object.prototype.hasOwnProperty.call(merged, v), sk.id + ' に ' + v + ' がない'));
        const val = (name) => { let v = ver[name]; for (let i = 0; i < 5 && v && v.indexOf('var(') === 0; i++) v = ver[v.slice(4, v.indexOf(')'))]; return v; };
        PAIRS.forEach((p) => {
          const a = val(p[0]), b = val(p[1]);
          const isHex = (x) => typeof x === 'string' && /^#[0-9a-fA-F]{3,6}$/.test(x);
          if (!isHex(a) || !isHex(b)) return; // 半透明などは対象外
          if (sk.id === 'classic' && p[0] === '--on-accent-chip') return; // 「いつもの」は変更前と同じ見た目を保つ約束(前からの白文字)なので対象外
          const r = ratio(a, b);
          if (r < 4.5) bad.push(sk.id + '/' + t.id + ' ' + p[0] + ' ' + a + ' on ' + p[1] + ' ' + b + ' = ' + r.toFixed(2));
        });
      });
    });
    assert.deepStrictEqual(bad, [], '読みにくい組み合わせ:\n     ' + bad.join('\n     '));
  });

  await test('フェス報酬は選択方式: 自動解放せず、選んだ候補だけ解放され残りは次の段階に残る', async () => {
    // fest() は tierReached 2。旧方式で解放済みの round も使えるまま
    const c = await boot({ localStorage: { skin_unlocked_v1: JSON.stringify(['round']) } });
    assert.deepStrictEqual(JSON.parse(c.run('JSON.stringify(unlockedSkinIds())')), ['round'], '旧方式の解放が消えた');
    assert.ok(!c.el('festRewardChoice').classList.contains('hidden'), '選択UIが出ていない');
    const html = c.el('festRewardChoice').innerHTML;
    assert.ok(html.includes('マンガ') && html.includes('ドット') && html.includes('水墨画'), '候補3種が出ていない: ' + html);
    assert.ok(html.includes('あと2つ選べます'), '複数段階の残り数が表示されていない');
    c.run("chooseFestReward('pixel')");
    assert.deepStrictEqual(JSON.parse(c.store.get('skin_unlocked_v1')), ['round', 'pixel'], '選んだ候補が保存されていない');
    const html2 = c.el('festRewardChoice').innerHTML;
    assert.ok(!html2.includes('ドット') && html2.includes('マンガ') && html2.includes('水墨画'), '選択後に候補が更新されていない');
    c.run("chooseFestReward('manga')");
    assert.ok(c.el('festRewardChoice').classList.contains('hidden'), '枠を使い切っても選択UIが残っている');
    c.run("chooseFestReward('sumie')"); // 枠がないので解放されない
    assert.deepStrictEqual(JSON.parse(c.store.get('skin_unlocked_v1')), ['round', 'pixel', 'manga']);
    assert.ok(c.el('festRewardRow').innerHTML.includes('ドット 解放済み'), '解放済みカードが表示されていない');
  });

  await test('2回目以降の起動(控えあり): フェスの段階達成後でも止まらず、報酬の選択も出る', async () => {
    for (const tier of [0, 1, 2, 3]) {
      for (const unlocked of [[], ['pixel'], ['manga', 'pixel', 'sumie']]) {
        const data = initData(); data.fest.tierReached = tier;
        const c = makeClient({ userId: ME, localStorage: { bootCache_v1: JSON.stringify({ user: { userId: ME, displayName: '自分' }, data }), skin_unlocked_v1: JSON.stringify(unlocked) } });
        c.handlers.init = () => { throw { network: true }; }; // 通信できなくても、控えだけで使えること
        const label = tier + '段階・解放' + unlocked.length;
        assert.doesNotThrow(() => loadScript(c, SCRIPT), label + 'で起動が止まった');
        assert.strictEqual(c.ctx.state.spots.length, SPOTS.length);
        assert.strictEqual(!c.el('festRewardChoice').classList.contains('hidden'), tier > unlocked.length, label + 'の選択欄');
        assert.ok(c.el('festRewardRow').innerHTML.includes('1000本'), label + 'の報酬欄が空');
      }
    }
  });

  // ---- 新しい画面の配置(試し中・運営だけ) ----
  const layoutOf = (c) => c.document.documentElement.getAttribute('data-layout');
  const today = (() => { const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); })();
  const chip = (c, id, n) => c.el(id)._children.find((b) => String(b.dataset.n) === String(n));

  await test('新しい配置: 運営以外には出ない(端末に「新しい」が残っていても元に戻る)。入力も今まで通り 5/10 のまま保存できる', async () => {
    const c = await boot({ localStorage: { layout_v1: 'new' } });
    assert.ok(!layoutOf(c), '運営以外に新しい配置が出ている');
    assert.strictEqual(c.store.get('layout_v1'), undefined);
    assert.ok(c.el('layoutCard').classList.contains('hidden'), '運営以外に切り替えカードが出ている');
    assert.ok(!c.el('ymSel').classList.contains('hidden'));
    c.run('openRecord(state.spots[1])');
    assert.strictEqual(c.el('recSave').textContent, '保存する');
    c.reset(); await c.fire('recSave'); await flush(40);
    const sent = c.calls.filter((x) => x.action === 'recordShot');
    assert.strictEqual(sent.length, 1);
    assert.deepStrictEqual([sent[0].body.makes, sent[0].body.attempts], [5, 10]);
  });

  await test('新しい配置: 運営は最初から新しい配置。元に戻すと次の起動でも元のまま', async () => {
    const c = await boot({ userId: TESTER });
    assert.strictEqual(layoutOf(c), 'v2');
    assert.ok(!c.el('layoutCard').classList.contains('hidden'));
    assert.ok(c.el('todayBar') && c.el('ymSel'));
    await c.fire('layoutOldBtn');
    assert.ok(!layoutOf(c));
    const again = await boot({ userId: TESTER, localStorage: Object.fromEntries(c.store) });
    assert.ok(!layoutOf(again), '元の配置を選んだのに戻っている');
  });

  await test('新しい配置: 入った数を押すまで保存されない。押した数がそのまま送られ、きょうの本数にすぐ足される', async () => {
    const c = await boot({ userId: TESTER });
    c.handlers.recordShot = () => { throw { network: true }; };
    assert.strictEqual(c.el('todayText').textContent, 'きょうはまだ0本');
    c.run('openRecord(state.spots[1])'); c.reset();
    await c.fire('recSave'); await flush(20);
    assert.strictEqual(n(c, 'recordShot'), 0, '入った数を選んでいないのに保存された');
    await tapEl(chip(c, 'quickAttempts', 25));
    assert.strictEqual(c.el('makesGrid')._children.length, 26, '0〜25のボタンが並んでいない');
    await tapEl(chip(c, 'makesGrid', 17));
    assert.strictEqual(c.el('recSave').textContent, '17 / 25 を保存');
    await tapEl(chip(c, 'quickAttempts', 10)); // 打った数を減らしたら、選び直しになる(勝手に10/10にしない)
    await c.fire('recSave'); await flush(20);
    assert.strictEqual(n(c, 'recordShot'), 0, '打った数を減らした後、選び直していないのに保存された');
    await tapEl(chip(c, 'makesGrid', 0));
    await c.fire('recSave'); await c.fire('recSave'); await flush(20);
    const sent = c.calls.filter((x) => x.action === 'recordShot');
    assert.deepStrictEqual([sent[0].body.makes, sent[0].body.attempts, sent[0].body.date], [0, 10, today]);
    assert.strictEqual(new Set(sent.map((x) => x.body.clientId)).size, 1, '二度押しで二重に記録された');
    assert.strictEqual(c.el('todayText').textContent, 'きょう 10本（0本成功）');
    assert.strictEqual(c.el('againBtn').textContent, 'トップをもう1回');
  });

  await test('新しい配置: 100本打って71本のような数も数回で入る。入れるまでは保存されない', async () => {
    const c = await boot({ userId: TESTER });
    const key = async (...ks) => { for (const k of ks) await tapEl(c.el('numPad')._children.filter((x) => x.dataset.k === k)[0]); };
    c.run('openRecord(state.spots[1])'); c.reset();
    await tapEl(chip(c, 'quickAttempts', 100));
    assert.ok(c.el('makesGrid').classList.contains('hidden'));
    assert.ok(c.el('recSheet').classList.contains('pad-makes'));
    await c.fire('recSave'); await flush(20);
    assert.strictEqual(n(c, 'recordShot'), 0, '入った数を入れていないのに保存された');
    await key('7', '1');
    assert.strictEqual(c.el('recSave').textContent, '71 / 100 を保存');
    await key('5'); // 715本は打った数より多いので受け付けない
    assert.strictEqual(c.el('recSave').textContent, '71 / 100 を保存');
    await c.fire('recSave'); await flush(20);
    const b = c.calls.filter((x) => x.action === 'recordShot')[0].body;
    assert.deepStrictEqual([b.makes, b.attempts], [71, 100]);
  });

  await test('新しい配置: 「ほかの数」で打った数を好きな数にできる。決定するまでは変わらない', async () => {
    const c = await boot({ userId: TESTER });
    const key = async (...ks) => { for (const k of ks) await tapEl(c.el('numPad')._children.filter((x) => x.dataset.k === k)[0]); };
    c.run('openRecord(state.spots[1])'); c.reset();
    await tapEl(chip(c, 'quickAttempts', 'other'));
    await key('3', '7');
    assert.strictEqual(c.run('rec.attempts'), 10);
    await c.fire('recSave'); await flush(20);
    assert.strictEqual(n(c, 'recordShot'), 0);
    await key('ok');
    assert.strictEqual(c.run('rec.attempts'), 37);
    assert.strictEqual(chip(c, 'quickAttempts', 'other').textContent, 'ほか 37本');
    await key('0'); assert.strictEqual(c.el('recSave').textContent, '0 / 37 を保存');
    await key('all'); assert.strictEqual(c.el('recSave').textContent, '37 / 37 を保存');
    await key('del', 'del'); assert.strictEqual(c.el('recSave').textContent, '入った数を入れてください');
    await key('2', '2');
    // 途中で「ほかの数」を開き直しても、打った数を変えなければ入った数は残る。空のままの決定は受け付けない
    await tapEl(chip(c, 'quickAttempts', 'other')); await key('del', 'del', 'ok');
    assert.ok(c.el('recSheet').classList.contains('pad-attempts'));
    await key('4', '0', 'ok');
    assert.strictEqual(c.el('recSave').textContent, '22 / 40 を保存');
    // 少ない数にしたら(12本)、ボタンの表に戻って選び直し
    await tapEl(chip(c, 'quickAttempts', 'other')); await key('1', '2', 'ok');
    assert.strictEqual(c.el('makesGrid')._children.length, 13);
    assert.strictEqual(c.el('recSave').textContent, '入った数を押してください');
    // 開き直したら入力中の状態は残らない
    await tapEl(chip(c, 'quickAttempts', 'other')); c.run('closeRecord(); openRecord(state.spots[1])');
    assert.ok(!c.el('recSheet').classList.contains('pad-attempts'));
  });

  // ---- サーバーに届いたのに保存できなかった時(Googleの容量がいっぱい等)、記録を失わない ----
  const FULL = 'Service Spreadsheets failed while accessing document';
  await test('容量不足1: サーバーが保存に失敗しても記録は端末に残り、空いたら同じIDで自動で送られる', async () => {
    const c = await boot();
    c.handlers.recordShot = () => { throw { app: FULL }; };
    c.reset(); saveOne(c); await flush(60);
    assert.strictEqual(c.ctx.state.pendingShots.length, 1, '記録が消えた');
    assert.strictEqual(JSON.parse(c.store.get('pendingShots_v1')).length, 1, '端末に保存されていない');
    assert.ok(/スマホに残しました/.test(c.el('toast').textContent), c.el('toast').textContent);
    const id = c.ctx.state.pendingShots[0].clientId, tried = n(c, 'recordShot');
    await c.run('trySyncPending()');
    assert.strictEqual(n(c, 'recordShot'), tried, '断られた直後に送り続けている');
    c.run('state.refusedUntil = Date.now() - 1');
    await c.run('trySyncPending()');
    assert.strictEqual(c.ctx.state.pendingShots.length, 1, '再送でまた断られたら消えた');
    c.handlers.recordShot = (b) => okRecord(b);
    c.run('state.refusedUntil = Date.now() - 1'); c.reset();
    await c.run('trySyncPending()'); await flush(60);
    assert.strictEqual(c.calls.find((x) => x.action === 'recordShot').body.clientId, id);
    assert.strictEqual(c.ctx.state.pendingShots.length, 0);
  });

  await test('容量不足2: 編集・削除も端末に残る。入力や権限の間違いは今まで通り残さない', async () => {
    const c = await boot();
    c.handlers.updateShot = () => { throw { app: FULL }; };
    c.run("openEditShot(state.historyItems[0]); rec = {makes: 9, attempts: 10}");
    await c.fire('recSave'); await flush(60);
    assert.strictEqual(c.ctx.state.pendingOps.length, 1, '編集が消えた');
    const d = await boot();
    d.handlers.recordShot = () => { throw { app: 'メイク数が試投数を超えています' }; };
    saveOne(d); await flush(100);
    assert.strictEqual(d.ctx.state.pendingShots.length, 0, '直らない記録を送り続ける');
    assert.ok(/保存できませんでした/.test(d.el('toast').textContent), d.el('toast').textContent);
  });

  await test('容量不足3: 1件だけ通らない記録があっても、後ろの記録は送られる', async () => {
    const c = await boot();
    c.handlers.recordShot = (b) => { if (b.clientId === 'bad') throw { app: FULL }; return okRecord(b); };
    c.run("['bad','good'].forEach(function(id){ state.pendingShots.push({clientId:id, actingUserId:'Uself', userId:'Uself', displayName:'自分', spotId:'s1', spotName:'左コーナー', makes:2, attempts:5, date:'2026-09-25', ym:'2026-09', situation:''}); })");
    await c.run('trySyncPending()'); await flush(60);
    assert.deepStrictEqual(Array.from(c.ctx.state.pendingShots, (p) => p.clientId), ['bad']);
  });

  // GASのエラー文言が変わった時に気づくための照合(記録・編集・削除で出る「直らない間違い」が全部見分けられるか)
  await test('保存できない理由の見分け: 入力・権限の間違いだけが「送り直さない」扱い', async () => {
    const c = await boot();
    const perm = (m) => c.run('isPermanentRefusal({message:' + JSON.stringify(m) + '})');
    ['userId が空です', '他の人の記録を追加する権限がありません', 'スポット未選択です', '試投数は1以上にしてください', 'メイク数が試投数を超えています',
      'スポットが見つかりません(削除された可能性があります)。アプリを開き直してください', '記録が見つかりません', 'この記録を編集する権限がありません', 'この記録を削除する権限がありません']
      .forEach((m) => assert.strictEqual(perm(m), true, m));
    [FULL, 'サーバーが混み合っています。少し待ってからもう一度お試しください', 'You do not have enough storage', ''].forEach((m) => assert.strictEqual(perm(m), false, m));
  });

  // ---- 保存した瞬間の演出(新しい配置だけ) ----
  const lvInit = (d) => { d.myLevel = { num: 14, tier: 'blue', prev: 650, next: 700, total: 660 }; return d; };
  const fxOf = (c) => c.el('courtWrap')._children.filter((x) => /shot-fx/.test(x.className));
  const saveV2 = async (c, makes, att) => { c.run('openRecord(state.spots[1]); rec={makes:' + makes + ',attempts:' + att + '}; makesPicked=true;'); await c.fire('recSave'); };

  await test('保存の演出: 運営は、返事を待たずに入った数が出てレベルの本数が進む。ほかの人には出ない', async () => {
    const c = await boot({ userId: TESTER, patchInit: lvInit });
    c.handlers.recordShot = () => { throw { network: true }; };
    await saveV2(c, 7, 10);
    assert.strictEqual(fxOf(c).length, 1, '演出が出ていない');
    assert.ok(/7本 入った/.test(fxOf(c)[0].innerHTML) && /fx-ball/.test(fxOf(c)[0].innerHTML));
    assert.strictEqual(c.ctx.state.myLevel.total, 670);
    await saveV2(c, 0, 10);
    assert.strictEqual(fxOf(c).length, 1, '続けて保存すると演出が重なる');
    assert.ok(/10本 打った/.test(fxOf(c)[0].innerHTML) && !/fx-ball/.test(fxOf(c)[0].innerHTML), '1本も入っていないのにボールが入る');
    const o = await boot({ patchInit: lvInit });
    o.handlers.recordShot = () => { throw { network: true }; };
    saveOne(o); await flush(30);
    assert.strictEqual(fxOf(o).length, 0, '運営以外に演出が出ている');
    assert.strictEqual(o.ctx.state.myLevel.total, 660);
  });

  await test('保存の演出: 続けて2回記録し、1回目の返事が先に来ても、レベルの本数が戻らない', async () => {
    const c = await boot({ userId: TESTER, patchInit: lvInit });
    let k = 0;
    c.handlers.recordShot = (b) => { k++; if (k > 1) throw { network: true }; const r = okRecord(b); r.myLevel = { num: 14, tier: 'blue', prev: 650, next: 700, total: 670 }; return r; };
    c.delays.push(40);
    await saveV2(c, 7, 10); await saveV2(c, 5, 10);
    assert.strictEqual(c.ctx.state.myLevel.total, 680);
    await flush(150);
    assert.strictEqual(c.ctx.state.myLevel.total, 680, '先の返事で本数が戻った');
  });

  // ---- タブ整理(新しい配置だけ): じぶん→成績、トロフィー+設定→マイページ ----
  const openTab = (c, t) => c.run("document.documentElement.setAttribute('data-tab','" + t + "'); syncTabView(); if(isLayoutV2() && '" + t + "'==='settings') renderMypage();");
  const shown = (c) => ['tab-record', 'tab-my', 'tab-team', 'mypageHead', 'tab-trophy', 'tab-settings'].filter((id) => !c.el(id).classList.contains('hidden'));
  const withTrophies = (d) => { d.myLevel = { num: 14, tier: 'blue', prev: 650, next: 700, total: 662 }; d.myTrophies = [{ id: 'streak_3', name: '3日連続', tier: 'bronze', earnedAt: '2026-09-01' }];
    d.trophyFamilies = [{ key: 'streak', name: '連続記録', earned: 1, total: 5, remain: 4, unit: '日' }, { key: 'zz', name: 'ひみつの系列', hidden: true, earned: 0, total: 3 }, { key: 'yy', name: 'まだの系列', earned: 0, total: 3, remain: 1, unit: '本' }]; return d; };

  await test('タブ整理: 運営のマイページは まとめ+トロフィー+設定。1個も取っていない間はトロフィーの存在を見せない', async () => {
    const c = await boot({ userId: TESTER, patchInit: withTrophies });
    openTab(c, 'settings');
    assert.deepStrictEqual(shown(c), ['mypageHead', 'tab-trophy', 'tab-settings']);
    assert.ok(/Lv\.14/.test(c.el('mypageCard').innerHTML) && /あと38本/.test(c.el('mypageCard').innerHTML) && /662/.test(c.el('mypageCard').innerHTML));
    assert.strictEqual(c.el('trophyNext').textContent, '「連続記録」の次の段階まで あと4日');
    openTab(c, 'my'); assert.deepStrictEqual(shown(c), ['tab-my']);
    openTab(c, 'trophy'); assert.deepStrictEqual(shown(c), ['mypageHead', 'tab-trophy', 'tab-settings'], '無くなったタブに取り残される');
    const none = await boot({ userId: TESTER });
    openTab(none, 'settings');
    assert.deepStrictEqual(shown(none), ['mypageHead', 'tab-settings']);
  });

  await test('タブ整理: 運営以外は今まで通り(設定は設定だけ、トロフィーは別のタブ)', async () => {
    const c = await boot({ patchInit: withTrophies });
    for (const [t, want] of [['settings', ['tab-settings']], ['trophy', ['tab-trophy']], ['my', ['tab-my']], ['record', ['tab-record']]]) { openTab(c, t); assert.deepStrictEqual(shown(c), want); }
    assert.strictEqual(c.el('monthSummary').innerHTML, '');
    assert.ok(!c.el('navTrophyBtn').classList.contains('hidden'));
  });

  await test('成績のまとめ: 自分の月の数字が出て、記録するとすぐ増える。20本未満の場所は「いちばん入る」に選ばない', async () => {
    const c = await boot({ userId: TESTER, patchInit: (d) => { d.myStats = stats(YM, { s1: [2, 2], s2: [12, 24] }); return d; } });
    const h = () => c.el('monthSummary').innerHTML;
    assert.ok(/あなたの9月/.test(h()) && />26</.test(h()) && />14</.test(h()), h());
    assert.ok(/いちばん入る場所<\/span><b>トップ 50%/.test(h()), h());
    c.handlers.recordShot = () => { throw { network: true }; };
    c.run("openRecord(state.spots[1]); rec={makes:3,attempts:10}; makesPicked=true; document.getElementById('recDate').value='2026-09-22'");
    await c.fire('recSave'); await flush(20);
    assert.ok(/>36</.test(h()), '記録してもまとめが増えない: ' + h());
    c.run("state.ym='2026-08'; renderMonthSummary()");
    assert.ok(/あなたの8月/.test(h()) && /読み込み中/.test(h()), '別の月の数字が残っている');
  });

  // ----- 1年のふりかえり -----
  const hiddenRecap = (c) => { c.run('syncRecapCard()'); return c.el('recapBtn').classList.contains('hidden'); };
  await test('1年のふりかえり: 入口は年末年始だけ、全員に出る。1月は前の年、それ以外の時期は出ない', async () => {
    const c = await boot({ userId: TESTER });
    assert.deepStrictEqual(['2026-12-19', '2026-12-20', '2026-12-31', '2027-01-01', '2027-01-31', '2027-02-01'].map((d) => c.run('recapYear("' + d + '")')), [null, 2026, 2026, 2026, 2026, null]);
    c.run('todayStr = function(){ return "2027-01-03"; }'); assert.ok(!hiddenRecap(c)); assert.strictEqual(c.el('recapTitle').textContent, '2026年のふりかえり');
    c.run('todayStr = function(){ return "2026-11-03"; }'); assert.ok(hiddenRecap(c));
    const other = await boot({}); other.run('todayStr = function(){ return "2026-12-31"; }'); assert.ok(!hiddenRecap(other), '運営以外に出ていない');
  });
  await test('1年のふりかえり: 押すと自分の分だけを1回取りに行って再生する。記録なし・通信失敗では再生せず、また押せる', async () => {
    const c = await boot({ userId: TESTER }); c.run('todayStr = function(){ return "2026-12-31"; }');
    const played = [], which = []; const P = (k) => ({ play: (d, o) => { which.push(k); played.push([d.total, o.name]); if (k === 'film') shareTo = o.onShare; } }); let shareTo;
    c.ctx.ShotRecap = P('old'); c.ctx.ShotFilm = P('film'); c.ctx.makeShotFilm = () => {};
    c.handlers.getYearRecap = () => ({ total: 120 });
    c.reset(); await Promise.all([c.fire('recapBtn'), c.fire('recapBtn')]);
    const sent = c.calls.filter((x) => x.action === 'getYearRecap');
    assert.strictEqual(sent.length, 1, '連打で2回取りに行った'); assert.deepStrictEqual([sent[0].body.userId, sent[0].body.year], [TESTER, 2026]);
    assert.strictEqual(played.length, 1); assert.strictEqual(played[0][0], 120);
    c.handlers.getYearRecap = () => ({ total: 0 }); await c.fire('recapBtn'); assert.strictEqual(played.length, 1);
    c.handlers.getYearRecap = () => ({ total: 0, team: { total: 500, people: 3 } }); await c.fire('recapBtn'); assert.strictEqual(played.length, 2, '記録0本の人にもチーム版を見せる');
    assert.deepStrictEqual(which, ['film', 'old'], '記録がある人は新しい動画、ない人はチームの動画');
    const opened = []; c.ctx.URL = URL; c.ctx.liff.openWindow = (x) => opened.push(x); shareTo({ year: 2026, total: 120 });
    assert.ok(opened[0].external && opened[0].url.endsWith('share.html#y=2026&t=120'), '共有ページには年と本数だけを渡す');
    c.handlers.getYearRecap = () => { throw { app: 'x' }; }; await c.fire('recapBtn');
    assert.strictEqual(played.length, 2); assert.strictEqual(c.el('recapBtn').disabled, false); assert.ok(c.el('toast').textContent.includes('開けません'));
  });

  await test('1年のふりかえり: 新しい動画を準備できない時と、動きを減らす設定の人は、前の動画になる。共有ボタンは今は運営だけ', async () => {
    const c = await boot({ userId: TESTER }); c.run('todayStr = function(){ return "2026-12-31"; }'); const got = [];
    c.ctx.ShotRecap = { play: () => got.push('old') }; c.ctx.makeShotFilm = () => {}; c.ctx.ShotFilm = { play: async () => { throw new Error('だめ'); } };
    c.handlers.getYearRecap = () => ({ total: 120 }); await c.fire('recapBtn'); assert.deepStrictEqual(got, ['old']); assert.strictEqual(c.el('recapBtn').disabled, false);
    c.ctx.ShotFilm = { play: async (d, o) => { got.push(o.onShare ? '共有あり' : '共有なし'); } }; await c.fire('recapBtn');
    const mm = c.ctx.matchMedia; c.ctx.matchMedia = () => ({ matches: true }); await c.fire('recapBtn'); c.ctx.matchMedia = mm;
    const u = await boot({}); u.run('todayStr = function(){ return "2026-12-31"; }'); u.ctx.makeShotFilm = () => {}; u.ctx.ShotFilm = c.ctx.ShotFilm; u.handlers.getYearRecap = () => ({ total: 5 }); await u.fire('recapBtn');
    assert.deepStrictEqual(got, ['old', '共有あり', 'old', '共有なし']);
  });

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
