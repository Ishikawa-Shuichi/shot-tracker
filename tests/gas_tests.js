// 使い方: node gas_tests.js <Code.gsのパス>
const { makeEnv } = require('./gas_harness.js');
const assert = require('assert');
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('PASS ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
const A = 'Uaaaa', B = 'Ubbbb', HOST = 'Ub47dc7fc4f136b8bd1551dbb2df86d68';

function setup(opts) {
  const env = makeEnv(opts);
  const { ctx } = env;
  const spots = ctx.getSheet_(ctx.SHEET_SPOTS); // ヘッダ+既定スポットが自動で入る
  // 既定スポットは消して、テスト用を入れ直す
  spots._data.splice(1);
  spots.appendRow(['s-lc', '左コーナー', 10, 18, 0, true, '2026-08-01T00:00:00Z', 'shared', '', '']);
  spots.appendRow(['s-top', 'トップ', 50, 68, 1, true, '2026-08-01T00:00:00Z', 'shared', '', '']);
  spots.appendRow(['s-ft', 'フリースロー', 50, 40, 2, true, '2026-08-01T00:00:00Z', 'shared', '', '']);
  spots.appendRow(['s-myA', 'Aの練習', 30, 30, 3, true, '2026-08-01T00:00:00Z', 'personal', A, 'HO,チェック']);
  const range = ctx.festDateRange_();
  const shots = ctx.getSheet_(ctx.SHEET_SHOTS);
  const rows = [
    ['r1', '2026-09-01T10:00:00.000Z', '2026-09', '2026-09-01', A, 'Aさん', 's-lc', 5, 10, ''],
    ['r2', '2026-09-02T10:00:00.000Z', '2026-09', '2026-09-02', A, 'Aさん', 's-top', 7, 10, ''],
    ['r3', '2026-09-03T10:00:00.000Z', '2026-09', '2026-09-03', B, 'Bさん', 's-lc', 3, 10, ''],
    ['r4', '2026-09-04T10:00:00.000Z', '2026-09', '2026-09-04', A, 'Aさん', 's-lc', 2, 5, 'HO'],
    ['r5', '2026-09-05T10:00:00.000Z', '2026-09', '2026-09-05', A, 'Aさん', 's-myA', 4, 8, 'チェック'],
    ['r6', '2026-08-20T10:00:00.000Z', '2026-08', '2026-08-20', B, 'Bさん', 's-top', 6, 10, ''],
    ['r7', range.monday + 'T01:00:00.000Z', range.monday.slice(0, 7), range.monday, B, 'Bさん', 's-ft', 9, 10, ''],
  ];
  rows.forEach((r) => shots.appendRow(r));
  return { env, ctx, spots, shots, range };
}
function counts(env) { return Object.assign({}, env.counters); }
function diff(a, b) { const o = {}; Object.keys(b).forEach((k) => { o[k] = b[k] - a[k]; }); return o; }
function freshReadShots(ctx) { // 旧方式と同じ「シートを読み直した結果」
  return ctx.shotsFromRows_(ctx.normalizeShotRows_(ctx.getSheet_(ctx.SHEET_SHOTS).getDataRange().getValues()));
}

test('自動変換の再現: ym/date列は日付型で保存される(本番と同じ条件で検証するため)', () => {
  const { shots } = setup();
  assert.ok(shots._data[1][2] instanceof Date && shots._data[1][3] instanceof Date);
});

test('updateShot: 対象の行だけが変わり、他人の行は変わらない', () => {
  const { ctx, shots } = setup();
  const before = shots._data.map((r) => r.slice());
  ctx.actionUpdateShot_({ shotId: 'r2', actingUserId: A, makes: 9, attempts: 12, viewYm: '2026-09' });
  const s = freshReadShots(ctx);
  const r2 = s.find((x) => x.id === 'r2');
  assert.strictEqual(r2.makes, 9); assert.strictEqual(r2.attempts, 12);
  assert.strictEqual(r2.date, '2026-09-02'); assert.strictEqual(r2.ym, '2026-09'); assert.strictEqual(r2.situation, '');
  [1, 3, 4, 5, 6, 7].forEach((idx) => assert.deepStrictEqual(shots._data[idx].map(String), before[idx].map(String), '行' + idx + 'が変わった'));
});

test('updateShot: 書き込みは1回・シートの全行読み込みも1回だけ(以前は書き込み最大6回・読み込み2回)', () => {
  const { env, ctx } = setup();
  ctx.getShots_(); // キャッシュを温める(本番の通常状態)
  const c0 = counts(env);
  ctx.actionUpdateShot_({ shotId: 'r2', actingUserId: A, makes: 9, attempts: 12, date: '2026-09-06', situation: 'HO', viewYm: '2026-09' });
  const d = diff(c0, counts(env));
  assert.strictEqual(d.setValues + d.setValue, 1, '書き込み回数=' + (d.setValues + d.setValue));
  const shotReads = d.getValues; // Spotsはキャッシュ済みなので、ここに数えられるのはShotsの読み込み(+FestParticipants)
  assert.ok(shotReads <= 2, 'getValues回数=' + shotReads + '(Shots1回+FestParticipants最大1回の想定)');
});

test('updateShot: 返り値は「書いた後にシートを読み直して計算した値」と完全に一致する', () => {
  const { ctx } = setup();
  const res = ctx.actionUpdateShot_({ shotId: 'r1', actingUserId: A, makes: 1, attempts: 10, date: '2026-09-10', viewYm: '2026-09' });
  const fresh = freshReadShots(ctx);
  const spots = ctx.getSpots_(A);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(res.myStats)), JSON.parse(JSON.stringify(ctx.computeMyStats_(spots, fresh, A, 'month', '2026-09'))));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(res.history)), JSON.parse(JSON.stringify(ctx.computeHistory_(spots, fresh, A, 20))));
  assert.strictEqual(res.streak, ctx.computeStreak_(fresh, A));
});

test('updateShot: キャッシュには書いた後のデータが入り、次の読み込みはシートを読まない', () => {
  const { env, ctx } = setup();
  ctx.actionUpdateShot_({ shotId: 'r3', actingUserId: B, makes: 8, attempts: 10, viewYm: '2026-09' });
  const c0 = counts(env);
  const s = ctx.getShots_();
  assert.strictEqual(diff(c0, counts(env)).getValues, 0, 'シートを読み直した');
  assert.strictEqual(s.find((x) => x.id === 'r3').makes, 8);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(s)), JSON.parse(JSON.stringify(freshReadShots(ctx))));
});

test('updateShot: 他人の記録は編集できず、何も書かれず、ロックは解放される', () => {
  const { env, ctx } = setup();
  const c0 = counts(env);
  assert.throws(() => ctx.actionUpdateShot_({ shotId: 'r3', actingUserId: A, makes: 1, attempts: 10 }), /権限/);
  const d = diff(c0, counts(env));
  assert.strictEqual(d.setValue + d.setValues, 0);
  assert.strictEqual(env.lockState.held, false, 'ロックが解放されていない');
});

test('updateShot: ホストは他人の記録を編集できる(代理記録の修正)', () => {
  const { ctx } = setup();
  ctx.actionUpdateShot_({ shotId: 'r3', actingUserId: HOST, makes: 4, attempts: 10 });
  assert.strictEqual(freshReadShots(ctx).find((x) => x.id === 'r3').makes, 4);
});

test('updateShot: 存在しないIDはエラーでロックは解放される', () => {
  const { env, ctx } = setup();
  assert.throws(() => ctx.actionUpdateShot_({ shotId: 'nope', actingUserId: A, makes: 1, attempts: 2 }), /見つかりません/);
  assert.strictEqual(env.lockState.held, false);
});

test('updateShot: 入力エラー(メイク>試投)は何も書かない', () => {
  const { env, ctx } = setup();
  const c0 = counts(env);
  assert.throws(() => ctx.actionUpdateShot_({ shotId: 'r1', actingUserId: A, makes: 11, attempts: 10 }), /超えています/);
  assert.strictEqual(diff(c0, counts(env)).setValues, 0);
});

test('updateShot: date/situation未指定なら元の値を保つ', () => {
  const { ctx } = setup();
  ctx.actionUpdateShot_({ shotId: 'r4', actingUserId: A, makes: 3, attempts: 5 });
  const r4 = freshReadShots(ctx).find((x) => x.id === 'r4');
  assert.strictEqual(r4.situation, 'HO'); assert.strictEqual(r4.date, '2026-09-04');
});

test('deleteShot: 対象の行だけが消え、キャッシュも消えた状態になる', () => {
  const { env, ctx } = setup();
  ctx.getShots_();
  const res = ctx.actionDeleteShot_({ shotId: 'r2', actingUserId: A, viewYm: '2026-09' });
  const c0 = counts(env);
  const s = ctx.getShots_();
  assert.strictEqual(diff(c0, counts(env)).getValues, 0, 'シートを読み直した');
  assert.ok(!s.some((x) => x.id === 'r2'));
  assert.strictEqual(s.length, 6);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(s)), JSON.parse(JSON.stringify(freshReadShots(ctx))));
  assert.ok(!res.alreadyDeleted);
});

test('deleteShot: 既に消えている記録は成功扱い(再送で二重に消さない)', () => {
  const { env, ctx } = setup();
  const c0 = counts(env);
  const res = ctx.actionDeleteShot_({ shotId: 'gone', actingUserId: A });
  assert.strictEqual(res.alreadyDeleted, true);
  assert.strictEqual(diff(c0, counts(env)).deleteRow, 0);
  assert.strictEqual(env.lockState.held, false);
});

test('deleteShot: 他人の記録は消せず、ロックは解放される', () => {
  const { env, ctx } = setup();
  assert.throws(() => ctx.actionDeleteShot_({ shotId: 'r3', actingUserId: A }), /権限/);
  assert.strictEqual(freshReadShots(ctx).length, 7);
  assert.strictEqual(env.lockState.held, false);
});

test('renameUser: その人の表示名だけが全部変わり、書き込みは1回だけ', () => {
  const { env, ctx } = setup();
  const c0 = counts(env);
  const res = ctx.actionRenameUser_({ userId: A, displayName: '新しいA' });
  const d = diff(c0, counts(env));
  assert.strictEqual(res.updated, 4);
  assert.strictEqual(d.setValue + d.setValues, 1, '書き込み回数=' + (d.setValue + d.setValues));
  const s = freshReadShots(ctx);
  s.filter((x) => x.userId === A).forEach((x) => assert.strictEqual(x.displayName, '新しいA'));
  s.filter((x) => x.userId === B).forEach((x) => assert.strictEqual(x.displayName, 'Bさん'));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.getShots_())), JSON.parse(JSON.stringify(s)));
});

test('renameUser: 日付列の値を壊さない(表示名の列だけ書く)', () => {
  const { ctx, shots } = setup();
  const before = shots._data.map((r) => [r[2], r[3]].map((v) => (v instanceof Date ? v.getTime() : v)));
  ctx.actionRenameUser_({ userId: B, displayName: 'B2' });
  shots._data.forEach((r, i) => assert.deepStrictEqual([r[2], r[3]].map((v) => (v instanceof Date ? v.getTime() : v)), before[i]));
});

test('エクストラ参加者: 週キーが日付型に自動変換されていても数えられる(8月の不具合の修正)', () => {
  const { ctx, range } = setup();
  const fp = ctx.getSheet_(ctx.SHEET_FEST_PARTICIPANTS);
  fp.appendRow([range.monday, A, 'Aさん', new Date().toISOString()]);
  fp.appendRow(['2026-01-05', B, 'Bさん', new Date().toISOString()]); // 別の週は数えない
  assert.ok(fp._data[1][0] instanceof Date, '前提: 週キーが日付型になっている');
  assert.notStrictEqual(String(fp._data[1][0]), range.monday, '前提: 修正前の比較(String)では一致しない');
  const ps = ctx.festExtraParticipants_();
  assert.strictEqual(ps.length, 1); assert.strictEqual(ps[0].userId, A);
});

test('エクストラ参加者: 週キーが文字列のまま保存されている場合も数えられる', () => {
  const { ctx, range } = setup();
  const fp = ctx.getSheet_(ctx.SHEET_FEST_PARTICIPANTS);
  fp._data.push([range.monday, B, 'Bさん', 'x']); // 自動変換されなかったケース
  assert.strictEqual(ctx.festExtraParticipants_().length, 1);
});

test('キャッシュに入らない大きさなら古いキャッシュを必ず消す', () => {
  const { env, ctx } = setup();
  ctx.getShots_();
  assert.ok(env.cacheStore.size > 0);
  const huge = [['h']];
  for (let i = 0; i < 30000; i++) huge.push(['x' + i, 't', '2026-09', '2026-09-01', A, 'あいうえおかきくけこ', 's-lc', 1, 1, '']);
  const ok = ctx.putShotsCache_(huge);
  assert.strictEqual(ok, false);
  assert.strictEqual(env.cacheStore.get(ctx.SHOTS_CACHE_KEY) || null, null, 'メタキーが残っている');
});

test('recordShot(既存・未変更)が新しいロック関数と衝突しない', () => {
  const { ctx } = setup();
  const res = ctx.actionRecordShot_({ actingUserId: A, userId: A, displayName: 'Aさん', spotId: 's-lc', makes: 3, attempts: 4, date: '2026-09-07', clientId: 'c-new', viewYm: '2026-09' });
  assert.ok(res.id === 'c-new');
  ctx.actionUpdateShot_({ shotId: 'c-new', actingUserId: A, makes: 4, attempts: 4 });
  assert.strictEqual(freshReadShots(ctx).find((x) => x.id === 'c-new').makes, 4);
});

// ---- フェスのカウントダウン・前日告知(「今日」を固定して検証) ----
function setupAt(now) { return setup({ now }); }

test('フェス開催前: getFestStatus_ は enabled:false と next(今月のフェス週・あと何日)を返す。initは版番号を返す', () => {
  const { ctx } = setupAt('2026-10-02T10:00:00+09:00');
  const s = ctx.getFestStatus_(A, ctx.getShots_());
  assert.strictEqual(s.enabled, false);
  assert.deepStrictEqual([s.next.monday, s.next.sunday, s.next.daysUntil], ['2026-10-19', '2026-10-25', 17]);
  assert.strictEqual(ctx.actionInit_({ userId: A }).codeVersion, ctx.CODE_VERSION);
  assert.ok(/^\d{4}-\d{2}-\d{2}[a-z]$/.test(ctx.CODE_VERSION), 'CODE_VERSIONは YYYY-MM-DD+英字 の形');
});

test('フェス終了後: 結果(enabled:true, isOver)と一緒に来月のnextを返す。12月→1月の年またぎも正しい', () => {
  const { ctx } = setupAt('2026-09-28T10:00:00+09:00');
  const s = ctx.getFestStatus_(A, ctx.getShots_());
  assert.strictEqual(s.enabled, true); assert.strictEqual(s.isOver, true);
  assert.deepStrictEqual([s.next.monday, s.next.daysUntil], ['2026-10-19', 21]);
  const { ctx: c2 } = setupAt('2026-12-30T10:00:00+09:00');
  // 模擬GAS(vm)側の配列と比較するのでJSON化して中身だけ比べる
  assert.deepStrictEqual(JSON.parse(JSON.stringify(c2.nextFestInfo_('2026-12-30'))), { name: 'シュートフェス', monday: '2027-01-25', sunday: '2027-01-31', daysUntil: 26, tiers: [1000, 2000, 3000] });
});


// ---- 日曜の倍率(2026-11-29 ユーザー提案「1200本未満だったら3倍にしない？」) ----
test('日曜の倍率: 土曜までの合計が 1200本未満→3倍 / 2200本未満→2倍 / それ以上→倍なし。境目の1本で切り替わる', () => {
  const { ctx } = setupAt('2026-09-27T10:00:00+09:00');
  [[0, 3], [1199, 3], [1200, 2], [2199, 2], [2200, 1], [2999, 1], [3000, 1], [5000, 1]].forEach(([v, m]) => assert.strictEqual(ctx.festSundayMultiplierFor_(v), m, v + '本のとき'));
});
test('日曜の倍率: 表示本数・モード・倍率が、土曜までの合計(1199/1200/2199/2200/3000)どおりになる(3000本以上はエクストラで倍なし)', () => {
  // 月曜の既存の記録(10本)に、水曜の記録を足して「土曜までの合計」を作る。日曜は100本
  [[1189, 1199, 3, 'double'], [1190, 1200, 2, 'double'], [2189, 2199, 2, 'double'], [2190, 2200, 1, 'normal'], [2990, 3000, 1, 'extra']].forEach(([wed, monToSat, mult, mode]) => {
    const { ctx, shots } = setupAt('2026-09-27T10:00:00+09:00');
    shots.appendRow(['t-wed', '2026-09-23T10:00:00.000Z', '2026-09', '2026-09-23', A, 'Aさん', 's-lc', 5, wed, '']);
    shots.appendRow(['t-sun', '2026-09-27T01:00:00.000Z', '2026-09', '2026-09-27', B, 'Bさん', 's-lc', 5, 100, '']);
    ctx.invalidateShotsCache_();
    const t = ctx.festTotals_(ctx.getShots_());
    const label = '土曜までに' + monToSat + '本';
    assert.strictEqual(t.monToSat, monToSat, label + ': 合計');
    assert.strictEqual(t.multiplier, mult, label + ': 倍率');
    assert.strictEqual(t.displayTotal, monToSat + 100 * mult, label + ': 表示本数(日曜の100本に倍率が掛かる)');
    assert.strictEqual(t.rawTotal, monToSat + 100, label + ': 実際の本数は倍にしない');
    const s = ctx.getFestStatus_(A, ctx.getShots_());
    assert.strictEqual(s.mode, mode, label + ': モード'); assert.strictEqual(s.multiplier, mult, label + ': 画面に返す倍率');
    assert.strictEqual(t.multiplierApplied, mult > 1, label + ': 倍を掛けたか');
  });
});
test('日曜の倍率: 日曜に記録が0本でも、倍の日なら「何倍か」が分かる(3倍の日は3倍と返す)。土曜までは、倍をかけない', () => {
  const { ctx, shots } = setupAt('2026-09-27T10:00:00+09:00');
  const s = ctx.getFestStatus_(A, ctx.getShots_());   // 土曜までの合計は10本(月曜の記録だけ)
  assert.strictEqual(s.mode, 'double'); assert.strictEqual(s.multiplier, 3);
  const { ctx: c2 } = setupAt('2026-09-25T10:00:00+09:00');   // 金曜
  const f = c2.getFestStatus_(A, c2.getShots_());
  assert.strictEqual(f.mode, 'normal', '日曜より前は、倍の日ではない'); assert.strictEqual(f.displayTotal, f.rawTotal, '日曜より前は、倍をかけない');
});

// LINE送信を捕まえる(トークンあり・HTTP 200の体で、送った本文を集める)
function capturePushes(ctx) {
  const pushes = [];
  const ok = () => ({ getResponseCode: () => 200, getContentText: () => '' });
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k === 'LINE_TOKEN' ? 'test-token' : null), setProperty() {} }) };
  ctx.UrlFetchApp = {
    fetch: (url, o) => { pushes.push(JSON.parse(o.payload)); return ok(); },
    fetchAll: (reqs) => reqs.map((r) => { pushes.push(JSON.parse(r.payload)); return ok(); }),
  };
  return pushes;
}
test('週次投稿: フェス前日の日曜はランキングとは別に「明日からシュートフェス」を1通送る(1行目=トーク一覧のプレビューに出る)', () => {
  const { ctx } = setupAt('2026-10-18T21:45:00+09:00');
  const pushes = capturePushes(ctx);
  ctx.weeklyMvpPost();
  const texts = pushes.map((p) => p.messages[0].text);
  const kick = texts.filter((t) => /明日からシュートフェス/.test(t));
  const rank = texts.filter((t) => /今週のシュート本数ランキング/.test(t));
  assert.strictEqual(rank.length, 2, 'ランキングは記録のある2人(A,B)に届く(ホストは配信除外)');
  assert.strictEqual(kick.length, 2, '告知が2人に届いていない: ' + texts.join(' | '));
  assert.ok(kick[0].startsWith('【シュートログ】🎉 明日からシュートフェス！(10/19(月)〜10/25(日))'), kick[0]);
  assert.ok(rank.every((t) => !/次のシュートフェス/.test(t)), '前日はランキング側に「次の」行を重ねない');
});
test('週次投稿: 普通の日曜はランキングに「次のシュートフェス: ◯/◯〜(あと◯日)」を1行添え、告知は送らない', () => {
  const { ctx } = setupAt('2026-10-04T21:45:00+09:00');
  const pushes = capturePushes(ctx);
  ctx.weeklyMvpPost();
  const texts = pushes.map((p) => p.messages[0].text);
  assert.strictEqual(texts.length, 2, '通数が2ではない: ' + texts.length);
  assert.ok(texts.every((t) => /📅 次のシュートフェス: 10\/19\(月\)〜10\/25\(日\)\(あと15日\)/.test(t)), texts[0]);
});
test('週次投稿: フェス週の日曜は「次の」行を付けず、最終結果を付ける', () => {
  const { ctx } = setupAt('2026-10-25T21:45:00+09:00');
  const pushes = capturePushes(ctx);
  ctx.weeklyMvpPost();
  const texts = pushes.map((p) => p.messages[0].text);
  assert.ok(texts.length >= 1);
  assert.ok(texts.every((t) => !/次のシュートフェス/.test(t)), texts[0]);
  assert.ok(texts.every((t) => /最終結果/.test(t)), texts[0]);
});

// ---- 利用状況(開いた事実・待ち時間) ----
test('init: 端末から届いた利用状況をUsageシートに足し、受け取った件数を返す(形のおかしい項目は捨てるが件数には数える・最大40件)', () => {
  const { ctx, env } = setupAt('2026-10-08T16:00:00+09:00');
  const usage = [
    { k: 'open', sid: 's1', at: '2026-10-08T06:00:00.000Z', cache: false, v: '2026-10-08b' },
    { k: 'sum', sid: 's0', at: '2026-10-07T10:00:00.000Z', firstMs: 40, freshMs: 21000, rec: 2, calls: { init: { n: 1, ok: 1, fail: 0, app: 0, retried: 0, sumMs: 21000, maxMs: 21000 } }, v: '2026-10-08b' },
    { k: 'evil', sid: 'x' }, null,
  ];
  const res = ctx.actionInit_({ userId: A, usage });
  assert.strictEqual(res.usageAccepted, 4);
  const rows = env.sheets.Usage._data;
  assert.strictEqual(rows.length, 3, 'ヘッダー+2行のはず: ' + rows.length);
  assert.deepStrictEqual([rows[1][1], rows[1][2], rows[1][3]], ['open', A, 's1']);
  assert.strictEqual(rows[2][7], 21000);
  assert.ok(/"init"/.test(rows[2][9]));
  const many = Array.from({ length: 55 }, (_, i) => ({ k: 'open', sid: 'm' + i, at: '2026-10-08T06:00:00.000Z' }));
  assert.strictEqual(ctx.actionInit_({ userId: A, usage: many }).usageAccepted, 40);
  assert.strictEqual(ctx.actionInit_({ userId: A }).usageAccepted, 0, 'usage無し(古い画面)でも起動データは返る');
});

test('getUsage(ホスト専用): 週ごとに「開いた人・開いたのに記録しなかった人・起動の待ち時間」を返す', () => {
  const { ctx, shots } = setupAt('2026-10-08T16:00:00+09:00');
  shots.appendRow(['r8', '2026-10-06T10:00:00.000Z', '2026-10', '2026-10-06', A, 'Aさん', 's-lc', 3, 5, '']);
  ctx.invalidateShotsCache_();
  ctx.actionInit_({ userId: A, usage: [{ k: 'open', sid: 'a1', at: '2026-10-06T09:00:00.000Z' }, { k: 'open', sid: 'a2', at: '2026-10-07T09:00:00.000Z' },
    { k: 'sum', sid: 'a1', at: '2026-10-06T09:00:00.000Z', freshMs: 30000, calls: { init: { n: 1, ok: 0, fail: 1, app: 0, retried: 1, sumMs: 45000, maxMs: 45000 } } }] });
  ctx.actionInit_({ userId: B, usage: [{ k: 'open', sid: 'b1', at: '2026-10-07T11:00:00.000Z' }, { k: 'sum', sid: 'b1', at: '2026-10-07T11:00:00.000Z', freshMs: 2000, calls: {} }] });
  assert.throws(() => ctx.actionGetUsage_({ userId: A }), /ホストのみ/);
  const u = ctx.actionGetUsage_({ userId: HOST, weeks: 2 });
  const w = u.weeks[0];
  assert.strictEqual(w.week, '2026-10-05');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.openers.map((o) => [o.name, o.opens, o.attempts]))), [['Aさん', 2, 5], ['Bさん', 1, 0]]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.openedNoRecord)), ['Bさん']);
  assert.strictEqual(w.freshMs.n, 2); assert.strictEqual(w.freshMs.max, 30000);
  assert.strictEqual(w.calls.init.fail, 1);
  assert.strictEqual(u.weeks[1].week, '2026-09-28');
});

test('利用状況: 最新データが届かなかった回(freshMsがnull)は空欄で保存し、起動秒数の集計に0として混ぜない(修正前に溜まった0も数えない)', () => {
  const { ctx, env } = setupAt('2026-10-20T16:00:00+09:00');
  ctx.actionInit_({ userId: A, usage: [
    { k: 'sum', sid: 'n1', at: '2026-10-19T09:00:00.000Z', firstMs: 30, freshMs: null, rec: 0, calls: {} },
    { k: 'sum', sid: 'n2', at: '2026-10-19T10:00:00.000Z', firstMs: 30, freshMs: 8000, rec: 1, calls: {} },
  ] });
  const rows = env.sheets.Usage._data;
  assert.strictEqual(rows[1][7], '', 'nullが0として保存された: ' + JSON.stringify(rows[1][7]));
  assert.strictEqual(rows[2][7], 8000);
  assert.strictEqual(rows[1][8], 0, '記録回数0は0のまま');
  rows.push(['x', 'sum', A, 'old0', '2026-10-19T11:00:00.000Z', 'TRUE', 0, 0, 0, '{}', 'v']); // 修正前の誤記録(0)
  const w = ctx.actionGetUsage_({ userId: HOST, weeks: 1 }).weeks[0];
  assert.strictEqual(w.freshMs.n, 1, '0や空欄が集計に入っている: ' + JSON.stringify(w.freshMs));
  assert.strictEqual(w.freshMs.p50, 8000);
});

// ---- 古いスポットID(初回の内蔵スポット・端末の控え)からの記録 ----
test('recordShot: 見つからないスポットIDでも、名前が一致すれば今のスポットに付け替えて保存する。名前も無ければ保存しない', () => {
  const { ctx } = setup();
  const res = ctx.actionRecordShot_({ actingUserId: A, userId: A, displayName: 'Aさん', spotId: 'stale-ft', spotName: 'フリースロー', makes: 3, attempts: 5, date: '2026-09-08', clientId: 'c-stale', viewYm: '2026-09' });
  assert.strictEqual(res.id, 'c-stale');
  assert.strictEqual(freshReadShots(ctx).find((x) => x.id === 'c-stale').spotId, 's-ft');
  const before = freshReadShots(ctx).length;
  assert.throws(() => ctx.actionRecordShot_({ actingUserId: A, userId: A, displayName: 'Aさん', spotId: 'gone', spotName: '存在しない', makes: 1, attempts: 1, date: '2026-09-08', clientId: 'c-gone' }), /スポットが見つかりません/);
  assert.strictEqual(freshReadShots(ctx).length, before, '見つからないスポットの記録が保存された');
  // 保存済みの再送は、スポットが見つからなくても成功として返す(二重にも保存しない)
  const again = ctx.actionRecordShot_({ actingUserId: A, userId: A, displayName: 'Aさん', spotId: 'stale-ft', spotName: '', makes: 3, attempts: 5, date: '2026-09-08', clientId: 'c-stale' });
  assert.strictEqual(again.duplicate, true);
  assert.strictEqual(freshReadShots(ctx).length, before);
});

// ---- 代理記録だけできる人(キャプテンの瑛祐): 他の人の記録を「追加」することだけができる。それ以外のホスト権限は無い ----
test('代理記録だけできる人: 他の人の記録を追加できる(持ち主は相手)。ほかの選手にはできない。initでcanProxyが分かる', () => {
  const { ctx } = setup();
  const E = ctx.RECORDER_USER_IDS[0];
  assert.ok(E, '代理記録担当の登録が空');
  const res = ctx.actionRecordShot_({ actingUserId: E, userId: B, displayName: 'Bさん', spotId: 's-lc', makes: 4, attempts: 5, date: '2026-09-08', clientId: 'c-proxy-E', viewYm: '2026-09' });
  assert.strictEqual(res.id, 'c-proxy-E');
  assert.strictEqual(freshReadShots(ctx).find((x) => x.id === 'c-proxy-E').userId, B, '記録の持ち主がBさんになっていない');
  assert.throws(() => ctx.actionRecordShot_({ actingUserId: A, userId: B, displayName: 'Bさん', spotId: 's-lc', makes: 1, attempts: 1, date: '2026-09-08', clientId: 'c-x' }), /権限/);
  const initE = ctx.actionInit_({ userId: E });
  assert.deepStrictEqual([initE.isHost, initE.canProxy], [false, true]);
  assert.deepStrictEqual([ctx.actionInit_({ userId: A }).isHost, ctx.actionInit_({ userId: A }).canProxy], [false, false]);
  assert.deepStrictEqual([ctx.actionInit_({ userId: HOST }).isHost, ctx.actionInit_({ userId: HOST }).canProxy], [true, true]);
});

test('代理記録だけできる人: 追加以外はできない(全員の成績・履歴の閲覧、他人の記録の修正/削除、共通スポットの変更、メンバー作成、運営向けの情報)', () => {
  const { ctx } = setup();
  const E = ctx.RECORDER_USER_IDS[0];
  const before = freshReadShots(ctx).length;
  assert.throws(() => ctx.actionGetMyStats_({ userId: E, targetUserId: B, ym: '2026-09' }), /権限/, '他人のスタッツが見える');
  assert.throws(() => ctx.actionGetMyStats_({ userId: E, targetUserId: '__team__', ym: '2026-09' }), /権限/, 'チーム全体の統計が見える');
  assert.throws(() => ctx.actionGetHistory_({ userId: E, targetUserId: B, limit: 5 }), /権限/, '他人の履歴が見える');
  assert.throws(() => ctx.actionUpdateShot_({ shotId: 'r3', actingUserId: E, makes: 9, attempts: 10, viewYm: '2026-09' }), /権限/, '他人の記録を修正できる');
  assert.throws(() => ctx.actionDeleteShot_({ shotId: 'r3', actingUserId: E, viewYm: '2026-09' }), /権限/, '他人の記録を削除できる');
  assert.strictEqual(freshReadShots(ctx).length, before, '記録が変わった');
  assert.strictEqual(freshReadShots(ctx).find((x) => x.id === 'r3').makes, 3, 'Bさんの記録が書き換わった');
  assert.throws(() => ctx.actionAddSpot_({ userId: E, name: '新スポット', x: 10, y: 10, scope: 'shared' }), /ホストのみ/, '共通スポットを追加できる');
  assert.throws(() => ctx.actionUpdateSpot_({ userId: E, spotId: 's-lc', name: '改名' }), /ホストのみ/, '共通スポットを変更できる');
  assert.throws(() => ctx.actionDeleteSpot_({ userId: E, spotId: 's-lc' }), /ホストのみ/, '共通スポットを削除できる');
  assert.throws(() => ctx.actionRegisterMember_({ userId: E, name: '新しい子' }), /ホストのみ/, '代理メンバーを作れる');
  assert.throws(() => ctx.actionGetUsage_({ userId: E }), /ホストのみ/, '利用状況が見える');
  assert.throws(() => ctx.actionGetLineQuota_({ userId: E }), /ホストのみ/, 'LINE通数が見える');
  // 他人(Aさん)のマイスポットはEさんの画面には届かない(Eさん自身の個人スポットは無いので0件)
  assert.strictEqual(ctx.getSpots_(E).filter((s) => s.scope === 'personal').length, 0, '他人の個人スポットが見える');
});

test('代理記録だけできる人: 登録は2人(2026-12-09に追加)。全員が同じ権限(追加だけ)で、ホストと重ならない', () => {
  const { ctx } = setup();
  const ids = JSON.parse(JSON.stringify(ctx.RECORDER_USER_IDS));
  assert.strictEqual(ids.length, 2);
  assert.strictEqual(new Set(ids).size, 2, 'IDが重複している');
  ids.forEach((E, i) => {
    assert.ok(!ctx.isHost_(E), E + ' がホストと重なっている');
    const init = ctx.actionInit_({ userId: E });
    assert.deepStrictEqual([init.isHost, init.canProxy], [false, true], i + '番目の権限');
    ctx.actionRecordShot_({ actingUserId: E, userId: B, displayName: 'Bさん', spotId: 's-lc', makes: 1, attempts: 2, date: '2026-09-09', clientId: 'c-multi-' + i });
    assert.strictEqual(freshReadShots(ctx).find((x) => x.id === 'c-multi-' + i).userId, B);
    assert.throws(() => ctx.actionGetHistory_({ userId: E, targetUserId: B, limit: 5 }), /権限/, i + '番目が他人の履歴を見られる');
    assert.throws(() => ctx.actionDeleteShot_({ shotId: 'r3', actingUserId: E, viewYm: '2026-09' }), /権限/, i + '番目が他人の記録を削除できる');
    assert.throws(() => ctx.actionAddSpot_({ userId: E, name: '新スポット', x: 10, y: 10, scope: 'shared' }), /ホストのみ/, i + '番目が共通スポットを追加できる');
  });
});

test('代理記録だけできる人: 選手として一覧・本数ランキング・LINE通知の宛先に普通に出る', () => {
  const { ctx, shots } = setup();
  const E = ctx.RECORDER_USER_IDS[0];
  shots.appendRow(['e1', '2026-09-04T10:00:00.000Z', '2026-09', '2026-09-04', E, '瑛祐', 's-lc', 6, 10, '']);
  ctx.invalidateShotsCache_();
  assert.ok(ctx.actionGetAllLicenses_({ userId: A }).licenses.some((m) => m.userId === E), 'ライセンス一覧から消えた');
  assert.ok(ctx.actionGetTeamStats_({ userId: A, ym: '2026-09' }).countRanking.some((r) => r.name === '瑛祐' && r.attempts === 10), 'ランキングから消えた');
  assert.ok(ctx.uniqueMembers_(ctx.getShots_()).some((m) => m.userId === E));
  assert.ok(ctx.broadcastTargets_({ [A]: 'A', [E]: '瑛祐' }, null).indexOf(E) !== -1, '通知が届かなくなっている');
});

// ---- 選手でもあるホスト(だいちゃん): ホスト権限はそのまま、選手として一覧・ランキングに出る。表示名は「だいちゃん」に固定 ----
test('だいちゃん: ホスト権限は残り(全員の閲覧・利用状況)、閲覧専用ホストではなくなる。他の選手には権限が無い', () => {
  const { ctx } = setup();
  const D = ctx.PLAYER_HOST_USER_IDS[0];
  assert.ok(D, '選手ホストの登録が空');
  assert.strictEqual(ctx.isHost_(D), true);
  assert.strictEqual(ctx.isViewerHost_(D), false, '閲覧専用ホスト扱い(選手として消える)のまま');
  assert.strictEqual(ctx.actionInit_({ userId: D }).isHost, true);
  assert.ok(ctx.actionGetMyStats_({ userId: D, targetUserId: B, ym: '2026-09' }).total, '他人のスタッツが見られない');
  assert.ok(Array.isArray(ctx.actionGetHistory_({ userId: D, targetUserId: B, limit: 5 }).items));
  assert.ok(Array.isArray(ctx.actionGetUsage_({ userId: D }).weeks), '利用状況が見られない(従来どおり見られるべき)');
  assert.strictEqual(ctx.isHost_(A), false);
});

test('だいちゃん: 記録が無くてもライセンス一覧に「だいちゃん」として載り、他の選手の画面にも出る。他の人の並びは変わらない', () => {
  const { ctx } = setup();
  const D = ctx.PLAYER_HOST_USER_IDS[0];
  const forA = ctx.actionGetAllLicenses_({ userId: A }).licenses;
  const d = forA.find((m) => m.userId === D);
  assert.ok(d, '他の選手の一覧に出ていない');
  assert.strictEqual(d.name, 'だいちゃん');
  assert.strictEqual(d.totalAttempts, 0);
  assert.ok(forA.some((m) => m.userId === A) && forA.some((m) => m.userId === B), '他の人が消えた');
  const forD = ctx.actionGetAllLicenses_({ userId: D }).licenses;
  assert.strictEqual(forD.find((m) => m.userId === D).name, 'だいちゃん', '本人の画面で「自分」になっている');
  assert.strictEqual(forD.filter((m) => m.userId === D).length, 1, '重複して出ている');
});

test('だいちゃん: 記録するとランキング・週次・フェスの貢献に入り、LINEの表示名が違っていても「だいちゃん」で出る', () => {
  const { ctx, shots } = setup();
  const D = ctx.PLAYER_HOST_USER_IDS[0];
  const range = ctx.festDateRange_();
  shots.appendRow(['d1', '2026-09-06T10:00:00.000Z', '2026-09', '2026-09-06', D, '早川大志', 's-lc', 6, 10, '']); // 古い表示名のまま保存された記録
  shots.appendRow(['d2', range.monday + 'T02:00:00.000Z', range.monday.slice(0, 7), range.monday, D, '早川大志', 's-top', 7, 10, '']);
  ctx.invalidateShotsCache_();
  const s = ctx.getShots_();
  assert.ok(s.filter((x) => x.userId === D).every((x) => x.displayName === 'だいちゃん'), '保存済みの古い表示名がそのまま出ている');
  assert.ok(ctx.uniqueMembers_(s).some((m) => m.userId === D && m.name === 'だいちゃん'));
  const rankA = ctx.actionGetTeamStats_({ userId: A, ym: '2026-09' }).countRanking;
  assert.ok(rankA.some((r) => r.name === 'だいちゃん' && r.attempts === 10), '本数ランキング(選手の画面)に出ていない');
  assert.ok(ctx.actionGetTeamStats_({ userId: HOST, ym: '2026-09' }).countRanking.some((r) => r.userId === D && r.name === 'だいちゃん'), '本数ランキング(ホストの画面)に出ていない');
  assert.ok(ctx.computeMonthlyRanking_(s, '2026-09').ranked.some((r) => r.userId === D && r.name === 'だいちゃん'), '月間ランキングに出ていない');
  assert.ok(ctx.festTotals_(s).byUser[D] >= 7, 'フェスの貢献に入っていない');
});

test('だいちゃん: 記録を保存しても名前は「だいちゃん」で保存される。設定で名前を変えても戻る。KnownUsersの古い名前も置き換わる', () => {
  const { ctx, env } = setup();
  const D = ctx.PLAYER_HOST_USER_IDS[0];
  ctx.actionRecordShot_({ actingUserId: D, userId: D, displayName: '早川大志', spotId: 's-lc', makes: 3, attempts: 5, date: '2026-09-08', clientId: 'c-d1', viewYm: '2026-09' });
  const saved = env.sheets.Shots._data.find((r) => r[0] === 'c-d1');
  assert.strictEqual(saved[5], 'だいちゃん', 'シートに保存された名前: ' + saved[5]);
  const res = ctx.actionRenameUser_({ userId: D, displayName: 'ほかの名前' });
  assert.strictEqual(res.displayName, 'だいちゃん');
  assert.strictEqual(env.sheets.Shots._data.find((r) => r[0] === 'c-d1')[5], 'だいちゃん');
  ctx.getSheet_('KnownUsers').appendRow([D, '早川大志', '2026-08-01T00:00:00Z']);
  assert.strictEqual(ctx.getKnownUsers_().find((m) => m.userId === D).name, 'だいちゃん');
});

test('名前の固定: initが本人にだけ名前を返す。他の人の名前は一切変わらず、userIdが「constructor」のような値でも壊れない', () => {
  const { ctx } = setup();
  const D = ctx.PLAYER_HOST_USER_IDS[0];
  assert.strictEqual(ctx.actionInit_({ userId: D }).displayNameOverride, 'だいちゃん');
  assert.strictEqual(ctx.actionInit_({ userId: A }).displayNameOverride, '');
  assert.strictEqual(ctx.displayNameFor_(A, 'Aさん'), 'Aさん');
  assert.strictEqual(ctx.displayNameFor_('constructor', 'x'), 'x');
  assert.strictEqual(ctx.displayNameFor_('__proto__', 'x'), 'x');
  const res = ctx.actionRenameUser_({ userId: A, displayName: '新しいA' });
  assert.strictEqual(res.displayName, '新しいA');
});

test('だいちゃん: 一覧・ランキングには出るが、LINEの一斉配信の宛先には入らない(従来どおり。届けたければBROADCAST_EXCLUDED_USER_IDSから外す)', () => {
  const { ctx } = setup();
  const D = ctx.PLAYER_HOST_USER_IDS[0];
  const t = ctx.broadcastTargets_({ [A]: 'A', [B]: 'B', [D]: 'だいちゃん' }, null);
  assert.ok(t.indexOf(D) === -1, '通知が届く設定になっている');
  assert.ok(t.indexOf(A) !== -1 && t.indexOf(B) !== -1);
});

// ---- 退会する人(HIDDEN_USERS)を、指定日から一覧・ランキング・合計・通知から外す(記録データは残す) ----
test('退会日まで: 非表示の指定日の前日は、一覧・集計・通知のすべてに普通に出る(11月いっぱいは残す)', () => {
  const { ctx, shots } = setupAt('2026-11-30T21:45:00+09:00');
  const H = Object.keys(ctx.HIDDEN_USERS)[0];
  assert.strictEqual(ctx.HIDDEN_USERS[H], '2026-12-01');
  shots.appendRow(['hh1', '2026-11-20T10:00:00.000Z', '2026-11', '2026-11-20', H, '退会予定さん', 's-lc', 5, 10, '']);
  ctx.getSheet_('KnownUsers').appendRow([H, '退会予定さん', '2026-08-01T00:00:00Z']);
  ctx.invalidateShotsCache_();
  assert.strictEqual(ctx.isHiddenUser_(H), false);
  const s = ctx.getShots_();
  assert.ok(s.some((x) => x.userId === H), '記録が集計から消えている');
  assert.ok(ctx.getKnownUsers_().some((m) => m.userId === H));
  assert.ok(ctx.actionGetAllLicenses_({ userId: A }).licenses.some((m) => m.userId === H), 'ライセンス一覧に出ていない');
  assert.ok(ctx.broadcastTargets_({ [A]: 'A', [H]: '退会予定さん' }, null).indexOf(H) !== -1, '最終日までは通知も届くべき');
  assert.strictEqual(ctx.actionGetTeamStats_({ userId: HOST, ym: '2026-11' }).countRanking.find((r) => r.userId === H).attempts, 10);
});

test('退会日の境目: 11/30 23:59(JST)はまだ表示、12/1 0:01(JST)から非表示。登録のない人は常に表示', () => {
  const H = Object.keys(setup().ctx.HIDDEN_USERS)[0];
  assert.strictEqual(setupAt('2026-11-30T23:59:00+09:00').ctx.isHiddenUser_(H), false);
  assert.strictEqual(setupAt('2026-12-01T00:01:00+09:00').ctx.isHiddenUser_(H), true);
  assert.strictEqual(setupAt('2026-12-01T00:01:00+09:00').ctx.isHiddenUser_(A), false);
});

test('退会日(12/1)から: 記録・ライセンス一覧・メンバー・チーム統計・週次/月間ランキング・通知の宛先のどこにも出ず、シートの記録は残る。他の人の集計は変わらない', () => {
  const { ctx, shots, env } = setupAt('2026-12-02T10:00:00+09:00');
  const H = Object.keys(ctx.HIDDEN_USERS)[0];
  assert.ok(H, '退部リストが空');
  const range = ctx.festDateRange_();
  shots.appendRow(['h1', '2026-09-03T10:00:00.000Z', '2026-09', '2026-09-03', H, '退部さん', 's-lc', 5, 10, '']);
  shots.appendRow(['h2', range.monday + 'T02:00:00.000Z', range.monday.slice(0, 7), range.monday, H, '退部さん', 's-top', 7, 10, '']);
  ctx.getSheet_('KnownUsers').appendRow([H, '退部さん', '2026-08-01T00:00:00Z']);
  ctx.invalidateShotsCache_();
  const raw = ctx.getSheet_(ctx.SHEET_SHOTS)._data;
  assert.strictEqual(raw.filter((r) => r[4] === H).length, 2, 'シートの記録は残っているべき');
  const s = ctx.getShots_();
  assert.ok(s.every((x) => x.userId !== H), '集計用の記録に出ている');
  assert.ok(ctx.uniqueMembers_(s).every((m) => m.userId !== H));
  assert.ok(ctx.getKnownUsers_().every((m) => m.userId !== H));
  assert.ok(ctx.allMembers_(s).every((m) => m.userId !== H));
  const lic = ctx.actionGetAllLicenses_({ userId: A }).licenses;
  assert.ok(lic.every((m) => m.userId !== H), 'ライセンス一覧に出ている');
  assert.ok(lic.some((m) => m.userId === A) && lic.some((m) => m.userId === B), '他の人まで消えた');
  // 本人が開いても、自分が「自分」として一覧に出ない(要求者は一覧に必ず補われる作りなので別途確認)
  assert.ok(ctx.actionGetAllLicenses_({ userId: H }).licenses.every((m) => m.userId !== H), '本人が開くと一覧に出る');
  const t = ctx.actionGetTeamStats_({ userId: HOST, ym: '2026-09' });
  assert.ok(t.countRanking.every((r) => r.userId !== H), '本数ランキングに出ている');
  // Aさんの9月の本数 = 10+10+5(HO)+8(マイスポット) = 33(本数ランキングは個人スポット・シチュエーションも全部合算する)
  assert.strictEqual(t.countRanking.find((r) => r.userId === A).attempts, 33, 'Aさんの9月の本数が変わった');
  const memberMap = { [A]: 'A', [B]: 'B', [H]: '退部さん' };
  assert.ok(ctx.broadcastTargets_(memberMap, null).indexOf(H) === -1, '通知の宛先に入っている');
  assert.ok(ctx.broadcastTargets_(memberMap, null).indexOf(A) !== -1);
  // 週次ランキング・フェス合計にも入らない(退部者の記録はフェス週の月曜にも入れてある)
  assert.ok(ctx.computeWeeklyRanking_(s).ranked.every((r) => r.userId !== H));
  assert.ok(!('' + JSON.stringify(ctx.festTotals_(s).byUser)).includes(H), 'フェスの貢献に入っている');
});

// ---- レベル: 1レベル50本で一定・上限なし(2026-12-09) ----
test('レベル: Lv=floor(累計/50)+1。境目の本数・Lv100超え・次のレベルの本数・色の帯が合う', () => {
  const { ctx } = setup();
  const lv = (n) => JSON.parse(JSON.stringify(ctx.computeLicenseLevel_(n)));
  assert.deepStrictEqual(lv(0), { tier: 'green', num: 1, next: 50 });
  assert.strictEqual(lv(49).num, 1);
  assert.strictEqual(lv(50).num, 2);
  assert.strictEqual(lv(449).num, 9); assert.strictEqual(lv(449).tier, 'green');
  assert.strictEqual(lv(450).num, 10); assert.strictEqual(lv(450).tier, 'blue');
  assert.strictEqual(lv(1450).num, 30); assert.strictEqual(lv(1450).tier, 'purple');
  assert.strictEqual(lv(2950).num, 60); assert.strictEqual(lv(2950).tier, 'gold');
  assert.deepStrictEqual(lv(4950), { tier: 'gold', num: 100, next: 5000 });
  assert.deepStrictEqual(lv(5677), { tier: 'gold', num: 114, next: 5700 }, '上限なしでLv100を超えて伸びる');
  assert.strictEqual(lv(50000).num, 1001);
  // 壊れた値でも落ちずLv.1
  assert.strictEqual(lv(undefined).num, 1); assert.strictEqual(lv(-5).num, 1); assert.strictEqual(lv(NaN).num, 1);
  // 必要本数と逆算が一致(どのレベルでも境目ちょうどで上がる)
  for (let n = 1; n <= 300; n++) {
    const need = ctx.licenseLevelNeed_(n);
    assert.strictEqual(lv(need).num, n, 'Lv' + n);
    if (need > 0) assert.strictEqual(lv(need - 1).num, n - 1, 'Lv' + n + ' の1本前');
  }
});

test('レベル: 旧式より常に必要本数が少ない(保存済みの表示レベルが本来のレベルを上回らない前提)', () => {
  const { ctx } = setup();
  for (let n = 2; n <= 500; n++) {
    const old = Math.round(100 * (n - 1) + 0.8 * (n - 1) * (n - 1));
    assert.ok(ctx.licenseLevelNeed_(n) < old, 'Lv' + n);
  }
});

test('レベル: 表示レベルは保存のたびに差を半分ずつ詰め、必ず本来のレベルに追いつく', () => {
  const { ctx } = setup();
  let shown = 1; const trueLv = 114; const path = [];
  for (let i = 0; i < 20 && shown < trueLv; i++) { shown = Math.min(trueLv, shown + ctx.levelCatchupStep_(shown, trueLv)); path.push(shown); }
  assert.strictEqual(shown, 114, '追いつかない: ' + path.join(','));
  assert.ok(path.length <= 10, '追いつくのに多すぎる保存回数: ' + path.length);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
