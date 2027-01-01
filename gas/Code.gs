/**
 * バスケ シュート確率記録 bot ― バックエンド (Google Apps Script)
 * ---------------------------------------------------------------
 * スプレッドシートをDBにした JSON API。
 * フロント(LIFFミニアプリ)から fetch(POST, text/plain) で呼び出す。
 *
 * デプロイ手順は README.md を参照。
 */

// ===== 設定 =====================================================
// 任意: 簡易トークン。空文字なら認証なし。フロントの API_TOKEN と一致させる。
var API_TOKEN = '';

// 本番に「どの版が貼られているか」を確認するための印。貼り付けのたびに日付を更新する。
// init の返り値(codeVersion)と、ブラウザで /exec を開いたとき(doGet)の version に出る。
var CODE_VERSION = '2027-01-01c';

// ホストのLINEユーザーID。この人だけ全員のランキング閲覧・代理記録・個人スポットの閲覧ができる。
var HOST_USER_ID = 'Ub47dc7fc4f136b8bd1551dbb2df86d68';

// 閲覧専用ホスト: 権限は柊一と同じ(全員のスタッツ閲覧・代理記録など)だが、選手として記録はしないため、
// ライセンス一覧・ランキング・連続記録・通知の対象には一切含めない。現在は該当者なし(だいちゃんは2026-11-29に選手ホストへ移した)。
var VIEWER_HOST_USER_IDS = [];
function isViewerHost_(userId) { return VIEWER_HOST_USER_IDS.indexOf(String(userId)) !== -1; }

// 選手でもあるホスト: 権限は運営(柊一)と同じ(全員のスタッツ閲覧・代理記録・修正・スポット変更・利用状況など)で、
// 選手としてライセンス一覧・ランキング・フェスにも普通に出る(柊一と同じ扱い)。LINEの一斉配信だけは下のBROADCAST_EXCLUDED_USER_IDSで別に外している。
var PLAYER_HOST_USER_IDS = [
  'U6649616e07ce4ed757c851dab596e6b8'  // だいちゃん(代表)
];
function isPlayerHost_(userId) { return PLAYER_HOST_USER_IDS.indexOf(String(userId)) !== -1; }

function isHost_(userId) { return userId === HOST_USER_ID || isViewerHost_(userId) || isPlayerHost_(userId); }

// 運営が表示名を固定している人。LINEの表示名やこれまでに保存された名前に関わらず、全画面・ランキング・通知文でこの名前を使う。
// 記録や KnownUsers が無くても、ライセンス一覧には載せる(「みんなに見える」ようにするため)。本人が設定で名前を変えても、この名前に戻る。
var DISPLAY_NAME_OVERRIDES = {
  'U6649616e07ce4ed757c851dab596e6b8': 'だいちゃん'
};
function displayNameFor_(userId, name) {
  var id = String(userId);
  return Object.prototype.hasOwnProperty.call(DISPLAY_NAME_OVERRIDES, id) ? DISPLAY_NAME_OVERRIDES[id] : name;
}

// 代理記録だけできる人(チームのキャプテンなど): 他の人の記録を「追加」することだけができる。
// 全員の成績・履歴を見ること、他人の記録の修正・削除、共通スポットの変更、代理メンバーの作成、運営向けの情報(利用状況・LINE通数)は
// ホストのみ(この人はホストではない)。選手としては、ライセンス一覧・ランキング・LINE通知に普通に出る。
// (理由: 他の選手の確率は「自分の順位と1位だけ」しか見せない設計で、閲覧権限を渡すと見えてしまうため。2026-10-20)
var RECORDER_USER_IDS = [
  'U342acc0dd30e3f3e8969c79d222c0f2a', // 瑛祐(キャプテン。柊一に記録を頼みにくい人の代理記録のため)
  'U923368b65563b4d38e405e5687c68189'  // 2026-12-09追加(瑛祐と同じ権限。ユーザーの依頼)
];
function isRecorder_(userId) { return RECORDER_USER_IDS.indexOf(String(userId)) !== -1; }
function canProxyRecord_(userId) { return isHost_(userId) || isRecorder_(userId); }

// 退部・休会などで、一覧・ランキング・チーム合計・通知から外す人。「ユーザーID: この日から非表示」の形で書く。
// 記録データはシートに残したままにする(ここから消せば、過去の記録も含めて元どおり表示される)。
// 指定日になると自動で外れる(その日までは普通に表示・通知される)。外れた人が自分でアプリを開いても、自分の記録は空に見える。
var HIDDEN_USERS = {
  'Ua58c17d690452c681e3c252e6e4ab163': '2026-12-01'  // 依田幸樹(11月末で退会 → 12/1から非表示)
};
function isHiddenUser_(userId) {
  var from = HIDDEN_USERS[String(userId)];
  return !!from && dateOf_(new Date()) >= from;
}

// 週間MVP自動投稿用: Messaging APIチャネルの「チャネルアクセストークン(長期)」。
// コード貼り替えで消えないよう、値は「プロジェクトの設定 → スクリプト プロパティ」に
// プロパティ名 LINE_TOKEN で保存する(ここに直接書いてもよいが、貼り替えのたびに消えるので非推奨)。
var LINE_CHANNEL_ACCESS_TOKEN = '';
function getLineToken_() {
  return PropertiesService.getScriptProperties().getProperty('LINE_TOKEN') || LINE_CHANNEL_ACCESS_TOKEN;
}

// シート名
var SHEET_SPOTS = 'Spots';
var SHEET_SHOTS = 'Shots';
var SHEET_GOALS = 'Goals';
var SHEET_FEST_PARTICIPANTS = 'FestParticipants';
var SHEET_LEVELS = 'Levels'; // 表示レベル(1日1段階ずつ本来のレベルに追いつかせる用)
var SHEET_USAGE = 'Usage';
var SHEET_MINIGAME = 'MiniGame'; // 紹介ページのミニゲーム(30秒チャレンジ)全体ランキング   // 利用状況(アプリを開いた事実・開いている間の通信の秒数と成否)。打ち手が効いたかを週ごとに判定するため

// ===== チーム共同ゴール(シュートフェス) ============================
// 期間限定(1週間)のチーム協力イベント。上限は設けない(頑張るほど得をする設計を貫く)。
// 3段階の目標を、シチュエーション・スポットを問わず全員の全記録の合計本数で判定する。
var FEST_ENABLED = true; // 開催そのものを止めたい月だけfalseにする(通常はtrueのまま自動運用)
var APP_NAME = 'シュートログ';
// 送信するLINEメッセージは必ず先頭でアプリ名を名乗る。
// LINEのトーク一覧は「1行目」がプレビュー表示されるため、名乗りを先頭に置くと
// メッセージを開かない人にも名前が繰り返し目に入る(名前を覚えてもらうのが目的)。
function appMsg_(text) { return '【' + APP_NAME + '】' + text; }
var FEST_NAME = 'シュートフェス';
var FEST_TIERS = [1000, 2000, 3000];
var FEST_EXTRA_PER_PERSON = 100; // エクストラミッション: 参加表明した人数 × この本数が追加目標
var FEST_SUNDAY_MULTIPLIER = 2;  // 倍チャンスの倍率(日曜分の本数に掛ける)
// 倍チャンスは「土曜までの合計がこの本数に届かなかった週」だけ発動する(日曜分は含めない=日曜の途中で条件が変わらない)。
// 放っておいても届きそうな週にまで倍を出すと達成が簡単になりすぎるため(2026-09-27、8月・9月の実績から)。
var FEST_DOUBLE_IF_BELOW = 2200;
// 2026-11-29 ユーザー提案「1200本未満だったら3倍にしない？」: 土曜までの合計が大きく遅れた週は、倍率をさらに上げて、日曜に追いつけるようにする。
//   土曜までの合計が FEST_TRIPLE_IF_BELOW 未満 → FEST_TRIPLE_MULTIPLIER 倍 / それ以外で FEST_DOUBLE_IF_BELOW 未満 → FEST_SUNDAY_MULTIPLIER 倍 / それ以上 → 倍なし
var FEST_TRIPLE_MULTIPLIER = 3;
var FEST_TRIPLE_IF_BELOW = 1200;
// 日曜の倍率(土曜までの合計から決める。1 = 倍なし)
function festSundayMultiplierFor_(monToSat) {
  if (monToSat < FEST_TRIPLE_IF_BELOW) return FEST_TRIPLE_MULTIPLIER;
  if (monToSat < FEST_DOUBLE_IF_BELOW) return FEST_SUNDAY_MULTIPLIER;
  return 1;
}
// 通常はすべてfalse(通知する)。無料メッセージ枠が逼迫した時だけtrueにして通数を節約する。
// 2026-09-10: 有料化の目処が立つまで、トロフィー・ライブ解放の通知はどちらも停止中。
var NOTIFY_LIVE_UNLOCK_PAUSED = true;
var NOTIFY_TROPHY_PAUSED = true;        // trueならトロフィーのチーム初獲得通知を完全に止める
var NOTIFY_TROPHY_GATEWAY_ONLY = false; // (再開後の調整用) trueならゲートウェイ以外のチーム初獲得は通知しない

// 一斉配信(トロフィー・ライブ解放・フェス通知)の対象から常に外す人。
// テストアカウント・運営(ホスト)自身・辞退者は無料メッセージ枠を消費する必要がないため。
var BROADCAST_EXCLUDED_USER_IDS = [
  'U6882c6acc6c7e206fd4baefad8af74e3', // テスト中
  HOST_USER_ID,                        // 柊一(運営)
  'Ued2c31e2ef57dbac6865029d145fdda8', // 祥吾
  'U6649616e07ce4ed757c851dab596e6b8'  // だいちゃん(代表)。一覧・ランキングには出るが、通知は従来どおり送らない(届けたい場合はこの行を消す)
];
function broadcastTargets_(memberMap, excludeUserId) {
  return Object.keys(memberMap).filter(function (uid) {
    if (uid === excludeUserId) return false; // 今回の当人(達成者本人)には送らない
    if (uid.indexOf('proxy-') === 0) return false; // 代理記録用の仮メンバーはLINEに存在しない
    if (isHiddenUser_(uid)) return false; // 退部した人には送らない
    if (BROADCAST_EXCLUDED_USER_IDS.indexOf(uid) !== -1) return false;
    return true;
  });
}

// 「スリーポイントランキング」「推移のスリーポイント合計」は以下7スポット(共通のみ)の合計で計算する
var THREE_POINT_NAMES = ['左コーナー', '左ウイング', '左スロット', 'トップ', '右スロット', '右ウイング', '右コーナー'];
var THREE_POINT_SENTINEL = '__threepoint__'; // 推移タブでスポットIDの代わりに使う特別な値

// スポット一覧はめったに変わらないため、一定時間キャッシュして毎回の読み込みを省略する。
var SPOTS_CACHE_KEY = 'spots_raw_v1';
var SPOTS_CACHE_TTL_SEC = 300; // 5分

// チーム統計の重い集計結果(全ユーザー×全スポットの集計)も短時間キャッシュする。
// 個人の記録保存自体は即時反映されるので、チームランキングの表示だけがこの秒数分だけ遅れて更新される。
var TEAMAGG_CACHE_PREFIX = 'teamagg_v1_';
var TEAMAGG_CACHE_TTL_SEC = 30;

// Shots(全記録)シートの生データも短時間キャッシュする。記録の保存・更新・削除の直後は
// 必ずキャッシュを無効化するので、記録した本人にはズレなく即時反映される。
// v2: 分割保存に変更。CacheServiceは1キー100KBまでで、記録が増えてJSONがそれを超えると
// 保存が黙って失敗し「毎回シートを全読みする」状態に戻ってしまうため、複数キーに分けて保存する。
var SHOTS_CACHE_KEY = 'shots_raw_v2';
var SHOTS_CACHE_TTL_SEC = 120; // 記録の保存・編集時は明示的に消すので、長めでも新しい記録はすぐ反映される
var SHOTS_CACHE_MAX_CHUNKS = 20;

// 既定スポット(初回のみ自動投入)。x,y はコート図上の位置(0〜100%)。すべて共通(shared)スポット。
var DEFAULT_SPOTS = [
  { name: '左コーナー', x: 10, y: 18 },
  { name: '左ウイング', x: 22, y: 50 },
  { name: 'トップ',     x: 50, y: 68 },
  { name: '右ウイング', x: 78, y: 50 },
  { name: '右コーナー', x: 90, y: 18 }
];

// ===== エントリポイント =========================================
function doGet(e) {
  // 動作確認用(ブラウザで /exec を開くと見える。version で「どの版が貼られているか」が分かる)
  return json_({ ok: true, data: { status: 'alive', time: new Date().toISOString(), version: CODE_VERSION } });
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
    // LINEプラットフォームからのWebhook(週間MVP投稿用のグループID取得)。
    // アプリからの呼び出し(action形式)とはbodyの形が違うため、ここで振り分ける。
    if (body.events) return handleLineWebhook_(body);
    if (API_TOKEN && body.token !== API_TOKEN) {
      return json_({ ok: false, error: 'unauthorized' });
    }
    var action = body.action || '';
    var data;
    switch (action) {
      case 'init':        data = actionInit_(body); break;
      case 'getSpots':    data = { spots: getSpots_(String(body.userId || ''), isHost_(String(body.userId || ''))) }; break;
      case 'addSpot':     data = actionAddSpot_(body); break;
      case 'updateSpot':  data = actionUpdateSpot_(body); break;
      case 'deleteSpot':  data = actionDeleteSpot_(body); break;
      case 'recordShot':  data = actionRecordShot_(body); break;
      case 'updateShot':  data = actionUpdateShot_(body); break;
      case 'deleteShot':  data = actionDeleteShot_(body); break;
      case 'renameUser':  data = actionRenameUser_(body); break;
      case 'getMyStats':  data = actionGetMyStats_(body); break;
      case 'getTeamStats':data = actionGetTeamStats_(body); break;
      case 'getTrend':    data = actionGetTrend_(body); break;
      case 'getHistory':  data = actionGetHistory_(body); break;
      case 'getWeeklyRanking': data = actionGetWeeklyRanking_(body); break;
      case 'setGoal':     data = actionSetGoal_(body); break;
      case 'getAllLicenses': data = actionGetAllLicenses_(body); break;
      case 'registerMember': data = actionRegisterMember_(body); break;
      case 'getFestStatus': data = actionGetFestStatus_(body); break;
      case 'festParticipate': data = actionFestParticipate_(body); break;
      case 'getLineQuota': data = actionGetLineQuota_(body); break;
      case 'getUsage':    data = actionGetUsage_(body); break;
      case 'yearlyPost':  data = actionYearlyPost_(body); break;
      case 'getYearRecap': data = actionGetYearRecap_(body); break;
      case 'getMiniRanking': data = actionGetMiniRanking_(); break;
      case 'submitMiniScore': data = actionSubmitMiniScore_(body); break;
      default:
        return json_({ ok: false, error: 'unknown action: ' + action });
    }
    return json_({ ok: true, data: data });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

// ===== アクション ================================================

// 起動時にまとめて必要なデータを返す(往復回数を減らして高速化するため)
function actionInit_(body) {
  var userId = String(body.userId || '');
  var ym = currentYm_();
  var isHost = !!userId && isHost_(userId);
  // ホストには全員分の個人スポットも渡す(代理記録時に相手のマイスポットへ記録できるように)。
  // クライアント側は ownerId を見て「いま記録している対象者の分」だけを表示する。
  var spots = isHost ? getSpots_(userId, true) : getSpots_(userId);
  // 自分の統計に他人の個人スポットが混ざらないよう、集計には自分に見える分だけを使う
  var spotsMine = isHost
    ? spots.filter(function (sp) { return sp.scope !== 'personal' || sp.ownerId === userId; })
    : spots;
  var shots = getShots_();
  var myTrophies = getMyTrophies_(userId);
  var result = {
    spots: spots,
    ym: ym,
    serverTime: new Date().toISOString(),
    isHost: isHost,
    canProxy: canProxyRecord_(userId), // 他の人の記録を追加できるか(ホスト+代理記録だけできる人)。画面の「記録対象」選択の表示に使う
    displayNameOverride: displayNameFor_(userId, ''), // 運営が表示名を固定している人は、その名前(画面のヘッダーをLINEの表示名でなくこの名前にする)。他の人は空
    myStats: computeMyStats_(spotsMine, shots, userId, 'month', ym),
    history: computeHistory_(spots, shots, userId, 20),
    streak: computeStreak_(shots, userId),
    bestStreak: computeBestStreak_(shots, userId), // 途切れて戻ってきた時に「自己ベストだった」と伝える判定用(フロント側で前回値と比較)
    myTrophies: myTrophies,
    trophyTotal: TROPHY_DEFS.length,
    trophyFamilies: trophyFamiliesFor_(userId, shots, spots, myTrophies), // ファミリー別の獲得数と「次まであと◯」
    myGoal: getMyGoal_(userId),
    myLevel: getShownLevel_(userId, totalCareerAttempts_(shots, userId)), // ヘッダーの Lv.◯ ピル用(表示レベル)
    // 仲間のライセンス閲覧(誰でも誰の分でも見られる)用の選択肢として、ホスト以外にも渡す
    members: allMembers_(shots),
    fest: getFestStatus_(userId, shots),
    codeVersion: CODE_VERSION // 本番に貼られている版の確認用
  };
  // 端末に貯まっていた利用状況を受け取る。記録に失敗しても起動データは必ず返す(届いた件数だけ端末から消してもらう)
  try { result.usageAccepted = recordUsage_(userId, body.usage); } catch (e) { result.usageAccepted = 0; }
  return result;
}

// ===== 利用状況(開いた事実・待ち時間)=================================
// 端末から届いた利用状況を Usage シートに1行ずつ足す。受け取った件数(=端末から消してよい件数)を返す。
// 形のおかしい項目は捨てるが、件数には数える(端末に残り続けて毎回送られてこないように)
var USAGE_MAX_ENTRIES = 40;
function recordUsage_(userId, entries) {
  if (!userId || !Array.isArray(entries) || !entries.length) return 0;
  var taken = entries.slice(0, USAGE_MAX_ENTRIES);
  var now = new Date().toISOString();
  var str = function (v, n) { return String(v == null ? '' : v).slice(0, n); };
  // null/空は「その回は最新データが届かなかった」を意味するので空欄にする(Number(null)は0になり、起動秒数が0として集計に混ざっていた=2026-10-20に発見)
  var num = function (v) { if (v == null || v === '') return ''; var x = Number(v); return isFinite(x) && x >= 0 ? Math.min(Math.round(x), 86400000) : ''; };
  var rows = [];
  taken.forEach(function (e) {
    if (!e || typeof e !== 'object' || (e.k !== 'open' && e.k !== 'sum')) return;
    var calls = '';
    if (e.k === 'sum' && e.calls && typeof e.calls === 'object') calls = str(JSON.stringify(e.calls), 3000);
    rows.push([now, e.k, userId, str(e.sid, 40), str(e.at, 30), e.cache ? 'TRUE' : 'FALSE', num(e.firstMs), num(e.freshMs), num(e.rec), calls, str(e.v, 20)]);
  });
  if (rows.length) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(3000)) return 0; // 混雑時は書かずに、端末に残して次回また送ってもらう
    try {
      var sh = getSheet_(SHEET_USAGE);
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    } finally {
      lock.releaseLock();
    }
  }
  return taken.length;
}

// ホスト用: 週ごと(月曜始まり)の「開いた人・開いたのに記録しなかった人・待ち時間」の集計
function actionGetUsage_(body) {
  var userId = String(body.userId || '');
  if (!isHost_(userId)) throw new Error('利用状況はホストのみ見られます');
  var weeksBack = Math.max(1, Math.min(12, Number(body.weeks) || 6));
  var rows = getSheet_(SHEET_USAGE).getDataRange().getValues();
  var shots = getShots_();
  var names = {};
  getKnownUsers_().forEach(function (m) { names[m.userId] = m.name; });
  uniqueMembers_(shots).forEach(function (m) { names[m.userId] = m.name; });
  var iso = function (v) { return (v instanceof Date) ? v.toISOString() : String(v || ''); };
  var weekOf = function (isoStr) { var t = new Date(isoStr); return isNaN(t.getTime()) ? null : weekKeyOf_(dateOf_(t)); };
  var byWeek = {};
  var wk_ = function (k) { return byWeek[k] || (byWeek[k] = { opens: {}, freshMs: [], calls: {} }); };
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[1]) continue;
    var wk = weekOf(iso(r[4])) || weekOf(iso(r[0]));
    if (!wk) continue;
    var w = wk_(wk), uid = String(r[2]);
    if (r[1] === 'open') {
      w.opens[uid] = (w.opens[uid] || 0) + 1;
    } else if (r[1] === 'sum') {
      // 0は「届かなかった」の誤記録(上のnum()の修正前に溜まった分)なので数えない。実際の起動は0ミリ秒にならない
      if (r[7] !== '' && r[7] != null && Number(r[7]) > 0) w.freshMs.push(Number(r[7]));
      var calls = {};
      try { calls = JSON.parse(String(r[9] || '{}')); } catch (e) { calls = {}; }
      Object.keys(calls).forEach(function (action) {
        var c = calls[action] || {}, agg = w.calls[action] || (w.calls[action] = { n: 0, ok: 0, fail: 0, app: 0, retried: 0, sumMs: 0, maxMs: 0 });
        ['n', 'ok', 'fail', 'app', 'retried', 'sumMs'].forEach(function (k) { agg[k] += Number(c[k]) || 0; });
        agg.maxMs = Math.max(agg.maxMs, Number(c.maxMs) || 0);
      });
    }
  }
  var recByWeek = {};
  shots.forEach(function (s) {
    var k = weekKeyOf_(s.date);
    var m = recByWeek[k] || (recByWeek[k] = {});
    m[s.userId] = (m[s.userId] || 0) + s.attempts;
  });
  var pct = function (arr, p) { if (!arr.length) return null; var a = arr.slice().sort(function (x, y) { return x - y; }); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };
  var thisMonday = weekKeyOf_(dateOf_(new Date()));
  var out = [];
  for (var k = 0; k < weeksBack; k++) {
    var md = new Date(thisMonday + 'T00:00:00'); md.setDate(md.getDate() - 7 * k);
    var key = dateOf_(md);
    var w2 = byWeek[key] || { opens: {}, freshMs: [], calls: {} };
    var recs = recByWeek[key] || {};
    var openers = Object.keys(w2.opens).map(function (uid) { return { userId: uid, name: names[uid] || uid, opens: w2.opens[uid], attempts: recs[uid] || 0 }; })
      .sort(function (a, b) { return b.opens - a.opens; });
    out.push({
      week: key,
      openers: openers,
      openedNoRecord: openers.filter(function (o) { return !o.attempts; }).map(function (o) { return o.name; }),
      recordedPlayers: Object.keys(recs).length,
      freshMs: { n: w2.freshMs.length, p50: pct(w2.freshMs, 0.5), p90: pct(w2.freshMs, 0.9), max: w2.freshMs.length ? Math.max.apply(null, w2.freshMs) : null },
      calls: w2.calls
    });
  }
  return { weeks: out, codeVersion: CODE_VERSION };
}

// 画面側に古いスポットID(初めて開いた時の内蔵スポット・端末の控え)が残っていた場合に、名前で今のスポットに付け替える。
// どちらでも見つからなければ保存しない(どこにも表示されない記録をシートに残さないため)
function resolveSpotId_(spotId, spotName, ownerUserId) {
  var all = getSpots_(ownerUserId, true);
  for (var i = 0; i < all.length; i++) if (all[i].id === spotId) return spotId;
  var name = String(spotName || '').trim();
  if (name) {
    var shared = all.filter(function (sp) { return sp.name === name && sp.scope !== 'personal'; });
    if (shared.length) return shared[0].id;
    var mine = all.filter(function (sp) { return sp.name === name && sp.scope === 'personal' && sp.ownerId === ownerUserId; });
    if (mine.length) return mine[0].id;
  }
  throw new Error('スポットが見つかりません(削除された可能性があります)。アプリを開き直してください');
}

// 記録がある人 + ホストが作成したproxyメンバー(まだ記録が1本も無くても選択肢に出す)
function allMembers_(shots) {
  var members = uniqueMembers_(shots || getShots_());
  var seen = {};
  members.forEach(function (m) { seen[m.userId] = true; });
  getKnownUsers_().forEach(function (m) {
    if (m.userId.indexOf('proxy-') === 0 && !seen[m.userId]) { members.push(m); seen[m.userId] = true; }
  });
  return members;
}

// ホストが「スマホを持っていない人(兄弟で1台の親のスマホを使う小学生など)」の記録用アカウントを作る。
// LINEアカウント不要のproxy-IDを発行し、KnownUsersシートに保存して永続化する。
// 通知系の宛先は全てbroadcastTargets_でproxy-を除外しているため、このIDにDMが飛ぶことはない。
function actionRegisterMember_(body) {
  var userId = String(body.userId || '');
  if (!isHost_(userId)) throw new Error('メンバーの作成はホストのみ可能です');
  var name = String(body.name || '').trim();
  if (!name) throw new Error('名前が空です');
  // 同名の人が既にいれば新規作成せずその人を返す(同一人物の記録が別IDに分裂しないように)
  var existing = allMembers_();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].name === name) return { userId: existing[i].userId, name: existing[i].name };
  }
  var newId = 'proxy-' + Utilities.getUuid().slice(0, 8);
  getSheet_('KnownUsers').appendRow([newId, name, new Date().toISOString()]);
  return { userId: newId, name: name };
}

function actionAddSpot_(body) {
  var name = String(body.name || '').trim();
  if (!name) throw new Error('スポット名が空です');
  var x = clampNum_(body.x, 0, 100, 50);
  var y = clampNum_(body.y, 0, 100, 50);
  var userId = String(body.userId || '');
  if (!userId) throw new Error('userId が空です');
  var wantsShared = String(body.scope || 'personal') === 'shared';
  if (wantsShared && !isHost_(userId)) throw new Error('共通スポットの追加はホストのみ可能です');
  var scope = wantsShared ? 'shared' : 'personal';
  // ホストは他人のマイスポットへも追加できる(代理記録中にその人専用スポットを作るため)
  var ownerUserId = String(body.ownerUserId || '') || userId;
  if (ownerUserId !== userId && !isHost_(userId)) throw new Error('他の人のマイスポットへの追加はホストのみ可能です');
  var ownerId = scope === 'personal' ? ownerUserId : '';

  var sh = getSheet_(SHEET_SPOTS);
  var id = Utilities.getUuid();
  var order = sh.getLastRow(); // ヘッダ含む行数 ≒ 追加順
  sh.appendRow([id, name, x, y, order, true, new Date().toISOString(), scope, ownerId, '']);
  invalidateSpotsCache_();
  return { spots: getSpots_(userId, isHost_(userId)) };
}

// マイスポット用カスタムシチュエーションの入力を掃除する(カンマ区切り文字列or配列を受ける)。
// 各名前は10文字まで・最大6個・重複除去。ライブの固定シチュエーションと同名でも構わない
// (集計はスポットのscopeで区別されるため混ざらない)
function sanitizeSituations_(raw) {
  var arr = Array.isArray(raw) ? raw : String(raw || '').split(',');
  var seen = {};
  var out = [];
  arr.forEach(function (s) {
    var v = String(s || '').trim().slice(0, 10);
    if (!v || seen[v]) return;
    seen[v] = true;
    if (out.length < 6) out.push(v);
  });
  return out;
}

function actionUpdateSpot_(body) {
  var id = String(body.spotId || '');
  var userId = String(body.userId || '');
  var sh = getSheet_(SHEET_SPOTS);
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === id) {
      assertSpotEditable_(rows[i], userId);
      if (body.name != null) sh.getRange(i + 1, 2).setValue(String(body.name).trim());
      if (body.x != null)    sh.getRange(i + 1, 3).setValue(clampNum_(body.x, 0, 100, rows[i][2]));
      if (body.y != null)    sh.getRange(i + 1, 4).setValue(clampNum_(body.y, 0, 100, rows[i][3]));
      if (body.situations != null) {
        // カスタムシチュエーションはマイスポット専用。共通スポットに付けると、シチュエーション付き記録=
        // ライブ(3PT実戦形式)という集計上の前提が崩れてライブランキングに混入するため禁止する
        var scope = rows[i][7] ? String(rows[i][7]) : 'shared';
        if (scope !== 'personal') throw new Error('シチュエーションボタンはマイスポットにのみ設定できます');
        sh.getRange(i + 1, 10).setValue(sanitizeSituations_(body.situations).join(','));
      }
      invalidateSpotsCache_();
      return { spots: getSpots_(userId, isHost_(userId)) };
    }
  }
  throw new Error('スポットが見つかりません');
}

function actionDeleteSpot_(body) {
  // 論理削除(active=false)。記録は残す。
  var id = String(body.spotId || '');
  var userId = String(body.userId || '');
  var sh = getSheet_(SHEET_SPOTS);
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === id) {
      assertSpotEditable_(rows[i], userId);
      sh.getRange(i + 1, 6).setValue(false);
      invalidateSpotsCache_();
      return { spots: getSpots_(userId, isHost_(userId)) };
    }
  }
  throw new Error('スポットが見つかりません');
}

// 共通スポットはホストのみ、個人スポットは持ち主(またはホスト)のみ編集・削除できる
function assertSpotEditable_(row, userId) {
  var scope = row[7] ? String(row[7]) : 'shared';
  var ownerId = row[8] ? String(row[8]) : '';
  if (isHost_(userId)) return;
  if (scope === 'shared') throw new Error('共通スポットの編集・削除はホストのみ可能です');
  if (ownerId !== userId) throw new Error('このスポットを編集・削除する権限がありません');
}

function actionRecordShot_(body) {
  // actingUserId: 実際にLIFFを操作している人(=ホストなら代理記録が可能)
  // userId: この記録の持ち主(通常はactingUserIdと同じ。ホストの代理記録時のみ別人)
  var actingUserId = String(body.actingUserId || body.userId || '').trim();
  var userId = String(body.userId || '').trim();
  var displayName = displayNameFor_(userId, String(body.displayName || '名無し').trim()); // 名前を固定している人は、その名前で保存する
  if (!actingUserId) throw new Error('userId が空です');
  if (userId !== actingUserId && !canProxyRecord_(actingUserId)) {
    throw new Error('他の人の記録を追加する権限がありません');
  }
  var spotId = String(body.spotId || '').trim();
  var makes = Math.max(0, Math.floor(Number(body.makes)));
  var attempts = Math.max(0, Math.floor(Number(body.attempts)));
  if (!userId) throw new Error('userId が空です');
  if (!spotId) throw new Error('スポット未選択です');
  if (!(attempts > 0)) throw new Error('試投数は1以上にしてください');
  if (makes > attempts) throw new Error('メイク数が試投数を超えています');

  // 記録日: body.date(YYYY-MM-DD)があれば採用、なければ今日
  var dateStr = String(body.date || '').trim();
  var d = dateStr ? new Date(dateStr + 'T00:00:00') : new Date();
  var ym = ymOf_(d);

  // シチュエーション(任意)。'' = 指定なし(=スポットシューティング)。HO/チェック/ミート/ドリブルなど
  var situation = String(body.situation || '').trim().slice(0, 20);

  // 通信リトライで同じ保存が二重実行されても記録が重複しないよう、
  // クライアントが発行したID(clientId)を記録IDに使い、既に存在すれば追記せず成功として返す(冪等化)。
  // さらに保存ボタン連打などで同じclientIdの保存が「同時に」届いた場合も両方追記されないよう、
  // 重複チェック〜追記の間を排他ロックで直列化する。
  var clientId = String(body.clientId || '').trim();
  var id = clientId || Utilities.getUuid();
  var viewYm = String(body.viewYm || '') || null;

  // ライブシューティングを「初めて」解放した瞬間を検出するため、保存前の状態を控えておく
  var shotsBefore = getShots_();

  var lock = LockService.getScriptLock();
  try { lock.waitLock(15000); }
  catch (le) { throw new Error('サーバーが混み合っています。少し待ってからもう一度お試しください'); }
  var dupRow = null, shots = null;
  try {
    if (clientId) {
      var existing = getShots_();
      for (var ei = 0; ei < existing.length; ei++) {
        if (existing[ei].id === clientId) { dupRow = existing[ei]; break; }
      }
      if (dupRow) shots = existing;
    }
    if (!dupRow) {
      // 保存済みの再送(dupRow)のときは付け替えない(既に保存できているので、スポットがその後消えていても成功として返す)
      spotId = resolveSpotId_(spotId, body.spotName, userId);
      var sh = getSheet_(SHEET_SHOTS);
      sh.appendRow([
        id, new Date().toISOString(), ym, dateOf_(d),
        userId, displayName, spotId, makes, attempts, situation
      ]);
      invalidateShotsCache_();
    }
  } finally {
    lock.releaseLock();
  }

  var spots = getSpots_(actingUserId);
  if (!shots) shots = getShots_();
  // トロフィー・ライブ解放・フェス段階通知は記録の持ち主(代理記録なら対象メンバー)に対して判定する。重複保存の再送時は判定しない
  var newTrophies = dupRow ? [] : evaluateTrophies_(userId, displayName, shots);
  var newFestTier = dupRow ? null : checkFestTierCrossing_(shotsBefore, shots);
  // 持ち主の累計本数は表示レベルの判定・応答用に1回だけ計算して使い回す(全記録の走査なので複数回呼ばない)
  var ownerTotalAttempts = totalCareerAttempts_(shots, userId);
  var levelUp = dupRow ? null : advanceShownLevel_(userId, ownerTotalAttempts);
  var actingTotalAttempts = (actingUserId === userId) ? ownerTotalAttempts : totalCareerAttempts_(shots, actingUserId);
  if (!dupRow) notifyNewLiveUnlocks_(userId, displayName, shotsBefore, shots, spots);
  return {
    id: id, ym: dupRow ? dupRow.ym : ym, duplicate: dupRow ? true : undefined,
    myStats: computeMyStats_(spots, shots, actingUserId, 'month', viewYm),
    history: computeHistory_(spots, shots, actingUserId, 20),
    streak: computeStreak_(shots, actingUserId),
    newTrophies: newTrophies,
    trophyOwner: userId,
    // 記録の持ち主の進み具合(新規獲得が無くても「あと◯」は毎回変わるので常に返す。クライアントは持ち主本人の画面でだけ反映)
    trophyFamilies: trophyFamiliesFor_(userId, shots, spots, getMyTrophies_(userId)),
    levelUp: levelUp, // 持ち主(userId)のレベルアップ。クライアントは持ち主本人の画面でだけ祝う
    myLevel: getShownLevel_(actingUserId, actingTotalAttempts), // 操作者自身のヘッダー表示用
    // フェスカードは「画面を操作している人」の視点で表示する(「あなたの貢献」が代理対象者の本数に
    // 化けないように)。段階の判定・通知はチーム全体なので、この引数の違いには影響されない。
    fest: getFestStatus_(actingUserId, shots),
    newFestTier: newFestTier
  };
}

// 編集・削除の後に返す内容(記録直後の画面を正しい値に合わせ直すため)。shotsは書き込み後の全記録
function shotChangeResult_(id, actingUserId, shots, viewYmRaw, extra) {
  var spots = getSpots_(actingUserId);
  var viewYm = String(viewYmRaw || '') || null;
  var out = {
    id: id,
    myStats: computeMyStats_(spots, shots, actingUserId, 'month', viewYm),
    history: computeHistory_(spots, shots, actingUserId, 20),
    streak: computeStreak_(shots, actingUserId),
    fest: getFestStatus_(actingUserId, shots) // 本数を変えたらチーム合計も変わるため一緒に返す
  };
  for (var k in (extra || {})) out[k] = extra[k];
  return out;
}

// 記録の編集。以前は①ロック無しで行番号を探す ②セルを1つずつ最大6回書く ③書いた後にキャッシュを消して
// シート全体を読み直す、という作りで、編集のたびに全行の読み込みが2回と書き込みの往復が最大6回発生していた。
// 今はロックの中で1回だけ読み、変更は1回の書き込みにまとめ、書いた結果は手元のデータでキャッシュに入れ直す
function actionUpdateShot_(body) {
  var id = String(body.shotId || '');
  var actingUserId = String(body.actingUserId || body.userId || '');
  var normalized = withShotsWriteLock_(function () {
    var sh = getSheet_(SHEET_SHOTS);
    var rows = sh.getDataRange().getValues();
    var i = -1;
    for (var r = 1; r < rows.length; r++) { if (String(rows[r][0]) === id) { i = r; break; } }
    if (i === -1) throw new Error('記録が見つかりません');
    var ownerId = String(rows[i][4]);
    if (ownerId !== actingUserId && !isHost_(actingUserId)) throw new Error('この記録を編集する権限がありません');

    var makes = body.makes != null ? Math.max(0, Math.floor(Number(body.makes))) : Number(rows[i][7]);
    var attempts = body.attempts != null ? Math.max(0, Math.floor(Number(body.attempts))) : Number(rows[i][8]);
    if (!(attempts > 0)) throw new Error('試投数は1以上にしてください');
    if (makes > attempts) throw new Error('メイク数が試投数を超えています');

    var ymVal = rows[i][2], dateVal = rows[i][3];
    if (body.date) {
      var d = new Date(String(body.date) + 'T00:00:00');
      ymVal = ymOf_(d); dateVal = dateOf_(d);
    }
    var sitVal = body.situation != null ? String(body.situation).trim().slice(0, 20) : (rows[i][9] != null ? rows[i][9] : '');
    // 3〜10列目(ym, date, userId, displayName, spotId, makes, attempts, situation)を1回で書く。
    // userId・displayName・spotIdは読んだ値をそのまま書き戻す(ここでは変えない)
    sh.getRange(i + 1, 3, 1, 8).setValues([[ymVal, dateVal, rows[i][4], rows[i][5], rows[i][6], makes, attempts, sitVal]]);
    rows[i][2] = ymVal; rows[i][3] = dateVal; rows[i][7] = makes; rows[i][8] = attempts; rows[i][9] = sitVal;
    var norm = normalizeShotRows_(rows);
    putShotsCache_(norm);
    return norm;
  });
  return shotChangeResult_(id, actingUserId, shotsFromRows_(normalized), body.viewYm);
}

function actionDeleteShot_(body) {
  var id = String(body.shotId || '');
  var actingUserId = String(body.actingUserId || body.userId || '');
  var found = false;
  var normalized = withShotsWriteLock_(function () {
    var sh = getSheet_(SHEET_SHOTS);
    var rows = sh.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) !== id) continue;
      var ownerId = String(rows[i][4]);
      if (ownerId !== actingUserId && !isHost_(actingUserId)) throw new Error('この記録を削除する権限がありません');
      sh.deleteRow(i + 1);
      rows.splice(i, 1);
      found = true;
      var norm = normalizeShotRows_(rows);
      putShotsCache_(norm);
      return norm;
    }
    return null;
  });
  // 見つからない場合は「既に削除済み」(通信リトライによる二重実行など)とみなし、成功として最新の統計を返す
  if (!found) return shotChangeResult_(id, actingUserId, getShots_(), body.viewYm, { alreadyDeleted: true });
  return shotChangeResult_(id, actingUserId, shotsFromRows_(normalized), body.viewYm);
}

// 表示名の変更。以前はその人の記録1件ごとにセルを1つずつ書いていた(記録200件なら200往復)。
// 表示名の列をまとめて読み、1回で書き戻す
function actionRenameUser_(body) {
  var userId = String(body.userId || '');
  var newName = String(body.displayName || '').trim();
  if (!userId) throw new Error('userId が空です');
  if (!newName) throw new Error('表示名が空です');
  newName = displayNameFor_(userId, newName); // 運営が名前を固定している人は、設定で変えてもその名前のまま
  var updated = withShotsWriteLock_(function () {
    var sh = getSheet_(SHEET_SHOTS);
    var rows = sh.getDataRange().getValues();
    var n = 0;
    var col = [];
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][4]) === userId) { rows[i][5] = newName; n++; }
      col.push([rows[i][5]]);
    }
    if (n > 0) {
      sh.getRange(2, 6, col.length, 1).setValues(col);
      putShotsCache_(normalizeShotRows_(rows));
    }
    return n;
  });
  return { updated: updated, displayName: newName };
}

function actionGetMyStats_(body) {
  var requesterId = String(body.userId || '');
  var isHost = isHost_(requesterId);
  var rawTarget = String(body.targetUserId || '');
  var isTeam = rawTarget === '__team__';
  if (isTeam && !isHost) throw new Error('この統計を見る権限がありません');
  var targetUserId = isTeam ? '' : (rawTarget || requesterId);
  if (!isTeam && targetUserId !== requesterId && !isHost) {
    throw new Error('この統計を見る権限がありません');
  }
  // granularity: 'month'(既定) | 'week' | 'day'。period が空なら全期間。
  // 後方互換のため period 未指定時は ym を使う。
  var granularity = String(body.granularity || 'month');
  var period = body.period != null ? (String(body.period) || null) : (String(body.ym || '') || null);
  // チーム合算は共通スポットのみで集計する(個人ごとに違う名前のマイスポットは人をまたいで合算できないため)
  var spots = isTeam ? getSpots_(null) : getSpots_(targetUserId);
  return computeMyStats_(spots, getShots_(), targetUserId, granularity, period);
}

// ホスト以外は「自分の順位」だけ、ホストは全員分(個人スポット含む)を見られる。
// 確率ランキング・合計本数ランキング・合計メイク数ランキングの3種類。
function actionGetTeamStats_(body) {
  var ym = String(body.ym || '') || null;
  var requestUserId = String(body.userId || '');
  var isHost = !!requestUserId && isHost_(requestUserId);
  var spotId = String(body.spotId || ''); // '' = 合計(全スポット)

  var agg = getTeamAggregate_(ym); // 重い集計部分は短時間キャッシュ済み
  var allSpots = agg.allSpots;
  var allUsers = agg.allUsers;

  // 連続シューティング日数(全員に公開)。続いている人だけを載せ、細かい順位はつけない
  var allShotsForStreak = getShots_();
  var streaks = uniqueMembers_(allShotsForStreak).map(function (m) {
    return { name: m.name, streak: computeStreak_(allShotsForStreak, m.userId) };
  }).filter(function (x) { return x.streak >= 1; })
    .sort(function (a, b) { return b.streak - a.streak; });

  var pctRanked = allUsers.filter(function (u) { return attemptsOf_(u, spotId) > 0; })
    .sort(function (a, b) { return pctOf_(b, spotId) - pctOf_(a, spotId); });
  // 左右コーナー・ウイング・スロット・トップの7スポット合計で見るスリーポイントランキング
  var threePointRanked = allUsers.filter(function (u) { return u.threePoint.attempts > 0; })
    .sort(function (a, b) { return b.threePoint.pct - a.threePoint.pct; });
  // 本数ランキングはマイスポット(個人スポット)分も含めた総試投数
  var countRanked = allUsers.filter(function (u) { return u.totalAttemptsAll > 0; })
    .sort(function (a, b) { return b.totalAttemptsAll - a.totalAttemptsAll; });

  // 「フリースロー」という名前のスポットがあれば、そのスポット専用のランキングを別枠で用意する
  var freeThrowSpot = null;
  for (var fi = 0; fi < allSpots.length; fi++) { if (allSpots[fi].name === 'フリースロー') { freeThrowSpot = allSpots[fi]; break; } }
  var ftId = freeThrowSpot ? freeThrowSpot.id : '';
  var ftRanked = freeThrowSpot
    ? allUsers.filter(function (u) { return attemptsOf_(u, ftId) > 0; }).sort(function (a, b) { return pctOf_(b, ftId) - pctOf_(a, ftId); })
    : [];

  // ライブシューティング確率。スポットの確率とは混ぜず専用ランキングにする。
  // situation指定なし= 全シチュエーション合計(従来通り)。指定ありならそのシチュエーションだけで見る
  // (スポットごとの内訳はbySpotにそのまま入っているので、選んだシチュエーションの中でどのスポットが
  // 得意/苦手かも同時にわかる)
  var liveSituation = String(body.situation || '');
  function liveExtraOf_(u) {
    if (!liveSituation) return { makes: u.live.makes, attempts: u.live.attempts, pct: u.live.pct, bySpot: null };
    var found = null;
    (u.live.bySituation || []).forEach(function (s) { if (s.situation === liveSituation) found = s; });
    return found ? { makes: found.makes, attempts: found.attempts, pct: found.pct, bySpot: found.bySpot }
                 : { makes: 0, attempts: 0, pct: 0, bySpot: null };
  }
  var liveRanked = allUsers.filter(function (u) { return liveExtraOf_(u).attempts > 0; })
    .sort(function (a, b) { return liveExtraOf_(b).pct - liveExtraOf_(a).pct; });
  // カード自体の表示可否は「チーム全体でこれまでに一度でもライブ記録があるか」で決める(situationの絞り込みとは独立)。
  // 選択中のシチュエーションだけで判定すると、まだ誰も試していないシチュエーションを選んだ瞬間に
  // セレクタごとカードが消えて選び直せなくなるため
  var liveHasAny = allUsers.some(function (u) { return u.live && u.live.attempts > 0; });

  if (isHost) {
    var spotsMetaAll = allSpots.map(function (s) { return { spotId: s.id, name: s.name, scope: s.scope, ownerId: s.ownerId }; });
    return {
      ym: ym, spots: spotsMetaAll, users: allUsers, streaks: streaks,
      pctRanking: pctRanked.map(function (u) {
        var s = spotStatOf_(u, spotId);
        return { userId: u.userId, name: u.name, makes: spotId ? s.makes : u.total.makes, attempts: attemptsOf_(u, spotId), pct: pctOf_(u, spotId) };
      }),
      threePointRanking: threePointRanked.map(function (u) {
        return { userId: u.userId, name: u.name, makes: u.threePoint.makes, attempts: u.threePoint.attempts, pct: u.threePoint.pct };
      }),
      countRanking: countRanked.map(function (u) {
        return { userId: u.userId, name: u.name, attempts: u.totalAttemptsAll };
      }),
      freeThrowSpotId: ftId || null,
      freeThrowRanking: ftRanked.map(function (u) {
        var s = spotStatOf_(u, ftId);
        return { userId: u.userId, name: u.name, makes: s.makes, attempts: s.attempts, pct: s.pct };
      }),
      liveSituation: liveSituation, liveSituations: LIVE_SITUATIONS, liveHasAny: liveHasAny,
      liveRanking: liveRanked.map(function (u) {
        var l = liveExtraOf_(u);
        return { userId: u.userId, name: u.name, makes: l.makes, attempts: l.attempts, pct: l.pct, bySpot: l.bySpot };
      })
    };
  }

  // ホスト以外には共通スポットの名前だけ返す(個人スポットの存在を他人に見せない)。
  // シュート本数ランキングだけは全員分を公開し、それ以外は「自分の順位」と「1位の人」だけ見せる
  // (確率が低い人でも始めやすいように、細かい順位までは他人に見せない措置)。
  var spotsMetaShared = allSpots.filter(function (s) { return s.scope !== 'personal'; })
    .map(function (s) { return { spotId: s.id, name: s.name }; });
  return {
    ym: ym, spots: spotsMetaShared, streaks: streaks,
    // 表示に使うのは名前と本数だけなので、LINEユーザーIDは渡さない
    countRanking: countRanked.map(function (u) {
      return { name: u.name, attempts: u.totalAttemptsAll };
    }),
    pctRank: rankSummary_(pctRanked, requestUserId, function (u) {
      var s = spotStatOf_(u, spotId);
      return { makes: spotId ? s.makes : u.total.makes, attempts: attemptsOf_(u, spotId), pct: pctOf_(u, spotId) };
    }),
    threePointRank: rankSummary_(threePointRanked, requestUserId, function (u) {
      return { makes: u.threePoint.makes, attempts: u.threePoint.attempts, pct: u.threePoint.pct };
    }),
    freeThrowSpotId: ftId || null,
    freeThrowRank: freeThrowSpot ? rankSummary_(ftRanked, requestUserId, function (u) {
      var s = spotStatOf_(u, ftId);
      return { makes: s.makes, attempts: s.attempts, pct: s.pct };
    }) : { mine: null, top: null },
    // ライブは隠し要素なので、一度でも解放したことがある人にだけランキング欄ごと返す
    // (未解放の人には欄の存在も見せない。通信内容にも含めない)
    liveSituation: liveSituation, liveSituations: LIVE_SITUATIONS,
    liveRank: hasEverUnlockedLive_(allShotsForStreak, requestUserId, allSpots)
      ? rankSummary_(liveRanked, requestUserId, liveExtraOf_)
      : null
  };
}
// シチュエーションの固定語彙(推移タブの選択肢と揃える)。ここに無い値が記録されていても、
// 「全体」には反映されるが、選択式のシチュエーション別内訳には出ない
var LIVE_SITUATIONS = ['HO', 'チェック', 'ミート', 'ドリブル'];

// その人がライブシューティングをどこかのスポットで一度でも解放したことがあるか
function hasEverUnlockedLive_(shots, userId, spots) {
  var status = computeLiveStatus_(shots, userId, spots);
  return Object.keys(status).some(function (k) { return status[k].ever; });
}

function actionGetTrend_(body) {
  // 指定スポットの推移。granularity: 'day' | 'week' | 'month'(既定)。
  // targetUserId 指定で個人、空ならチーム合算(チーム合算・他人の推移はホストのみ閲覧可)。
  // spotId が THREE_POINT_SENTINEL の場合は、スリーポイント7スポットの合計で集計する。
  var spotId = String(body.spotId || '');
  var requesterId = String(body.userId || '');
  var targetUserId = String(body.targetUserId || '') || null;
  var isHost = !!requesterId && isHost_(requesterId);
  if (!isHost && targetUserId !== requesterId) {
    throw new Error('この推移を見る権限がありません');
  }
  var granularity = String(body.granularity || 'month');

  var threePointIds = null;
  if (spotId === THREE_POINT_SENTINEL) {
    var allSpots = getSpots_(null, true);
    threePointIds = {};
    allSpots.filter(function (sp) { return sp.scope !== 'personal' && THREE_POINT_NAMES.indexOf(sp.name) !== -1; })
      .forEach(function (sp) { threePointIds[sp.id] = true; });
  }

  // situation 未指定: スポットシューティング(指定なし)のみ / '__live__': ライブ全体 / 個別名: そのシチュエーションのみ
  var sitFilter = String(body.situation || '') || null;

  var shots = getShots_();
  var byKey = {};
  shots.forEach(function (s) {
    if (sitFilter === null) { if (s.situation) return; }
    else if (sitFilter === '__live__') { if (!s.situation) return; }
    else if (s.situation !== sitFilter) return;
    var matches = threePointIds ? !!threePointIds[s.spotId] : (s.spotId === spotId);
    if (!matches) return;
    if (targetUserId && s.userId !== targetUserId) return;
    var key = granularity === 'day' ? s.date : granularity === 'week' ? weekKeyOf_(s.date) : s.ym;
    var b = byKey[key] || (byKey[key] = { makes: 0, attempts: 0 });
    b.makes += s.makes; b.attempts += s.attempts;
  });
  var points = Object.keys(byKey).sort().map(function (key) {
    var b = byKey[key];
    return { key: key, makes: b.makes, attempts: b.attempts, pct: pct_(b.makes, b.attempts) };
  });
  return { spotId: spotId, userId: targetUserId, granularity: granularity, points: points };
}

function actionGetHistory_(body) {
  var requesterId = String(body.userId || '');
  var targetUserId = String(body.targetUserId || '') || requesterId;
  if (targetUserId !== requesterId && !isHost_(requesterId)) {
    throw new Error('この履歴を見る権限がありません');
  }
  var limit = Math.min(200, Math.max(1, Math.floor(Number(body.limit) || 50)));
  return { items: computeHistory_(getSpots_(targetUserId), getShots_(), targetUserId, limit) };
}

// ===== トロフィー(実績) ==========================================
// 隠し要素。獲得するまで存在を見せない。最初の1個は必ずゲートウェイ(通算3日)になるよう、
// 1個も持っていない間は他のトロフィーを判定しない(簡単なもので先に開いて興ざめしないように)。
// チーム内で誰も獲得したことがないトロフィーを解放した瞬間は、全員に「誰かが新しいトロフィーを解放した」
// ことだけをLINE通知する(内容は秘密。会話のきっかけになるように)。
// notify:false のものは「発見」ではなく積み上げの節目なので、チーム初でも通知しない
// (段階が多いため、通知すると導入直後に一斉配信が連発して無料枠を食い潰す)。
// tier(銅銀金)は「難しさ」を表す。同じファミリー内に銅が複数あってよい(PlayStation方式)。
var SHEET_TROPHIES = 'Trophies';
var TROPHY_GATEWAY_ID = 'days_3';
var TROPHY_DEFS = [
  // 通算記録日数(連続でなくてよい): 週2,3回の練習でも確実に進む。days_3がゲートウェイ
  { id: 'days_3',      name: '通算3日シューティング',       tier: 'bronze', notify: false },
  { id: 'days_5',      name: '通算5日シューティング',       tier: 'bronze', notify: false },
  { id: 'days_10',     name: '通算10日シューティング',      tier: 'silver', notify: false },
  { id: 'days_25',     name: '通算25日シューティング',      tier: 'silver', notify: false },
  { id: 'days_50',     name: '通算50日シューティング',      tier: 'gold',   notify: false },
  { id: 'days_100',    name: '通算100日シューティング',     tier: 'gold',   notify: false },
  // 累計本数(通算。月をまたいでもリセットされない)
  { id: 'total_100',   name: '累計100本',                   tier: 'bronze', notify: false },
  { id: 'total_500',   name: '累計500本',                   tier: 'bronze', notify: false },
  { id: 'total_1000',  name: '累計1000本',                  tier: 'silver', notify: false },
  { id: 'total_3000',  name: '累計3000本',                  tier: 'silver', notify: false },
  { id: 'total_5000',  name: '累計5000本',                  tier: 'gold',   notify: false },
  { id: 'total_10000', name: '累計10000本',                 tier: 'gold',   notify: false },
  // 週連続(月〜日に1回でも記録した週が何週続いたか): 週2,3回の選手の「連続記録」。雨1日では切れない
  { id: 'weeks_2',     name: '2週連続シューティング',       tier: 'bronze', notify: false },
  { id: 'weeks_4',     name: '4週連続シューティング',       tier: 'bronze', notify: false },
  { id: 'weeks_8',     name: '8週連続シューティング',       tier: 'silver', notify: false },
  { id: 'weeks_12',    name: '12週連続シューティング',      tier: 'silver', notify: false },
  { id: 'weeks_26',    name: '26週連続シューティング',      tier: 'gold',   notify: false },
  // 日連続
  { id: 'streak_3',    name: '3日連続シューティング',        tier: 'bronze' },
  { id: 'streak_7',    name: '7日連続シューティング',        tier: 'silver' },
  { id: 'streak_14',   name: '14日連続シューティング',       tier: 'silver' },
  { id: 'streak_21',   name: '21日連続シューティング',       tier: 'silver' },
  { id: 'streak_30',   name: '30日連続シューティング',       tier: 'gold'   },
  { id: 'month_1000',  name: '月間1000本',                   tier: 'bronze' },
  { id: 'month_2000',  name: '月間2000本',                   tier: 'bronze' },
  { id: 'month_3000',  name: '月間3000本',                   tier: 'silver' },
  { id: 'month_10000', name: '月間10000本',                  tier: 'silver' },
  { id: 'month_20000', name: '月間20000本',                  tier: 'gold'   },
  { id: 'layup_10',    name: 'レイアップ10本',               tier: 'bronze' },
  { id: 'layup_100',   name: 'レイアップ100本',              tier: 'silver' },
  { id: 'layup_1000',  name: 'レイアップ1000本',             tier: 'gold'   },
  { id: 'perfect_5',   name: 'パーフェクト(1回の記録で5本以上100%)',  tier: 'bronze' },
  { id: 'perfect_10',  name: 'パーフェクト(1回の記録で10本以上100%)', tier: 'silver' },
  { id: 'perfect_20',  name: 'パーフェクト(1回の記録で20本以上100%)', tier: 'silver' },
  { id: 'perfect_30',  name: 'パーフェクト(1回の記録で30本以上100%)', tier: 'gold'   }
];

// トロフィーのファミリー(段階の系列)。idの先頭(days_ / total_ ...)で分類し、この順に表示する。
// unitは「次の段階まであと◯」の単位。無いファミリー(パーフェクト等)は残数を出さない。
var TROPHY_FAMILIES = [
  { key: 'days',    name: '通算日数',   unit: '日' },
  { key: 'total',   name: '累計本数',   unit: '本' },
  { key: 'weeks',   name: '週連続',     unit: '週' },
  { key: 'streak',  name: '日連続',     unit: '日' },
  { key: 'month',   name: '月間本数',   unit: '本' },
  { key: 'layup',   name: 'レイアップ', unit: '本' },
  { key: 'perfect', name: 'パーフェクト' }
];
function trophyFamilyOf_(id) { return String(id).split('_')[0]; }

// ファミリーごとの「現在の実績値」(段階のしきい値と比べて「あと◯」を出すために使う)
function trophyFamilyValue_(key, userId, shots, spots) {
  if (key === 'days')   return totalPracticeDays_(shots, userId);
  if (key === 'total')  return totalCareerAttempts_(shots, userId);
  if (key === 'weeks')  return computeWeekStreak_(shots, userId);
  if (key === 'streak') return computeStreak_(shots, userId);
  if (key === 'month') {
    var ym = currentYm_(), t = 0;
    shots.forEach(function (s) { if (s.userId === userId && s.ym === ym) t += s.attempts; });
    return t;
  }
  if (key === 'layup') {
    var ids = {}; spots.forEach(function (sp) { if (sp.name.indexOf('レイアップ') !== -1) ids[sp.id] = true; });
    var tl = 0; shots.forEach(function (s) { if (s.userId === userId && ids[s.spotId]) tl += s.attempts; });
    return tl;
  }
  return null;
}

// トロフィー画面のファミリー別の進み具合。
// 1個でも持っているファミリーだけ名前・獲得数・「次の段階まであと◯」を返す。
// まだ1個も無いファミリーは名前も中身も返さず、個数だけ返す(クライアントが「まだ見つけていない◯個」とまとめて出す。
// 発見の驚きはそこで守り、走り出したファミリーには手応えを見せる)。
function trophyFamiliesFor_(userId, shots, spots, myTrophies) {
  var mine = {}; (myTrophies || []).forEach(function (t) { mine[t.id] = true; });
  return TROPHY_FAMILIES.map(function (fam) {
    var defs = TROPHY_DEFS.filter(function (d) { return trophyFamilyOf_(d.id) === fam.key; });
    var earned = defs.filter(function (d) { return mine[d.id]; }).length;
    if (!earned) return { hidden: true, total: defs.length, earned: 0 };
    var out = { key: fam.key, name: fam.name, total: defs.length, earned: earned };
    if (!fam.unit) return out;
    // 次の段階 = まだ持っていない中で一番しきい値が小さいもの
    var next = null;
    defs.forEach(function (d) {
      if (mine[d.id]) return;
      var need = Number(d.id.split('_')[1]);
      if (!isNaN(need) && (next === null || need < next)) next = need;
    });
    if (next !== null) {
      var value = trophyFamilyValue_(fam.key, userId, shots, spots);
      if (value !== null) { out.remain = Math.max(0, next - value); out.unit = fam.unit; }
    }
    return out;
  });
}

// ユーザーの現在の実績値からトロフィー条件を満たすかを判定する
function trophyConditionMet_(def, userId, shots, spots) {
  if (def.id.indexOf('streak_') === 0) {
    var need = Number(def.id.split('_')[1]);
    return computeStreak_(shots, userId) >= need;
  }
  if (def.id.indexOf('month_') === 0) {
    var needM = Number(def.id.split('_')[1]);
    var ym = currentYm_();
    var total = 0;
    shots.forEach(function (s) { if (s.userId === userId && s.ym === ym) total += s.attempts; });
    return total >= needM;
  }
  if (def.id.indexOf('layup_') === 0) {
    var needL = Number(def.id.split('_')[1]);
    // 名前に「レイアップ」を含むスポット(共通・個人問わず)への総試投数
    var layupIds = {};
    spots.forEach(function (sp) { if (sp.name.indexOf('レイアップ') !== -1) layupIds[sp.id] = true; });
    var totalL = 0;
    shots.forEach(function (s) { if (s.userId === userId && layupIds[s.spotId]) totalL += s.attempts; });
    return totalL >= needL;
  }
  if (def.id.indexOf('days_') === 0) {
    var needD = Number(def.id.split('_')[1]);
    return totalPracticeDays_(shots, userId) >= needD;
  }
  if (def.id.indexOf('total_') === 0) {
    var needT = Number(def.id.split('_')[1]);
    return totalCareerAttempts_(shots, userId) >= needT;
  }
  if (def.id.indexOf('weeks_') === 0) {
    var needW = Number(def.id.split('_')[1]);
    return computeWeekStreak_(shots, userId) >= needW;
  }
  if (def.id.indexOf('perfect_') === 0) {
    // 1回の記録でN本以上打って全部入った(パーフェクト)。段階は本数
    var needP = Number(def.id.split('_')[1]);
    return shots.some(function (s) { return s.userId === userId && s.attempts >= needP && s.makes === s.attempts; });
  }
  return false;
}

function getTrophyRows_() {
  var sh = getSheet_(SHEET_TROPHIES);
  return sh.getDataRange().getValues();
}

function getMyTrophies_(userId) {
  var rows = getTrophyRows_();
  var byId = {}; TROPHY_DEFS.forEach(function (d) { byId[d.id] = d; });
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== userId) continue;
    var def = byId[String(rows[i][1])];
    if (def) out.push({ id: def.id, name: def.name, tier: def.tier, earnedAt: textCell_(rows[i][2]) });
  }
  return out;
}

// 記録保存後に呼ぶ。新規獲得したトロフィーの配列を返す(なければ空)。
// 「チーム内で誰も持っていなかったトロフィー」を獲得した場合は全員へ匿名内容の通知を送る。
function evaluateTrophies_(userId, displayName, shots) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(15000); } catch (e) { return []; } // 混雑時は次回の保存時に再判定される
  var newOnes = [];
  var anyWorldFirst = false;
  try {
    var rows = getTrophyRows_();
    var mine = {}; var teamHas = {};
    for (var i = 1; i < rows.length; i++) {
      if (!rows[i][1]) continue;
      teamHas[String(rows[i][1])] = true;
      if (String(rows[i][0]) === userId) mine[String(rows[i][1])] = true;
    }
    var spots = getSpots_(null, true);
    // ゲート: 最初のトロフィーは必ずゲートウェイ(通算3日)。1個も持っていない間は他を判定しない。
    // 獲得したその保存ではゲートウェイだけを付与し、他は次の保存から判定する(初解放の瞬間を薄めない)。
    // 通過判定は「1個でも持っているか」にして、ゲートウェイのIDを変えても既に持っている人が影響を受けないようにする
    var passedGate = Object.keys(mine).length > 0;
    var defsToCheck = passedGate
      ? TROPHY_DEFS
      : TROPHY_DEFS.filter(function (d) { return d.id === TROPHY_GATEWAY_ID; });
    var sh = getSheet_(SHEET_TROPHIES);
    defsToCheck.forEach(function (def) {
      if (mine[def.id]) return;
      if (!trophyConditionMet_(def, userId, shots, spots)) return;
      sh.appendRow([userId, def.id, new Date().toISOString(), displayName]);
      newOnes.push({ id: def.id, name: def.name, tier: def.tier });
      // 積み上げ系(notify:false)は通知しない。GATEWAY_ONLYがtrueならゲートウェイ以外も通知しない
      if (!teamHas[def.id] && def.notify !== false && (!NOTIFY_TROPHY_GATEWAY_ONLY || def.id === TROPHY_GATEWAY_ID)) anyWorldFirst = true;
      teamHas[def.id] = true;
    });
  } finally {
    lock.releaseLock();
  }
  if (anyWorldFirst && !NOTIFY_TROPHY_PAUSED) {
    // 内容は伏せて「誰かが何かを解放した」ことだけ全員(本人以外)に伝える
    try {
      var memberMap = {};
      getKnownUsers_().forEach(function (m) { memberMap[m.userId] = m.name; });
      uniqueMembers_(shots).forEach(function (m) { memberMap[m.userId] = m.name; });
      pushLineMessageBatch_(broadcastTargets_(memberMap, userId), appMsg_('🏆 ' + displayName + 'さんが誰も発見していないトロフィーを獲得しました！'));
    } catch (e) { /* 通知失敗でも保存処理は成功扱い */ }
  }
  return newOnes;
}

// ===== 週目標(個人・本数) ==========================================
// 確率ではなく本数を目標にする(確率目標は虚偽申告を誘発しやすいため)。
// デフォルト非公開。公開に切り替えた人だけ、仲間のライセンス画面にも達成率が表示される。

function getMyGoal_(userId) {
  var rows = getSheet_(SHEET_GOALS).getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === userId) {
      return { weeklyGoal: Number(rows[i][1]) || 0, public: rows[i][2] === true || rows[i][2] === 'TRUE' };
    }
  }
  return { weeklyGoal: 0, public: false };
}

function actionSetGoal_(body) {
  var userId = String(body.userId || '');
  if (!userId) throw new Error('userId が空です');
  var weeklyGoal = Math.max(0, Math.min(9999, Math.floor(Number(body.weeklyGoal) || 0)));
  var isPublic = !!body.public;
  var sh = getSheet_(SHEET_GOALS);
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === userId) {
      sh.getRange(i + 1, 2).setValue(weeklyGoal);
      sh.getRange(i + 1, 3).setValue(isPublic);
      sh.getRange(i + 1, 4).setValue(new Date().toISOString());
      return { goal: { weeklyGoal: weeklyGoal, public: isPublic } };
    }
  }
  sh.appendRow([userId, weeklyGoal, isPublic, new Date().toISOString()]);
  return { goal: { weeklyGoal: weeklyGoal, public: isPublic } };
}

// 今週(月曜〜今日)の本数。指定なし/ライブ問わず、打った本数はすべて対象(本数系は常に全記録を数える方針)
function weekAttemptsOf_(shots, userId) {
  var today = dateOf_(new Date());
  var monday = weekKeyOf_(today);
  var total = 0;
  shots.forEach(function (s) { if (s.userId === userId && s.date >= monday && s.date <= today) total += s.attempts; });
  return total;
}

// ===== 仲間のライセンス ============================================
// 誰でも誰の分でも閲覧できる(BeReal的に連続記録を見せ合う延長)。
// トロフィーは内容ではなく「数」だけ、称号・連続記録・累計本数によるレベルを表示する。

// ライセンスレベル: 累計試投数で上がる。上限なし(Lv.100を超えても数字が伸び続ける。2026-12-09にユーザーが決定)。
// 1レベル=50本で一定: Lv.n に必要な本数 = 50(n-1)。Lv = floor(累計本数/50)+1 なので、頭の中で計算できる。
//   Lv.2=50本、Lv.10=450、Lv.20=950、Lv.50=2450、Lv.100=4950、Lv.114=5650
// 経緯: 初めは「1年でLv.100」を目安に 100(n-1)+0.8(n-1)² の右上がりだった(2026-09-27)。実データ(2026-12)では
// 累計の中央値が約610本で、その式だと中央値でもLv.6。「毎日5レベルくらい上がるゲームのように、もっと上がりやすく」
// というユーザーの要望で、序盤も終盤も同じ重さの一定にした。後半ほど上がりにくくする案は、稼げる量が増えない
// このアプリでは体感が悪いので採らない。ボーナス経験値も、いまは入れない(ユーザーの判断)。
// 以前の式より常に必要本数が少ないので、保存済みの表示レベルが本来のレベルを上回ることは起きない(下の追いつきの前提)。
// 色は帯で決める: green Lv.1-9 / blue Lv.10-29 / purple Lv.30-59 / gold Lv.60以上
//   (帯の境目は据え置き。本数にすると 450 / 1450 / 2950 本。いまの実データでは gold は上位2人)
var LICENSE_LEVEL_COLORS = [
  { tier: 'green',  minLevel: 1 },
  { tier: 'blue',   minLevel: 10 },
  { tier: 'purple', minLevel: 30 },
  { tier: 'gold',   minLevel: 60 }
];
var LICENSE_LEVEL_SHOTS = 50; // 1レベルに必要な本数
function licenseLevelNeed_(n) { return LICENSE_LEVEL_SHOTS * (Math.max(1, n) - 1); }
function computeLicenseLevel_(totalAttempts) {
  var t = Number(totalAttempts); if (!(t > 0)) t = 0;
  var n = Math.floor(t / LICENSE_LEVEL_SHOTS) + 1;
  var tier = LICENSE_LEVEL_COLORS[0].tier;
  LICENSE_LEVEL_COLORS.forEach(function (c) { if (n >= c.minLevel) tier = c.tier; });
  return { tier: tier, num: n, next: licenseLevelNeed_(n + 1) };
}

// 表示レベル(選手が実際に見るレベル)。
// 曲線を緩くした時点(2026-09-27、2026-12-09にも)で、累計の多い選手は本来のレベルが大きく先に行くが、いきなりそこへ飛ぶと何回分もの
// 「レベルアップの瞬間」が消える。そこで表示レベルはLv.1から始め、記録するたびに本来のレベルに近づけていく。
// 新規の選手は本来の速度とほぼ同じなので違いを感じない。
// 1日1段階という制限は付けない: 1回の練習でたくさん打った日ほど本来のレベルとの差が「かえって開く」
// (本来のレベルはその日のうちに何段も進むのに、表示は1日1段階しか追いつけない)逆転が起きるため。
// 代わりに「保存のたびに、残りの差を半分ずつ詰める」方式にする: 差25なら13→6→3→2→1、差5なら3→1→1。
// どんな差の大きさでも同じ式で自動的に「最初は大きく、だんだん小さく」を再現でき、追加の状態(前回何回目か等)
// も要らない。半分は切り上げる(端数切り捨てだと差が1のときに0段=一生追いつかなくなるため)ので、
// 保存するたびに必ず1段以上は進み、いずれ必ず追いつく。
// 「本数に倍率を掛けて換算」する案も検討したが、実データ(1保存あたり中央値10本)では7倍しても70本にしかならず、
// Lv.2(101本)にも届かない(序盤ほど1レベルの重みが本数換算で大きいため)。本数ではなくレベルの差そのものを
// 半分にする方式にする。
function levelCatchupStep_(shown, trueLv) { return Math.ceil((trueLv - shown) / 2); }
function shownLevelMap_() {
  var rows = getSheet_(SHEET_LEVELS).getDataRange().getValues();
  var map = {};
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0]) continue;
    map[String(rows[i][0])] = { level: Number(rows[i][1]) || 1, lastDate: dateCell_(rows[i][2]) };
  }
  return map;
}
function levelInfo_(shown, totalAttempts) {
  var trueLv = computeLicenseLevel_(totalAttempts);
  var tier = LICENSE_LEVEL_COLORS[0].tier;
  LICENSE_LEVEL_COLORS.forEach(function (c) { if (shown >= c.minLevel) tier = c.tier; });
  // prev/total は記録タブのレベルメーター用(現レベルの開始本数と本人の累計試投数)。
  // 表示レベル基準の進捗をクライアント側で計算できるよう、myLevelを返す全経路で共通に含める
  return { num: shown, tier: tier, next: licenseLevelNeed_(shown + 1), prev: licenseLevelNeed_(shown), total: totalAttempts, trueNum: trueLv.num, catchingUp: shown < trueLv.num };
}
function getShownLevel_(userId, totalAttempts, map) {
  var m = map || shownLevelMap_();
  return levelInfo_(m[userId] ? m[userId].level : 1, totalAttempts);
}
// 記録保存後に呼ぶ。表示レベルが上がったら { from, to, steps, tier, next, catchingUp } を返す(上がらなければnull)。
// steps = to-from = このアニメで何回「メーターが伸びて弾ける」を見せるか(クライアント側の連続演出用)
function advanceShownLevel_(userId, totalAttempts) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch (e) { return null; } // 混雑時は次回の保存で上がる
  try {
    var sh = getSheet_(SHEET_LEVELS);
    var rows = sh.getDataRange().getValues();
    var rowIdx = -1, shown = 1;
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === userId) { rowIdx = i; shown = Number(rows[i][1]) || 1; break; }
    }
    var trueLv = computeLicenseLevel_(totalAttempts).num;
    if (shown >= trueLv) return null;
    var to = Math.min(trueLv, shown + levelCatchupStep_(shown, trueLv));
    var today = dateOf_(new Date());
    var now = new Date().toISOString();
    if (rowIdx === -1) sh.appendRow([userId, to, today, now]);
    else {
      sh.getRange(rowIdx + 1, 2).setValue(to);
      sh.getRange(rowIdx + 1, 3).setValue(today);
      sh.getRange(rowIdx + 1, 4).setValue(now);
    }
    var info = levelInfo_(to, totalAttempts);
    return { from: shown, to: to, steps: to - shown, tier: info.tier, next: info.next, catchingUp: info.catchingUp };
  } finally {
    lock.releaseLock();
  }
}

function totalCareerAttempts_(shots, userId) {
  var total = 0;
  shots.forEach(function (s) { if (s.userId === userId) total += s.attempts; });
  return total;
}
// 連続でなくても構わない、記録した日の延べ日数(通算プレー日数)
function totalPracticeDays_(shots, userId) {
  var days = {};
  shots.forEach(function (s) { if (s.userId === userId) days[s.date] = true; });
  return Object.keys(days).length;
}

// 連続記録の自己ベスト(現在進行形ではなく、過去の全期間で一番長かった連続日数)
function bestStreakFromDays_(daySet) {
  var days = Object.keys(daySet).sort();
  var best = 0, cur = 0, prevDate = null;
  days.forEach(function (d) {
    if (prevDate) {
      var expected = new Date(prevDate + 'T00:00:00'); expected.setDate(expected.getDate() + 1);
      cur = (dateOf_(expected) === d) ? cur + 1 : 1;
    } else { cur = 1; }
    if (cur > best) best = cur;
    prevDate = d;
  });
  return best;
}
function computeBestStreak_(shots, userId) {
  var daySet = {};
  shots.forEach(function (s) { if (s.userId === userId) daySet[s.date] = true; });
  return bestStreakFromDays_(daySet);
}

// 称号: 100本以上・スポットごとのしきい値以上を達成したスポットがあれば「(スポット名)のスペシャリスト」。
// フリースローは90%、スリーポイント(7スポット)は70%、それ以外は70%を基準にする。
// 確率系と同じくスポットシューティング(指定なし)のみで判定する。複数該当時は基準に対する余裕度が一番高いものを採用
function titleThresholdFor_(spotName) {
  if (spotName === 'フリースロー') return 90;
  return 70; // スリーポイント7スポット・その他共通
}
function titleFromBySpot_(spots, bySpot) {
  var spotName = {}; spots.forEach(function (sp) { spotName[sp.id] = sp.name; });
  var best = null;
  Object.keys(bySpot).forEach(function (spotId) {
    var b = bySpot[spotId];
    if (b.attempts < 100) return;
    var name = spotName[spotId] || '?';
    var need = titleThresholdFor_(name);
    var p = pct_(b.makes, b.attempts);
    if (p < need) return;
    var margin = p - need; // しきい値に対する余裕度が一番大きいものを採用
    if (!best || margin > best.margin) best = { name: name, pct: p, margin: margin };
  });
  return best ? (best.name + 'のスペシャリスト') : null;
}
function computeTitle_(spots, shots, userId) {
  var bySpot = {};
  shots.forEach(function (s) {
    if (s.userId !== userId || s.situation) return;
    var b = bySpot[s.spotId] || (bySpot[s.spotId] = { makes: 0, attempts: 0 });
    b.makes += s.makes; b.attempts += s.attempts;
  });
  return titleFromBySpot_(spots, bySpot);
}

// チーム全員分のライセンスを1回でまとめて返す(縦一列スクロールでの一覧表示用)。
// 現在の連続記録が長い順(自分も含めてフラットに並べる。同数なら累計本数が多い順)。
function actionGetAllLicenses_(body) {
  var requesterId = String(body.userId || '');
  if (!requesterId) throw new Error('userId が空です');

  var shots = getShots_();
  var spots = getSpots_(null, true); // 称号判定用に全員分のスポット名が要るため、共通+全員の個人スポット
  var memberMap = {};
  getKnownUsers_().forEach(function (m) { memberMap[m.userId] = m.name; });
  uniqueMembers_(shots).forEach(function (m) { memberMap[m.userId] = m.name; });
  // 表示名を固定している人は、記録もKnownUsersも無くても一覧に載せる(だいちゃんが「みんなに見える」ように)
  Object.keys(DISPLAY_NAME_OVERRIDES).forEach(function (uid) { if (!isHiddenUser_(uid)) memberMap[uid] = DISPLAY_NAME_OVERRIDES[uid]; });
  if (!memberMap[requesterId]) memberMap[requesterId] = '自分';

  // 以前はメンバー1人ごとにトロフィー・目標シートを読み直し(人数×2回のシート読み込み)、
  // さらに全記録を1人あたり7回走査していて一覧表示に10秒前後かかっていた。
  // 各シートは1回だけ読んでユーザー別に振り分け、全記録も1回の走査でまとめる。
  var validTrophy = {}; TROPHY_DEFS.forEach(function (d) { validTrophy[d.id] = true; });
  var trophyCountBy = {};
  var trophyRows = getTrophyRows_();
  for (var t = 1; t < trophyRows.length; t++) {
    if (!trophyRows[t][0] || !validTrophy[String(trophyRows[t][1])]) continue;
    var tu = String(trophyRows[t][0]);
    trophyCountBy[tu] = (trophyCountBy[tu] || 0) + 1;
  }
  var goalBy = {};
  var goalRows = getSheet_(SHEET_GOALS).getDataRange().getValues();
  for (var g = 1; g < goalRows.length; g++) {
    goalBy[String(goalRows[g][0])] = {
      weeklyGoal: Number(goalRows[g][1]) || 0,
      public: goalRows[g][2] === true || goalRows[g][2] === 'TRUE'
    };
  }
  var today = dateOf_(new Date());
  var monday = weekKeyOf_(today);
  var acc = {}; // userId -> {total, days, bySpot(指定なしのみ・称号用), week(今週の本数)}
  shots.forEach(function (s) {
    var a = acc[s.userId] || (acc[s.userId] = { total: 0, days: {}, bySpot: {}, week: 0 });
    a.total += s.attempts; // 本数系は常に全記録(ライブ・マイスポット含む)を数える方針
    a.days[s.date] = true;
    if (s.date >= monday && s.date <= today) a.week += s.attempts;
    if (!s.situation) {
      var b = a.bySpot[s.spotId] || (a.bySpot[s.spotId] = { makes: 0, attempts: 0 });
      b.makes += s.makes; b.attempts += s.attempts;
    }
  });

  var levelMap = shownLevelMap_(); // 表示レベル(1回だけ読む)。ヘッダーの Lv.◯ と同じ値を一覧にも出す
  var ids = Object.keys(memberMap).filter(function (uid) { return uid.indexOf('proxy-') !== 0 && !isViewerHost_(uid) && !isHiddenUser_(uid); });
  var list = ids.map(function (uid) {
    var a = acc[uid] || { total: 0, days: {}, bySpot: {}, week: 0 };
    var goal = goalBy[uid] || { weeklyGoal: 0, public: false };
    var item = {
      userId: uid, name: memberMap[uid],
      trophyCount: trophyCountBy[uid] || 0, trophyTotal: TROPHY_DEFS.length,
      title: titleFromBySpot_(spots, a.bySpot),
      currentStreak: streakFromDays_(a.days),
      bestStreak: bestStreakFromDays_(a.days),
      level: getShownLevel_(uid, a.total, levelMap),
      totalAttempts: a.total,
      totalDays: Object.keys(a.days).length
    };
    // 自分自身は常に見える。他人は公開設定のときだけ達成率を含める
    if (uid === requesterId || goal.public) {
      item.goal = { weeklyGoal: goal.weeklyGoal, weekAttempts: a.week, public: goal.public };
    }
    return item;
  });
  list.sort(function (a, b) {
    if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
    return b.totalAttempts - a.totalAttempts; // 同数タイブレーク
  });
  return { licenses: list };
}

// ===== チーム共同ゴール(シュートフェス) ============================

// その月の「月末に収まる直近の月〜日」を自動計算する(手動で日付を書き換える必要をなくすため)。
// 月末日から直前の日曜まで遡り、そこから6日前を月曜とする。月をまたがないので、
// 月の途中でこの関数を呼んでも常にその月の最終週が返る。
// y年m月(1〜12)のフェス週 = その月の最終日曜で終わる月〜日
function festDateRangeFor_(y, m) { 
  // 2026年12月だけ特例: クリスマスで人が少なく保存エラーもあったため、年末12/31まで延長(2026-12-25決定)
  if (y === 2026 && m === 12) return { monday: '2026-12-21', sunday: '2026-12-31' };
  var lastDay = new Date(y, m, 0); // 翌月の0日目=その月の最終日(ローカル日付)
  var sunday = new Date(lastDay); sunday.setDate(sunday.getDate() - lastDay.getDay());
  var monday = new Date(sunday); monday.setDate(monday.getDate() - 6);
  return { monday: dateOf_(monday), sunday: dateOf_(sunday) };
} 
function festDoubleDay_() {
  // 倍チャンス/エクストラの日。通常はフェス週の日曜。2026年12月は期間を12/31まで延ばしたが倍は当初の日曜12/27のまま
  var range = festDateRange_();
  if (range.monday === '2026-12-21') return '2026-12-27';
  return range.sunday;
}
function festDateRange_() {
  var todayStr = dateOf_(new Date());
  return festDateRangeFor_(Number(todayStr.slice(0, 4)), Number(todayStr.slice(5, 7)));
}
// 次に来るフェス週(今日がフェス週より前なら今月の、過ぎていれば来月の)と、その月曜まであと何日か。
// フェス週以外の期間にも「次の山」が見えるようにする(2026-09: 告知が無く「この週フェスだったのか」という声があった)。
function nextFestInfo_(todayStr) {
  var y = Number(todayStr.slice(0, 4)), m = Number(todayStr.slice(5, 7));
  var range = festDateRangeFor_(y, m);
  if (todayStr > range.sunday) range = (m === 12) ? festDateRangeFor_(y + 1, 1) : festDateRangeFor_(y, m + 1);
  return { name: FEST_NAME, monday: range.monday, sunday: range.sunday, daysUntil: daysBetween_(todayStr, range.monday), tiers: FEST_TIERS };
}
// 'YYYY-MM-DD' 同士の日数差(to - from)。時刻・タイムゾーンの影響を受けないようUTCの暦日で数える
function daysBetween_(fromStr, toStr) {
  var f = fromStr.split('-'), t = toStr.split('-');
  return Math.round((Date.UTC(Number(t[0]), Number(t[1]) - 1, Number(t[2])) - Date.UTC(Number(f[0]), Number(f[1]) - 1, Number(f[2]))) / 86400000);
}
// LINE文面用の短い日付 '10/19(月)'
function fmtMd_(dateStr) {
  var p = dateStr.split('-');
  var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return Number(p[1]) + '/' + Number(p[2]) + '(' + ['日', '月', '火', '水', '木', '金', '土'][d.getDay()] + ')';
}

// 対象週の合計本数。個人の週目標と同じ方針で、スポット・シチュエーションを問わず全記録を数える
// (上限は設けない。誰かの頑張りがそのまま無駄なく積み上がる設計にするため)。
// 日曜だけは「3段階目が未達のまま迎えた場合」倍率を掛けて底上げする。
function festTotals_(shots) {
  var range = festDateRange_();
  var total = 0;
  var byUser = {}; // 個人の貢献表示用
  var sundayRaw = 0;
  shots.forEach(function (s) {
    if (s.date < range.monday || s.date > range.sunday) return;
    total += s.attempts;
    byUser[s.userId] = (byUser[s.userId] || 0) + s.attempts;
    if (s.date === festDoubleDay_()) sundayRaw += s.attempts;
  });
  var tier3Value = FEST_TIERS[FEST_TIERS.length - 1];
  // 日曜のルールは「土曜までの合計」だけで決める(日曜の途中で倍が付いたり消えたり、エクストラが突然開いたりしないように)。
  //   土曜までに3段階目クリア            → エクストラミッション(倍なし)
  //   土曜までに FEST_DOUBLE_IF_BELOW 未満 → 倍チャンス(FEST_TRIPLE_IF_BELOW 未満なら3倍、それ以外は2倍。festSundayMultiplierFor_)
  //   その間                              → 通常(倍なし)
  var monToSat = total - sundayRaw;
  var extraMode = monToSat >= tier3Value;
  var multiplier = extraMode ? 1 : festSundayMultiplierFor_(monToSat);
  var doubleDay = multiplier > 1;
  var displayTotal = total;
  var multiplierApplied = false;
  if (doubleDay) {
    var todayStr = dateOf_(new Date());
    // 日曜以降(月曜になっても)、倍チャンス込みの結果を維持する。
    // 週が終わった後もアプリにフェスカードを残す運用があるため、月曜に生本数へ後退して
    // 「日曜に達成したはずなのに未達に見える」という矛盾が起きないようにする
    if (todayStr >= festDoubleDay_()) {
      displayTotal = monToSat + sundayRaw * multiplier;
      multiplierApplied = sundayRaw > 0;
    }
  }
  return { range: range, rawTotal: total, displayTotal: displayTotal, multiplierApplied: multiplierApplied, byUser: byUser,
           monToSat: monToSat, sundayRaw: sundayRaw, extraMode: extraMode, doubleDay: doubleDay, multiplier: multiplier };
}

function festTierReached_(displayTotal) {
  var reached = 0;
  FEST_TIERS.forEach(function (t) { if (displayTotal >= t) reached++; });
  return reached; // 0〜3
}

function festExtraParticipants_() {
  var range = festDateRange_();
  var rows = getSheet_(SHEET_FEST_PARTICIPANTS).getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    // 週キー('2026-09-21'等)はappendRowで書くとスプレッドシートが日付型に自動変換することがある
    // (Shotsシートのdate列と同じ現象)。String()のままだと "Mon Sep 21 2026 ..." になり一致しないため、
    // 日付型でも文字列でも同じ書式で比べる
    if (dateCell_(rows[i][0]) === range.monday) out.push({ userId: String(rows[i][1]), name: String(rows[i][2]) });
  }
  return out;
}

// フェスの状態をまとめて返す(記録タブ・チームタブでの表示、日曜の分岐判定に使う)
function getFestStatus_(userId, shots) {
  if (!FEST_ENABLED) return { enabled: false };
  var range = festDateRange_();
  var todayStr = dateOf_(new Date());
  // 今月のフェス週(月末に収まる直近の月〜日)がまだ来ていない間はカード自体を出さない。
  // 週が終わった後は、月が変わってfestDateRange_の計算結果が来月分に切り替わるまで
  // (=todayStrがそちらのmondayより前になるまで)、この条件を満たし続けるので結果が表示され続ける
  // 開催前はカードの本体は出さないが、次のフェスまでのカウントダウン(next)だけは返す
  if (todayStr < range.monday) return { enabled: false, next: nextFestInfo_(todayStr) };
  var t = festTotals_(shots || getShots_());
  var tierReached = festTierReached_(t.displayTotal);
  var tier3Value = FEST_TIERS[FEST_TIERS.length - 1];
  var isSunday = todayStr === festDoubleDay_();
  var isOver = todayStr > range.sunday;
  var mode = 'normal';
  var extra = null;
  // エクストラ/倍チャンスは festTotals_ が「土曜までの合計」で決めている。
  // (以前は2倍込みの表示本数で判定していたため、倍チャンスで3000本に届いた瞬間にエクストラが開き、
  //  参加表明はできるのに達成判定が無い、という状態になっていた=2026-08の不具合)
  if ((isSunday || isOver) && t.extraMode) {
    if (isSunday) mode = 'extra'; // 参加表明できるのは日曜だけ。月曜以降は結果表示のみ
    var participants = festExtraParticipants_();
    var target = participants.length * FEST_EXTRA_PER_PERSON;
    extra = {
      participants: participants.length,
      perPerson: FEST_EXTRA_PER_PERSON,
      target: target,                 // 参加表明した人数 × 100本 を、日曜1日でチーム全員の合計で打つ
      progress: t.sundayRaw,          // 日曜に打った本数(全員分)
      achieved: participants.length > 0 && t.sundayRaw >= target,
      joined: userId ? participants.some(function (p) { return p.userId === userId; }) : false
    };
  } else if (isSunday && t.doubleDay) {
    mode = 'double'; // 誰かが記録する前から「今日は倍」と分かるように、日曜分が0本でも倍チャンスの日なら出す
  }
  return {
    enabled: true, name: FEST_NAME, range: range, isSunday: isSunday, isOver: isOver,
    tiers: FEST_TIERS, tierReached: tierReached,
    rawTotal: t.rawTotal, displayTotal: t.displayTotal, multiplierApplied: t.multiplierApplied, multiplier: t.multiplier,
    myContribution: userId ? (t.byUser[userId] || 0) : 0,
    mode: mode, extra: extra,
    next: isOver ? nextFestInfo_(todayStr) : null // 終了後の結果表示の間も「次回は◯/◯〜」が見えるように
  };
}

function actionGetFestStatus_(body) {
  var userId = String(body.userId || '');
  return getFestStatus_(userId, getShots_());
}

function actionFestParticipate_(body) {
  var userId = String(body.userId || '');
  var displayName = displayNameFor_(userId, String(body.displayName || '名無し').trim());
  if (!userId) throw new Error('userId が空です');
  // 閲覧専用ホストは記録しないため、参加表明でエクストラ目標(+100本/人)だけ増えてしまうのを防ぐ
  if (isViewerHost_(userId)) return getFestStatus_(userId, getShots_());
  var status = getFestStatus_(userId, getShots_());
  if (!status.enabled || status.mode !== 'extra') throw new Error('エクストラミッションは今は開催されていません');
  if (!status.extra.joined) {
    getSheet_(SHEET_FEST_PARTICIPANTS).appendRow([festDateRange_().monday, userId, displayName, new Date().toISOString()]);
  }
  return getFestStatus_(userId, getShots_());
}

// 記録保存直後に呼ぶ。今回の保存でチームの表示本数が段階を新たに超えたら、その段階番号(1〜3)を返す(超えていなければnull)。
// 3段階目を超えた瞬間だけLINE通知も送る(1・2段階目はアプリ内表示のみ、通数節約のため)。
function checkFestTierCrossing_(shotsBefore, shotsAfter) {
  if (!FEST_ENABLED) return null;
  var before = festTierReached_(festTotals_(shotsBefore).displayTotal);
  var after = festTierReached_(festTotals_(shotsAfter).displayTotal);
  if (after <= before) return null;
  if (after >= FEST_TIERS.length) {
    try {
      var status = getFestStatus_(null, shotsAfter);
      var memberMap = {};
      getKnownUsers_().forEach(function (m) { memberMap[m.userId] = m.name; });
      uniqueMembers_(shotsAfter).forEach(function (m) { memberMap[m.userId] = m.name; });
      var text = appMsg_('🎉 ' + FEST_NAME + '、目標の' + FEST_TIERS[FEST_TIERS.length - 1] + '本を達成しました！\n'
        + '日曜日は特別なエクストラミッションが解禁されます。お楽しみに🔥');
      pushLineMessageBatch_(broadcastTargets_(memberMap, null), text);
    } catch (e) { /* 通知失敗でも保存処理は成功扱い */ }
  }
  return after; // 1, 2, 3
}

// ===== 集計ロジック(使い回し用) ==================================

// ---- ライブシューティング解放判定 ----
// そのスポットの「今月のスポットシューティング(シチュエーション指定なし)」で、
// 直近30本(記録単位で30本以上になる最小の末尾)の確率が50%以上になった瞬間に解放。
// 一度達成すればその月の間は解放が維持され、月が変わると再ロックされる。
// ever(過去に一度でも達成したことがあるか)は、初達成までUIに存在自体を見せない隠し要素判定に使う。
var LIVE_UNLOCK_ATTEMPTS = 30;
var LIVE_UNLOCK_RATE = 0.5;
// この日付より前の記録は解放判定に使わない。
// 機能公開前の過去データで達成済み扱いになると「初解放」の演出と隠し要素性が失われるため
// (2026-08-10以降の実データで誰も即解放されないことは確認済み)
var LIVE_FEATURE_START_DATE = '2026-08-10';

// 期間内の記録(時系列)を1件ずつ進めながら、その時点の直近30本が50%以上になった瞬間があったか
function liveCheckPeriod_(recs) {
  for (var i = 0; i < recs.length; i++) {
    var a = 0, m = 0;
    for (var j = i; j >= 0; j--) {
      a += recs[j].attempts; m += recs[j].makes;
      if (a >= LIVE_UNLOCK_ATTEMPTS) break;
    }
    if (a >= LIVE_UNLOCK_ATTEMPTS && m / a >= LIVE_UNLOCK_RATE) return true;
  }
  return false;
}

// spotId -> {unlocked, ever, periodAttempts, windowMakes, windowAttempts, windowPct}
// spots: ライブ解放の対象をスリーポイント7スポット(共通スコープのみ)に絞るために必要
function computeLiveStatus_(shots, userId, spots) {
  var liveEligibleIds = {};
  (spots || []).forEach(function (sp) {
    if (sp.scope !== 'personal' && THREE_POINT_NAMES.indexOf(sp.name) !== -1) liveEligibleIds[sp.id] = true;
  });
  var thisMonth = currentYm_();
  var bySpotMonth = {};
  shots.forEach(function (s) {
    if (s.userId !== userId) return;
    if (s.situation) return; // 解放判定はスポットシューティング(指定なし)のみで数える
    if (!liveEligibleIds[s.spotId]) return; // ライブシューティングはスリーポイント7スポットのみが対象
    if (s.date < LIVE_FEATURE_START_DATE) return; // 機能公開前の記録は判定対象外
    var spotMap = bySpotMonth[s.spotId] || (bySpotMonth[s.spotId] = {});
    (spotMap[s.ym] || (spotMap[s.ym] = [])).push(s);
  });
  var out = {};
  Object.keys(bySpotMonth).forEach(function (spotId) {
    var months = bySpotMonth[spotId];
    var ever = false, unlocked = false, periodAttempts = 0, windowMakes = 0, windowAttempts = 0;
    Object.keys(months).forEach(function (ym) {
      var recs = months[ym];
      recs.sort(function (a, b) { return a.ts < b.ts ? -1 : 1; }); // 記録した順
      var hit = liveCheckPeriod_(recs);
      if (hit) ever = true;
      if (ym === thisMonth) {
        unlocked = hit;
        recs.forEach(function (r) { periodAttempts += r.attempts; });
        var a = 0, m = 0;
        for (var j = recs.length - 1; j >= 0; j--) {
          a += recs[j].attempts; m += recs[j].makes;
          if (a >= LIVE_UNLOCK_ATTEMPTS) break;
        }
        windowAttempts = a; windowMakes = m;
      }
    });
    out[spotId] = {
      unlocked: unlocked, ever: ever, periodAttempts: periodAttempts,
      windowMakes: windowMakes, windowAttempts: windowAttempts,
      windowPct: pct_(windowMakes, windowAttempts)
    };
  });
  return out;
}

// そのスポットのライブシューティングを「そのユーザーが生まれて初めて」解放した瞬間に、
// ホスト以外の全員へ通知する(スポット名は伏せない。トロフィーと違い、これは早いもの勝ちの要素ではないため)。
// ホスト自身の解放は検証や代理記録の動作確認で頻発しがちなためノイズになるので通知しない。
function notifyNewLiveUnlocks_(userId, displayName, shotsBefore, shotsAfter, spots) {
  if (isHost_(userId)) return;
  if (NOTIFY_LIVE_UNLOCK_PAUSED) return; // フェス期間中は通数節約のためいったん停止
  try {
    var before = computeLiveStatus_(shotsBefore, userId, spots);
    var after = computeLiveStatus_(shotsAfter, userId, spots);
    var spotName = {}; spots.forEach(function (sp) { spotName[sp.id] = sp.name; });
    var newSpotNames = [];
    Object.keys(after).forEach(function (spotId) {
      var wasEver = !!(before[spotId] && before[spotId].ever);
      if (after[spotId].ever && !wasEver) newSpotNames.push(spotName[spotId] || '?');
    });
    if (!newSpotNames.length) return;
    var memberMap = {};
    getKnownUsers_().forEach(function (m) { memberMap[m.userId] = m.name; });
    uniqueMembers_(shotsAfter).forEach(function (m) { memberMap[m.userId] = m.name; });
    var text = appMsg_('🔥 ' + displayName + 'さんが「' + newSpotNames.join('・') + '」のライブシューティングを解放しました！');
    pushLineMessageBatch_(broadcastTargets_(memberMap, userId), text);
  } catch (e) { /* 通知失敗でも保存処理は成功扱い */ }
}

function computeMyStats_(spots, shots, userId, granularity, period) {
  // granularity: 'month'(既定) | 'week' | 'day'。period が空/nullなら全期間。
  // week指定時は period(任意の日付)が属する週の月曜日キーに正規化して比較する。
  var targetKey = null;
  if (period) {
    targetKey = granularity === 'week' ? weekKeyOf_(period) : period;
  }
  var bySpot = {};
  var bySituation = {};
  var bySitSpot = {}; // シチュエーション -> スポットID -> {makes,attempts}(シチュエーション別カードのスポット内訳用)
  var perSpotSit = {}; // マイスポットのカスタムシチュエーション用: スポットID -> シチュエーション名 -> {makes,attempts}
  var scopeOfSpot = {}; spots.forEach(function (sp) { scopeOfSpot[sp.id] = sp.scope; });
  var hasLive = false; // 期間に関係なく、ライブ記録を一度でも持っているか(推移タブのライブ切替の表示判定用)
  shots.forEach(function (s) {
    if (userId && s.userId !== userId) return; // userId空文字はチーム合算(全員分を含める)
    // マイスポットのカスタムシチュエーション記録: ライブ(共通3PTの実戦形式)ではないので
    // シチュエーション別カードには混ぜず、スポット自体の合計とスポット内の内訳に数える。
    // spotsに無いスポットのシチュエーション記録(チーム合算時の他人のマイスポット等)もライブ扱いしない
    var spotScope = scopeOfSpot[s.spotId];
    var isPersonalSit = !!s.situation && (!spotScope || spotScope === 'personal');
    if (s.situation && !isPersonalSit) hasLive = true; // ライブ記録の有無は期間フィルタに関係なく判定する
    if (targetKey) {
      var key = granularity === 'day' ? s.date : granularity === 'week' ? weekKeyOf_(s.date) : s.ym;
      if (key !== targetKey) return;
    }
    if (isPersonalSit) {
      var pb = bySpot[s.spotId] || (bySpot[s.spotId] = { makes: 0, attempts: 0 });
      pb.makes += s.makes; pb.attempts += s.attempts;
      var psMap = perSpotSit[s.spotId] || (perSpotSit[s.spotId] = {});
      var psb = psMap[s.situation] || (psMap[s.situation] = { makes: 0, attempts: 0 });
      psb.makes += s.makes; psb.attempts += s.attempts;
      return;
    }
    var sitKey = s.situation || '';
    var sb = bySituation[sitKey] || (bySituation[sitKey] = { makes: 0, attempts: 0 });
    sb.makes += s.makes; sb.attempts += s.attempts;
    // スポット別・合計の確率はスポットシューティング(指定なし)のみで計算する。
    // ライブ分は上のシチュエーション別内訳と、シチュエーション×スポットの内訳にだけ入る(難易度が違う確率を混ぜない)
    if (s.situation) {
      var ssMap = bySitSpot[sitKey] || (bySitSpot[sitKey] = {});
      var ssb = ssMap[s.spotId] || (ssMap[s.spotId] = { makes: 0, attempts: 0 });
      ssb.makes += s.makes; ssb.attempts += s.attempts;
      return;
    }
    var b = bySpot[s.spotId] || (bySpot[s.spotId] = { makes: 0, attempts: 0 });
    b.makes += s.makes; b.attempts += s.attempts;
  });
  var liveMap = computeLiveStatus_(shots, userId, spots);
  var noLive = { unlocked: false, ever: false, periodAttempts: 0, windowMakes: 0, windowAttempts: 0, windowPct: 0 };
  var stats = spots.map(function (sp) {
    var b = bySpot[sp.id] || { makes: 0, attempts: 0 };
    // マイスポットはシチュエーションごとの内訳も付ける。ボタン設定の並び順を優先し、
    // ボタンから外した後も記録が残っているシチュエーションは末尾に足す(数字が見えなくならないように)
    var sitStats = null;
    if (sp.scope === 'personal') {
      var rec = perSpotSit[sp.id] || {};
      var names = (sp.situations || []).slice();
      Object.keys(rec).forEach(function (n) { if (names.indexOf(n) === -1) names.push(n); });
      if (names.length) {
        sitStats = names.map(function (n) {
          var v = rec[n] || { makes: 0, attempts: 0 };
          return { name: n, makes: v.makes, attempts: v.attempts, pct: pct_(v.makes, v.attempts) };
        });
      }
    }
    return { spotId: sp.id, name: sp.name, scope: sp.scope, makes: b.makes, attempts: b.attempts, pct: pct_(b.makes, b.attempts), live: liveMap[sp.id] || noLive, situations: sitStats };
  });
  var tot = stats.reduce(function (a, s) { a.makes += s.makes; a.attempts += s.attempts; return a; }, { makes: 0, attempts: 0 });
  // シチュエーション別の内訳(記録に使われたものだけ返す)。固定の並び順→その他(カスタム等)の順
  var sitOrder = ['', 'HO', 'チェック', 'ミート', 'ドリブル'];
  var threePointSpotsForLive = spots.filter(function (sp) { return sp.scope !== 'personal' && THREE_POINT_NAMES.indexOf(sp.name) !== -1; });
  var situations = Object.keys(bySituation)
    .sort(function (a, b2) {
      var ia = sitOrder.indexOf(a), ib = sitOrder.indexOf(b2);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(function (k) {
      var v = bySituation[k];
      // 「指定なし」(通常のスポットシューティング)はスポット別一覧が別途あるので、ここでは重複させない
      var bySpotOut = k ? threePointSpotsForLive.map(function (sp) {
        var b = (bySitSpot[k] && bySitSpot[k][sp.id]) || { makes: 0, attempts: 0 };
        return { spotId: sp.id, name: sp.name, makes: b.makes, attempts: b.attempts, pct: pct_(b.makes, b.attempts) };
      }) : null;
      return { key: k, name: k || '指定なし', makes: v.makes, attempts: v.attempts, pct: pct_(v.makes, v.attempts), bySpot: bySpotOut };
    });
  return {
    granularity: granularity, period: period, spots: stats, situations: situations, hasLiveRecords: hasLive,
    weekAttempts: weekAttemptsOf_(shots, userId), // 週目標メーター用。期間フィルタに関係なく常に「今週」の実数
    total: { makes: tot.makes, attempts: tot.attempts, pct: pct_(tot.makes, tot.attempts) }
  };
}

function computeHistory_(spots, shots, userId, limit) {
  var spotName = {}; spots.forEach(function (s) { spotName[s.id] = s.name; });
  var mine = shots.filter(function (s) { return s.userId === userId; });
  mine.sort(function (a, b) { return a.ts < b.ts ? 1 : -1; }); // 新しい順
  return mine.slice(0, limit).map(function (s) {
    return { id: s.id, date: s.date, ym: s.ym, spotId: s.spotId, spot: spotName[s.spotId] || '(削除済)', makes: s.makes, attempts: s.attempts, pct: pct_(s.makes, s.attempts), situation: s.situation || '' };
  });
}

// 連続練習日数: 今日から(今日まだ記録していなければ昨日から)さかのぼり、記録のある日が何日続いているか
function streakFromDays_(days) {
  var cur = new Date();
  if (!days[dateOf_(cur)]) cur.setDate(cur.getDate() - 1); // 今日まだ打っていなくても昨日までの連続は生きている
  var streak = 0;
  while (days[dateOf_(cur)]) { streak++; cur.setDate(cur.getDate() - 1); }
  return streak;
}
function computeStreak_(shots, userId) {
  var days = {};
  shots.forEach(function (s) { if (s.userId === userId) days[s.date] = true; });
  return streakFromDays_(days);
}

// 週連続: 月〜日の間に1回でも記録した週が、今週(まだ無ければ先週)から遡って何週続いているか。
// 今週まだ記録がなくても先週までの連続は生きている(日の連続記録と同じ考え方)。
function computeWeekStreak_(shots, userId) {
  var weeks = {};
  shots.forEach(function (s) { if (s.userId === userId) weeks[weekKeyOf_(s.date)] = true; });
  var cur = weekKeyOf_(dateOf_(new Date()));
  if (!weeks[cur]) cur = shiftWeek_(cur, -1);
  var streak = 0;
  while (weeks[cur]) { streak++; cur = shiftWeek_(cur, -1); }
  return streak;
}
function shiftWeek_(mondayStr, n) {
  var parts = mondayStr.split('-');
  var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + 7 * n);
  return dateOf_(d);
}

// 記録が存在する全ユーザーの一覧(ホストの代理記録の対象選択に使用)
function uniqueMembers_(shots) {
  var map = {}; var order = [];
  shots.forEach(function (s) {
    if (isViewerHost_(s.userId)) return; // 閲覧専用ホストは選手一覧に含めない
    if (!(s.userId in map)) order.push(s.userId);
    map[s.userId] = s.displayName;
  });
  return order.map(function (uid) { return { userId: uid, name: map[uid] }; });
}

function spotStatOf_(u, spotId) {
  if (!spotId) return { makes: u.total.makes, attempts: u.total.attempts, pct: u.total.pct };
  for (var i = 0; i < u.spots.length; i++) {
    if (u.spots[i].spotId === spotId) return u.spots[i];
  }
  return { makes: 0, attempts: 0, pct: 0 };
}
function pctOf_(u, spotId) { return spotId ? spotStatOf_(u, spotId).pct : u.total.pct; }
function attemptsOf_(u, spotId) { return spotId ? spotStatOf_(u, spotId).attempts : u.total.attempts; }

// 非ホスト向け: 「自分の順位」と「1位の人」だけを返す(他の人の細かい順位は見せない)
function rankSummary_(rankedList, userId, extraFn) {
  var mine = null;
  for (var i = 0; i < rankedList.length; i++) {
    if (rankedList[i].userId === userId) {
      var extra = extraFn(rankedList[i]);
      mine = { rank: i + 1, total: rankedList.length };
      for (var k in extra) mine[k] = extra[k];
      break;
    }
  }
  var top = null;
  if (rankedList.length) {
    var t = rankedList[0];
    var te = extraFn(t);
    top = { name: t.name };
    for (var k2 in te) top[k2] = te[k2];
  }
  return { mine: mine, top: top };
}

// ===== データ層 ==================================================

// viewerUserId: この人から見える範囲(共通 + 自分の個人スポット)に絞る。
// includeAllPersonal=true なら全員分の個人スポットも含める(ホストの集計・代理記録用)。
function getSpots_(viewerUserId, includeAllPersonal) {
  var rows = getSpotsRawRows_();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0]) continue;
    if (r[5] === false || r[5] === 'FALSE') continue; // active=false は除外
    var scope = r[7] ? String(r[7]) : 'shared';
    var ownerId = r[8] ? String(r[8]) : '';
    if (scope === 'personal' && !includeAllPersonal) {
      if (!viewerUserId || ownerId !== viewerUserId) continue; // 他人の個人スポットは見せない
    }
    out.push({ id: String(r[0]), name: String(r[1]), x: Number(r[2]), y: Number(r[3]), order: Number(r[4]), scope: scope, ownerId: ownerId,
      situations: sanitizeSituations_(r[9]) }); // マイスポットのカスタムシチュエーションボタン(無ければ空配列)
  }
  out.sort(function (a, b) { return a.order - b.order; });
  return out;
}

// Spotsシートの生データをキャッシュから取得(なければ読み込んでキャッシュに保存)。
// 全ユーザー共通のキャッシュ1本で済むよう、フィルタ前の生の行データをそのまま保存する。
function getSpotsRawRows_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get(SPOTS_CACHE_KEY);
  if (cached) {
    try { return JSON.parse(cached); } catch (e) { /* 壊れていたら読み直す */ }
  }
  var sh = getSheet_(SHEET_SPOTS);
  var rows = sh.getDataRange().getValues();
  try { cache.put(SPOTS_CACHE_KEY, JSON.stringify(rows), SPOTS_CACHE_TTL_SEC); } catch (e) { /* サイズ超過などは無視して読み込みは継続 */ }
  return rows;
}

// スポットの追加・編集・削除の直後に呼び、古いキャッシュを消して次回すぐ最新化されるようにする
function invalidateSpotsCache_() {
  CacheService.getScriptCache().remove(SPOTS_CACHE_KEY);
}

// liveBySit(シチュエーション×スポットの内訳)から、表示用の完成形を組み立てる。
// 「全体」の確率(後方互換・ライブ全体カード用)と、シチュエーションごとのスポット別内訳の両方を返す。
function liveSummaryOf_(liveBySit, allSpots) {
  var threePointSpots = allSpots.filter(function (sp) { return sp.scope !== 'personal' && THREE_POINT_NAMES.indexOf(sp.name) !== -1; });
  var totalM = 0, totalA = 0;
  var bySituation = Object.keys(liveBySit || {}).map(function (sit) {
    var s = liveBySit[sit];
    totalM += s.makes; totalA += s.attempts;
    var bySpot = threePointSpots.map(function (sp) {
      var b = s.bySpot[sp.id] || { makes: 0, attempts: 0 };
      return { spotId: sp.id, name: sp.name, makes: b.makes, attempts: b.attempts, pct: pct_(b.makes, b.attempts) };
    });
    return { situation: sit, makes: s.makes, attempts: s.attempts, pct: pct_(s.makes, s.attempts), bySpot: bySpot };
  }).sort(function (a, b) { return b.attempts - a.attempts; });
  return { makes: totalM, attempts: totalA, pct: pct_(totalM, totalA), bySituation: bySituation };
}

// チーム統計用の重い集計(全ユーザー×全スポットの内訳・スリーポイント合計)をym単位で短時間キャッシュする。
// spotId(スポット別確率の絞り込み)は軽い処理なのでキャッシュ対象に含めず、呼び出し側でその都度計算する。
function getTeamAggregate_(ym) {
  var cache = CacheService.getScriptCache();
  var key = TEAMAGG_CACHE_PREFIX + (ym || 'all');
  var cached = cache.get(key);
  if (cached) {
    try { return JSON.parse(cached); } catch (e) { /* 壊れていたら読み直す */ }
  }

  var allSpots = getSpots_(null, true); // 共通+全員の個人スポット
  var scopeOf = {}; allSpots.forEach(function (sp) { scopeOf[sp.id] = sp.scope; });
  var shots = getShots_();
  var byUser = {}; // userId -> {name, spots:{spotId:{m,a}}, total}
  shots.forEach(function (s) {
    if (ym && s.ym !== ym) return;
    if (isViewerHost_(s.userId)) return; // 閲覧専用ホストの記録(通常は無い)はランキングに出さない
    var u = byUser[s.userId] || (byUser[s.userId] = { userId: s.userId, name: s.displayName, spots: {}, tm: 0, ta: 0, taAll: 0, liveBySit: {} });
    u.name = s.displayName || u.name; // 最新表示名で上書き
    u.taAll += s.attempts; // 本数ランキング用: 個人スポット分もライブ分もすべて合算する(打った本数は打った本数)
    // スポットの確率集計はスポットシューティング(シチュエーション指定なし)のみ。
    // ライブは難易度が高く、混ぜると確率が下がって「確率を守るためにライブを打たない」動機になってしまうため、
    // スポットとは混ぜずライブ専用の確率として別枠で集計する。
    // シチュエーション×スポットで内訳を持たせ、ランキング(シチュエーション単位)と
    // 個人の内訳表示(スポット単位)の両方をこの1回の集計から作れるようにする。
    // ただしマイスポットのカスタムシチュエーション記録は「本人専用の練習バリエーション」であり
    // ライブ(共通3PTの実戦形式)ではないので、liveには入れずスポット自体の合計に数える
    if (s.situation && scopeOf[s.spotId] !== 'personal') {
      var sitMap = u.liveBySit[s.situation] || (u.liveBySit[s.situation] = { makes: 0, attempts: 0, bySpot: {} });
      sitMap.makes += s.makes; sitMap.attempts += s.attempts;
      var spotBucket = sitMap.bySpot[s.spotId] || (sitMap.bySpot[s.spotId] = { makes: 0, attempts: 0 });
      spotBucket.makes += s.makes; spotBucket.attempts += s.attempts;
      return;
    }
    var b = u.spots[s.spotId] || (u.spots[s.spotId] = { makes: 0, attempts: 0 });
    b.makes += s.makes; b.attempts += s.attempts;
    // 確率系ランキング(総合確率など)には個人スポットを含めない(他の人と比較できないため)
    if (scopeOf[s.spotId] !== 'personal') { u.tm += s.makes; u.ta += s.attempts; }
  });
  var threePointSpotIds = allSpots.filter(function (sp) { return sp.scope !== 'personal' && THREE_POINT_NAMES.indexOf(sp.name) !== -1; })
    .map(function (sp) { return sp.id; });

  var allUsers = Object.keys(byUser).map(function (uid) {
    var u = byUser[uid];
    var spotStats = allSpots.map(function (sp) {
      var b = u.spots[sp.id] || { makes: 0, attempts: 0 };
      return { spotId: sp.id, makes: b.makes, attempts: b.attempts, pct: pct_(b.makes, b.attempts) };
    });
    var tpm = 0, tpa = 0;
    threePointSpotIds.forEach(function (sid) {
      var b = u.spots[sid] || { makes: 0, attempts: 0 };
      tpm += b.makes; tpa += b.attempts;
    });
    return {
      userId: u.userId, name: u.name, spots: spotStats, totalAttemptsAll: u.taAll,
      total: { makes: u.tm, attempts: u.ta, pct: pct_(u.tm, u.ta) },
      threePoint: { makes: tpm, attempts: tpa, pct: pct_(tpm, tpa) },
      live: liveSummaryOf_(u.liveBySit, allSpots)
    };
  });

  var result = { allSpots: allSpots, allUsers: allUsers };
  try { cache.put(key, JSON.stringify(result), TEAMAGG_CACHE_TTL_SEC); } catch (e) { /* サイズ超過などは無視(キャッシュなしで動作継続) */ }
  return result;
}

function getShots_() {
  return shotsFromRows_(getShotsRawRows_());
}
// 正規化済みの行データ(getShotsRawRows_ / normalizeShotRows_ の戻り値)を記録オブジェクトの配列にする
function shotsFromRows_(rows) {
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0]) continue;
    if (isHiddenUser_(r[4])) continue; // 退部した人の記録は、シートには残したまま、集計・ランキング・チーム合計から外す
    out.push({
      // getShotsRawRows_ が返す行は ts/ym/date を既に正規化済みの文字列にしているので String() で十分
      id: String(r[0]), ts: String(r[1]), ym: String(r[2]), date: String(r[3]),
      userId: String(r[4]), displayName: displayNameFor_(r[4], String(r[5])), spotId: String(r[6]),
      makes: Number(r[7]) || 0, attempts: Number(r[8]) || 0,
      // situation列(10列目)は後から追加されたため、古い行には存在しない('' = 指定なし)
      situation: r[9] != null ? String(r[9]) : ''
    });
  }
  return out;
}

// Shotsシートの生データをキャッシュから取得(なければ読み込んでキャッシュに保存)。
// キャッシュはJSON化するため、保存前にDate型のセル(ts/ym/date列)を正しい文字列形式へ正規化しておく
// (そうしないとキャッシュ経由で読んだときに元がDate型だったかどうかの区別が失われてしまうため)。
function getShotsRawRows_() {
  var cache = CacheService.getScriptCache();
  var meta = cache.get(SHOTS_CACHE_KEY); // 分割数を控えたメタキー
  if (meta) {
    var n = Math.min(Number(meta) || 0, SHOTS_CACHE_MAX_CHUNKS);
    if (n > 0) {
      var keys = [];
      for (var k = 0; k < n; k++) keys.push(SHOTS_CACHE_KEY + '_' + k);
      var parts = cache.getAll(keys);
      var joined = '';
      var complete = true;
      for (var j = 0; j < n; j++) {
        var p = parts[SHOTS_CACHE_KEY + '_' + j];
        if (p == null) { complete = false; break; } // 一部だけ期限切れ等 → シートから読み直す
        joined += p;
      }
      if (complete) {
        try { return JSON.parse(joined); } catch (e) { /* 壊れていたら読み直す */ }
      }
    }
  }
  var normalized = normalizeShotRows_(getSheet_(SHEET_SHOTS).getDataRange().getValues());
  putShotsCache_(normalized);
  return normalized;
}

// シートから読んだ生の行を、キャッシュに入れられる形(Date型のセルを文字列化)にする。元の配列は変更しない
function normalizeShotRows_(rows) {
  return rows.map(function (r, idx) {
    if (idx === 0) return r; // ヘッダ行はそのまま
    var copy = r.slice();
    copy[1] = textCell_(r[1]);
    copy[2] = ymCell_(r[2]);
    copy[3] = dateCell_(r[3]);
    return copy;
  });
}

// 正規化済みの全行をキャッシュに入れる。入れられなかった(大きすぎる・失敗)ときは古いキャッシュを必ず消す
// (書き込み直後に呼ぶので、失敗して古いキャッシュが残ると書き込み前のデータが読まれてしまうため)
function putShotsCache_(normalized) {
  try {
    var cache = CacheService.getScriptCache();
    var json = JSON.stringify(normalized);
    // 100KB制限はバイト数換算。日本語(1文字3バイト)混じりでも超えないよう1チャンク6万文字に抑える
    var CHUNK_CHARS = 60000;
    var count = Math.ceil(json.length / CHUNK_CHARS) || 1;
    if (count > SHOTS_CACHE_MAX_CHUNKS) { invalidateShotsCache_(); return false; }
    var payload = {};
    for (var c = 0; c < count; c++) payload[SHOTS_CACHE_KEY + '_' + c] = json.substr(c * CHUNK_CHARS, CHUNK_CHARS);
    cache.putAll(payload, SHOTS_CACHE_TTL_SEC);
    cache.put(SHOTS_CACHE_KEY, String(count), SHOTS_CACHE_TTL_SEC); // メタは最後に書く(揃った状態しか読ませない)
    return true;
  } catch (e) {
    try { invalidateShotsCache_(); } catch (e2) { /* 消せなくてもTTLで自然に切れる */ }
    return false;
  }
}

// Shotsシートへの書き込み(記録・編集・削除・表示名変更)はすべてこのロックの中で行う。
// 編集・削除は「行番号」で書くので、同時に別の削除が走って行がずれると別人の記録を上書き・削除してしまうため
function withShotsWriteLock_(fn) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(15000); }
  catch (le) { throw new Error('サーバーが混み合っています。少し待ってからもう一度お試しください'); }
  try { return fn(); } finally { lock.releaseLock(); }
}

// 記録の保存・更新・削除・表示名変更の直後に呼び、古いキャッシュを消して次回すぐ最新化されるようにする
function invalidateShotsCache_() {
  var keys = [SHOTS_CACHE_KEY];
  for (var i = 0; i < SHOTS_CACHE_MAX_CHUNKS; i++) keys.push(SHOTS_CACHE_KEY + '_' + i);
  CacheService.getScriptCache().removeAll(keys);
}

// スプレッドシートが "2026-07" のような文字列を日付型に自動変換してしまうことがあるため、
// 読み出し時に Date 型なら正しい書式へ戻す(保存済みの値がどちらの型でも安全に読める)。
function isDateCell_(v) { return Object.prototype.toString.call(v) === '[object Date]'; }
function textCell_(v) { return isDateCell_(v) ? v.toISOString() : String(v); }
function ymCell_(v)   { return isDateCell_(v) ? ymOf_(v)   : String(v); }
function dateCell_(v) { return isDateCell_(v) ? dateOf_(v) : String(v); }

function getSheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (name === SHEET_SPOTS) {
      sh.appendRow(['id', 'name', 'x', 'y', 'order', 'active', 'createdAt', 'scope', 'ownerId', 'situations']);
      DEFAULT_SPOTS.forEach(function (s, idx) {
        sh.appendRow([Utilities.getUuid(), s.name, s.x, s.y, idx, true, new Date().toISOString(), 'shared', '', '']);
      });
    } else if (name === SHEET_SHOTS) {
      sh.appendRow(['id', 'timestamp', 'ym', 'date', 'userId', 'displayName', 'spotId', 'makes', 'attempts', 'situation']);
    } else if (name === 'KnownUsers') {
      sh.appendRow(['userId', 'displayName', 'firstSeenAt']);
    } else if (name === SHEET_TROPHIES) {
      sh.appendRow(['userId', 'trophyId', 'earnedAt', 'displayName']);
    } else if (name === SHEET_GOALS) {
      sh.appendRow(['userId', 'weeklyGoal', 'public', 'updatedAt']);
    } else if (name === SHEET_FEST_PARTICIPANTS) {
      sh.appendRow(['weekKey', 'userId', 'displayName', 'joinedAt']);
    } else if (name === SHEET_LEVELS) {
      sh.appendRow(['userId', 'shownLevel', 'lastAdvancedDate', 'updatedAt']);
    } else if (name === SHEET_USAGE) {
      sh.appendRow(['receivedAt', 'kind', 'userId', 'sessionId', 'openedAt', 'fromCache', 'firstViewMs', 'freshMs', 'records', 'calls', 'appVersion']);
    }
  }
  return sh;
}

// ===== ユーティリティ ============================================

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function pct_(m, a) { return a > 0 ? Math.round((m / a) * 1000) / 10 : 0; } // 小数1桁の%

function currentYm_() { return ymOf_(new Date()); }

function ymOf_(d) {
  var tz = Session.getScriptTimeZone() || 'Asia/Tokyo';
  return Utilities.formatDate(d, tz, 'yyyy-MM');
}
function dateOf_(d) {
  var tz = Session.getScriptTimeZone() || 'Asia/Tokyo';
  return Utilities.formatDate(d, tz, 'yyyy-MM-dd');
}
// 'YYYY-MM-DD' の日付が属する週の月曜日を 'YYYY-MM-DD' で返す
function weekKeyOf_(dateStr) {
  var parts = dateStr.split('-');
  var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  var day = d.getDay(); // 0=日 .. 6=土
  var diffToMonday = (day === 0) ? -6 : (1 - day);
  d.setDate(d.getDate() + diffToMonday);
  var tz = Session.getScriptTimeZone() || 'Asia/Tokyo';
  return Utilities.formatDate(d, tz, 'yyyy-MM-dd');
}

function clampNum_(v, min, max, dflt) {
  var n = Number(v);
  if (isNaN(n)) return dflt;
  return Math.max(min, Math.min(max, n));
}

/** 手動実行用: シートを初期化(既定スポット投入)。メニューやエディタから一度実行してもよい。 */
function setup() {
  getSheet_(SHEET_SPOTS);
  getSheet_(SHEET_SHOTS);
  Logger.log('初期化完了');
}

// ===== 週間MVP自動投稿(個別チャットへ) ============================

// LINE Webhook: グループIDの記録に加えて、botに何かメッセージを送ったことがある人を
// 「KnownUsers」シートに記録する(アプリを一度も使っていなくても週間報告を送れるようにするため)。
function handleLineWebhook_(body) {
  try {
    (body.events || []).forEach(function (ev) {
      var src = ev.source || {};
      if (src.type === 'group' && src.groupId) {
        PropertiesService.getScriptProperties().setProperty('LINE_GROUP_ID', src.groupId);
      }
      if (src.userId) registerKnownUser_(src.userId);
    });
  } catch (err) { /* Webhookは常に200を返す */ }
  return json_({ ok: true });
}

// 送信対象として新しいuserIdを記録する(初回だけLINEのプロフィールAPIで表示名を取得する)
function registerKnownUser_(userId) {
  var sh = getSheet_('KnownUsers');
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === userId) return; // 登録済み
  }
  sh.appendRow([userId, fetchLineDisplayName_(userId) || '(名前未取得)', new Date().toISOString()]);
}

// 今月のLINE公式アカウントのメッセージ通数(上限・使用済み・残り)を問い合わせる。
// LINE Messaging APIの読み取り専用エンドポイントを叩くだけで、こちらから何かを送信するわけではない。
// 運営向けの情報(通数の残りは業務上の判断材料であり、選手が見る意味はない)なのでホスト限定にする。
function actionGetLineQuota_(body) {
  if (!isHost_(String(body.userId || ''))) throw new Error('この情報の閲覧はホストのみ可能です');
  var token = getLineToken_();
  if (!token) throw new Error('LINEチャネルアクセストークンが未設定です');
  var headers = { Authorization: 'Bearer ' + token };
  var limitRes = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/quota', { headers: headers, muteHttpExceptions: true });
  var usageRes = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/quota/consumption', { headers: headers, muteHttpExceptions: true });
  if (limitRes.getResponseCode() !== 200 || usageRes.getResponseCode() !== 200) {
    throw new Error('LINEへの問い合わせに失敗しました(' + limitRes.getResponseCode() + '/' + usageRes.getResponseCode() + ')');
  }
  var limitData = JSON.parse(limitRes.getContentText()); // { type: 'limited'|'none', value?: number }
  var usageData = JSON.parse(usageRes.getContentText()); // { totalUsage: number }
  var limit = limitData.type === 'limited' ? limitData.value : null; // 'none'は無制限プランなのでlimit自体が無い
  var used = usageData.totalUsage;
  return { limit: limit, used: used, remaining: (limit != null) ? Math.max(0, limit - used) : null };
}

function fetchLineDisplayName_(userId) {
  var token = getLineToken_();
  if (!token) return null;
  try {
    var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/profile/' + userId, {
      headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return null;
    return JSON.parse(res.getContentText()).displayName || null;
  } catch (e) { return null; }
}

// botにメッセージを送ったことがある人の一覧(アプリを使ったことがない人を含む)
function getKnownUsers_() {
  var sh = getSheet_('KnownUsers');
  var rows = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0]) continue;
    if (isViewerHost_(rows[i][0])) continue; // 閲覧専用ホストは一覧・配信の対象外
    if (isHiddenUser_(rows[i][0])) continue; // 退部した人も一覧・配信の対象外
    out.push({ userId: String(rows[i][0]), name: displayNameFor_(rows[i][0], String(rows[i][1])) });
  }
  return out;
}

/** 手動実行用: 毎週日曜20時台に weeklyMvpPost を自動実行するトリガーを設定する(一度だけ実行) */
function setupWeeklyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'weeklyMvpPost') ScriptApp.deleteTrigger(t);
  });
  // atHour+nearMinuteで21:45に近い時刻を狙う(GASの時刻トリガーは分単位の完全な指定はできないため、目安)
  ScriptApp.newTrigger('weeklyMvpPost').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(21).nearMinute(45).create();
  Logger.log('毎週日曜21:45頃の自動投稿トリガーを設定しました');
}

// その月が今月かどうかに関わらず、指定した日付がその月の最終日かどうかを判定する。
// festDateRange_の「今月の最終日を求める」計算と同じ考え方(翌月の0日目=今月の最終日)を使い回す
function isLastDayOfMonth_(dateStr) {
  var y = Number(dateStr.slice(0, 4)), m = Number(dateStr.slice(5, 7));
  var lastDay = new Date(y, m, 0);
  return dateStr === dateOf_(lastDay);
}

function computeMonthlyRanking_(shots, ym) {
  var byUser = {};
  var teamTotal = 0;
  shots.forEach(function (s) {
    if (s.ym !== ym) return;
    var u = byUser[s.userId] || (byUser[s.userId] = { name: s.displayName, attempts: 0 });
    u.name = s.displayName || u.name;
    u.attempts += s.attempts;
    teamTotal += s.attempts;
  });
  var ranked = Object.keys(byUser).map(function (uid) { return { userId: uid, name: byUser[uid].name, attempts: byUser[uid].attempts }; })
    .sort(function (a, b) { return b.attempts - a.attempts; });
  return { ym: ym, ranked: ranked, teamTotal: teamTotal };
}

/** 毎日21:50頃のトリガーから呼ぶ想定。月末以外は何もしない(自己ガード)。
 * 週間DM(日曜21:45)と5分ずらしてあるので、月末が日曜と重なっても連続で2通届くだけで同時にはならない。
 * 月末の日に、その月の本数ランキング(5位まで)を個別メッセージで送る。
 * 「毎月◯日」トリガーは月によって最終日がずれるため使えず、毎日チェックする方式にしている。
 */
function sendMonthlyRankingPost() {
  var todayStr = dateOf_(new Date());
  if (!isLastDayOfMonth_(todayStr)) return;
  // 大晦日は、翌日(元日18時)に送る年間ランキングも予約する(予約済みなら1つに保つ)。失敗しても月間ランキングは送る
  try { armYearlyRanking_(new Date()); } catch (e) { Logger.log('年間ランキングの予約に失敗: ' + e); }
  var ym = todayStr.slice(0, 7);
  var shots = getShots_();
  var r = computeMonthlyRanking_(shots, ym);

  var medals = ['🥇', '🥈', '🥉', '4位', '5位'];
  var lines = ['📅 ' + ym + ' の月間シュート本数ランキング'];
  if (r.ranked.length) {
    r.ranked.slice(0, 5).forEach(function (u, i) { lines.push(medals[i] + ' ' + u.name + ' ' + u.attempts + '本'); });
    lines.push('');
    lines.push('チーム合計: ' + r.teamTotal + '本');
  } else {
    lines.push('今月はまだ誰も記録していません');
  }
  var rankingText = lines.join('\n');

  var attemptsByUser = {};
  r.ranked.forEach(function (u) { attemptsByUser[u.userId] = u.attempts; });
  var memberMap = {};
  getKnownUsers_().forEach(function (m) { memberMap[m.userId] = m.name; });
  uniqueMembers_(shots).forEach(function (m) { memberMap[m.userId] = m.name; });
  var allMembers = broadcastTargets_(memberMap, null).map(function (uid) { return { userId: uid, name: memberMap[uid] }; });
  var failed = [];
  allMembers.forEach(function (m) {
    // 0本の人には個人本数に触れない(weeklyMvpPostと同じ方針。送る目的はトーク履歴を上げること)
    var myAttempts = attemptsByUser[m.userId] || 0;
    var personal = myAttempts > 0 ? 'あなたは今月 ' + myAttempts + '本 シュートを打ちました！\n' : '';
    var text = appMsg_(rankingText + '\n\n' + personal + '今月もお疲れさまでした！🏀');
    if (!pushLineMessageTo_(m.userId, text)) failed.push(m.name);
  });
  if (failed.length) Logger.log('送信できなかった人(未フォロー等): ' + failed.join(', '));
  Logger.log(ym + 'の月間ランキングを' + allMembers.length + '人に送信しました');
}

/** 手動実行用: 毎日21:50頃にチェックし、月末の日だけ月間ランキングを自動送信するトリガーを設定する(一度だけ実行) */
function setupMonthlyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendMonthlyRankingPost') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendMonthlyRankingPost').timeBased().everyDays(1).atHour(21).nearMinute(50).create();
  Logger.log('毎日21:50頃にチェックし、月末だけ月間ランキングを自動送信するトリガーを設定しました');
}

// ===== 年間ランキング(元日の18時)====================================
// 1〜3位は名前と本数、4〜10位は名前だけ。自分の本数は本人にだけ見せる。
// 時刻は「元日の18時に1回だけ動くトリガー」で決める(毎日のトリガーは前後15分ずれるため)。
var YEARLY_NAMES_MAX = 10;
var YEARLY_COUNTS_MAX = 3;
var YEARLY_TRIGGER_FN = 'sendYearlyRankingPost';
// 送る時刻は元日の夕方18時(JST)。みんなが起きていて、夕飯で集まる家族の話題になる時間をねらう(2026-12-31に運営が決定)。1月2日の昼までは、前の年のランキングとして扱う
function yearlyPostTarget_(now) {
  var y = Number(dateOf_(new Date(now.getTime() - 36 * 3600 * 1000)).slice(0, 4));
  return { year: y, at: new Date((y + 1) + '-01-01T18:00:00+09:00') };
}
function computeYearlyRanking_(shots, year) {
  var byUser = {}, teamTotal = 0;
  shots.forEach(function (s) {
    if (s.date.slice(0, 4) !== String(year) || isViewerHost_(s.userId)) return;
    var u = byUser[s.userId] || (byUser[s.userId] = { userId: s.userId, name: '', attempts: 0, first: '' });
    u.name = s.displayName || u.name;
    u.attempts += s.attempts;
    if (s.attempts > 0 && (!u.first || s.date < u.first)) u.first = s.date; // その年に最初に打った日(文面に使う)
    teamTotal += s.attempts;
  });
  var ranked = Object.keys(byUser).map(function (uid) { return byUser[uid]; })
    .filter(function (u) { return u.attempts > 0; })
    .sort(function (a, b) { return b.attempts - a.attempts; });
  // 同じ本数は同じ順位にする(片方だけが10位から落ちる・3位の本数が片方だけ出る、を防ぐ)
  ranked.forEach(function (u, i) { u.rank = i > 0 && ranked[i - 1].attempts === u.attempts ? ranked[i - 1].rank : i + 1; });
  return { year: year, ranked: ranked, teamTotal: teamTotal };
}
function yearlyRankingText_(r) {
  var comma = function (n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ','); };
  var medals = ['🥇', '🥈', '🥉'];
  var lines = ['🎍 あけましておめでとう！', '', r.year + '年のシュート本数ランキング', ''];
  var split = false;
  r.ranked.forEach(function (u) {
    if (u.rank > YEARLY_NAMES_MAX) return;
    if (u.rank > YEARLY_COUNTS_MAX && !split) { lines.push(''); split = true; } // 本数つきの3位までと、名前だけの4位からの間を1行あける
    lines.push(u.rank <= YEARLY_COUNTS_MAX ? medals[u.rank - 1] + ' ' + u.name + ' ' + comma(u.attempts) + '本' : u.rank + '位 ' + u.name);
  });
  lines.push('');
  lines.push('チーム合計: ' + comma(r.teamTotal) + '本');
  return lines.join('\n');
}
var APP_OPEN_URL = 'https://liff.line.me/2010830232-G909qxQO'; // LINEの中でアプリを開くリンク
/**
 * 1人ずつの文面。ランキングの下に、1年のふりかえり動画への誘いを付ける。
 * 記録がある人: 自分の本数はここでは言わず、動画の中で分かるようにする(見たくなるように)。
 * まだ記録がない人: 0本であることには触れず(週間・月間と同じ方針)、チームの動画と「1本目」へ誘う。
 */
function yearlyPersonalText_(rankingText, year, name, mine, hasVideo) {
  var tease = mine
    ? ['🎬 ' + name + 'さんの' + year + '年が、動画になりました', '',
       'はじまりの1本は、' + Number(mine.first.slice(5, 7)) + '月' + Number(mine.first.slice(8)) + '日。',
       // 3位までの人は、本数が上のランキングに出ているので「動画の中で発表」とは言わない
       mine.rank <= YEARLY_COUNTS_MAX ? 'そこからの1年を、動画でふりかえろう！' : 'そこから何本打ったかは、動画の中で発表！']
    : ['🎬 チームの' + year + '年が、動画になりました', '',
       '最初の1本は、いつ打ってもいい。', '入っても、外れても、1本は1本🏀', '動画の最後に、あなたへのメッセージがあります👀'];
  // hasVideo: すぐ下にチーム版の動画そのものが届く時は、アプリを開かなくても見られることを伝える
  var how = (!mine && hasVideo) ? ['', '👇 すぐ下の動画を押すと見られるよ（音が出ます🔊）', '', '▶ 1本目を記録する時は、ここから'] : (hasVideo ? ['', '👇 すぐ下の動画は予告編'] : ['']).concat(['▶ ' + name + 'さんの動画は、アプリの黄色いボタンから（音が出ます🔊）']);
  return appMsg_([rankingText, '', '今年も打とう🏀', '', '━━━━━━━━━━'].concat(tease, how, [APP_OPEN_URL]).join('\n'));
}
// 文章と一緒にトークへ直接届ける動画。名前や個人の記録は入れない(置き場所が公開のため)。
// 記録がない人=チーム版(これだけで完結)、記録がある人=予告編(自分の数字はアプリの中で見る)。
var YEARLY_VIDEO_BASE = 'https://ishikawa-shuichi.github.io/shot-tracker/assets/';
function yearlyVideo_(year, hasRecord) {
  var f = YEARLY_VIDEO_BASE + 'recap-' + year + (hasRecord ? '-teaser' : '-team');
  return { type: 'video', originalContentUrl: f + '.mp4', previewImageUrl: f + '.jpg' };
}
// 動画が置いてあるか確かめる。無い・確かめられない時は、動画を付けずに文章だけ送る
function yearlyVideoReady_(v) {
  try {
    return [v.originalContentUrl, v.previewImageUrl].every(function (u) {
      return UrlFetchApp.fetch(u, { headers: { Range: 'bytes=0-99' }, muteHttpExceptions: true }).getResponseCode() < 300;
    });
  } catch (e) { return false; }
}
var YEARLY_POST_ALSO_TO = [HOST_USER_ID, 'U6649616e07ce4ed757c851dab596e6b8', 'Ued2c31e2ef57dbac6865029d145fdda8'];
function yearlyRecipients_(shots) {
  var memberMap = {};
  getKnownUsers_().forEach(function (m) { memberMap[m.userId] = m.name; });
  uniqueMembers_(shots).forEach(function (m) { memberMap[m.userId] = m.name; });
  var to = broadcastTargets_(memberMap, null);
  // ふだんの一斉配信では外している人のうち、下の3人には年に1回のこれだけは送る(2026-12-31に運営が決定)。テスト用・退部した人は外したまま
  YEARLY_POST_ALSO_TO.forEach(function (uid) { if (to.indexOf(uid) === -1 && !isHiddenUser_(uid)) to.push(uid); });
  return to.map(function (uid) { return { userId: uid, name: displayNameFor_(uid, memberMap[uid] || '') }; });
}
// ===== 1年のふりかえり(動画風の画面)の中身 =====
// 本人の1年分だけを返す。ほかの人の数字は、すでに公開しているチーム合計と人数だけ。
var RECAP_SURE_MIN = 20; // この本数以上打った場所だけを「いちばん入る場所」の候補にする(1本中1本=100%を避ける)
function actionGetYearRecap_(body) {
  var userId = String(body.userId || '');
  if (!userId) throw new Error('userId が空です');
  // 指定がなければ今年。1月のうちは前の年(年明けにも見られるように)
  var today = dateOf_(new Date());
  var year = Number(body.year) || (today.slice(5, 7) === '01' ? Number(today.slice(0, 4)) - 1 : Number(today.slice(0, 4)));
  return computeYearRecap_(getSpots_(userId), getShots_(), userId, year);
}
function computeYearRecap_(spots, shots, userId, year) {
  var spotById = {}; spots.forEach(function (sp) { spotById[sp.id] = sp; });
  var prefix = year + '-';
  var out = { year: year, total: 0, days: [], bestStreak: 0, months: [], first: null, favorite: null, sure: null, team: { total: 0, people: 0 }, level: null };
  var people = {}, byDay = {}, bySpot = {}, months = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], career = 0, first = null;
  shots.forEach(function (s) {
    var mine = s.userId === userId;
    if (mine) career += s.attempts;
    if (s.date.indexOf(prefix) !== 0 || isViewerHost_(s.userId)) return;
    out.team.total += s.attempts; if (s.attempts > 0) people[s.userId] = true;
    if (!mine) return;
    out.total += s.attempts;
    byDay[s.date] = (byDay[s.date] || 0) + s.attempts;
    months[Number(s.date.slice(5, 7)) - 1] += s.attempts;
    if (!first || s.date < first.date || (s.date === first.date && s.ts < first.ts)) first = s;
    if (s.situation) return; // 確率はスポットシューティングだけで出す(成績の画面と同じ)
    var b = bySpot[s.spotId] || (bySpot[s.spotId] = { makes: 0, attempts: 0 });
    b.makes += s.makes; b.attempts += s.attempts;
  });
  out.team.people = Object.keys(people).length;
  var dayKeys = Object.keys(byDay).sort();
  out.days = dayKeys.map(function (d) { return { date: d, attempts: byDay[d] }; });
  var daySet = {}; dayKeys.forEach(function (d) { daySet[d] = true; });
  out.bestStreak = bestStreakFromDays_(daySet);
  out.months = months;
  if (first) out.first = { date: first.date, spot: spotById[first.spotId] ? spotById[first.spotId].name : '' };
  Object.keys(bySpot).forEach(function (id) {
    var sp = spotById[id], b = bySpot[id];
    if (!sp || !b.attempts) return; // 消したスポットは名前が出せないので除く
    var x = { name: sp.name, x: Number(sp.x), y: Number(sp.y), makes: b.makes, attempts: b.attempts, pct: pct_(b.makes, b.attempts) };
    if (!out.favorite || x.attempts > out.favorite.attempts) out.favorite = x;
    if (x.attempts >= RECAP_SURE_MIN && (!out.sure || x.pct > out.sure.pct)) out.sure = x;
  });
  if (out.total > 0) { var lv = getShownLevel_(userId, career); out.level = lv && lv.num ? lv.num : null; }
  return out;
}
/** 元日の18時の1回だけのトリガーから呼ばれる。時間外に実行しても、2回目に実行しても、何も送らない */
function sendYearlyRankingPost() {
  var now = new Date();
  var t = yearlyPostTarget_(now);
  var diffMin = (now.getTime() - t.at.getTime()) / 60000;
  if (diffMin < -5 || diffMin > 240) { Logger.log('元日の18時ではないので送りません'); return; }
  var shots = getShots_();
  var r = computeYearlyRanking_(shots, t.year);
  if (!r.ranked.length) return;
  var recipients = yearlyRecipients_(shots);
  // 送る直前に「送った」印を付ける。途中で止まっても、同じ人に2通届くことがないように
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    if (props.getProperty('YEARLY_POST_SENT_' + t.year)) { Logger.log('送信済みなので送りません'); return; }
    props.setProperty('YEARLY_POST_SENT_' + t.year, now.toISOString());
  } finally { lock.releaseLock(); }
  var mine = {};
  r.ranked.forEach(function (u) { mine[u.userId] = { first: u.first, rank: u.rank }; });
  var text = yearlyRankingText_(r);
  var failed = [], videos = [true, false].map(function (has) { var v = yearlyVideo_(t.year, has); return yearlyVideoReady_(v) ? v : null; });
  recipients.forEach(function (m) {
    var ok = false, video = videos[mine[m.userId] ? 0 : 1], body = function (v) { return yearlyPersonalText_(text, t.year, m.name, mine[m.userId] || null, v); };
    try {
      ok = pushLineMessageTo_(m.userId, body(!!video), video);
      if (!ok && video) ok = pushLineMessageTo_(m.userId, body(false)); // 動画つきが断られたら文章だけで送り直す(断られた分は届いていないので2通にはならない)
    } catch (e) { Logger.log('送信失敗: ' + e); }
    if (!ok) failed.push(m.name);
  });
  if (failed.length) Logger.log('送信できなかった人(未フォロー等): ' + failed.join(', '));
  // 結果を残す(運営が後から、届けられなかった人を確かめるため)
  try { props.setProperty('YEARLY_POST_RESULT_' + t.year, JSON.stringify({ at: new Date().toISOString(), ok: recipients.length - failed.length, failed: failed })); } catch (e) { Logger.log('結果を残せませんでした: ' + e); }
  Logger.log(t.year + '年の年間ランキングを' + (recipients.length - failed.length) + '人に送信しました');
}
/** 大晦日(または元日の18時前)なら、元日の18時に1回だけ動く予約を入れる。何度呼んでも予約は1つ */
function armYearlyRanking_(now) {
  var t = yearlyPostTarget_(now);
  if ([t.year + '-12-31', (t.year + 1) + '-01-01'].indexOf(dateOf_(now)) === -1 || now.getTime() >= t.at.getTime()) return false;
  ScriptApp.getProjectTriggers().forEach(function (tr) {
    if (tr.getHandlerFunction() === YEARLY_TRIGGER_FN) ScriptApp.deleteTrigger(tr);
  });
  ScriptApp.newTrigger(YEARLY_TRIGGER_FN).timeBased().at(t.at).create();
  return true;
}
// 運営の確認用: 送る文面の下書き・宛先の人数・予約の有無を返す(LINEは送らない)。arm: true なら予約も入れる
function actionYearlyPost_(body) {
  if (!isHost_(String(body.userId || ''))) throw new Error('この操作はホストのみ可能です');
  var now = new Date();
  var t = yearlyPostTarget_(now);
  var armed = body.arm === true ? armYearlyRanking_(now) : null;
  var shots = getShots_();
  var r = computeYearlyRanking_(shots, t.year);
  // 届く相手の内訳と、1人ずつの実際の文面(運営の確認用。送信はしない)
  var text = yearlyRankingText_(r), mine = {};
  r.ranked.forEach(function (u) { mine[u.userId] = { first: u.first, rank: u.rank }; });
  var to = yearlyRecipients_(shots);
  var ready = [true, false].map(function (has) { return yearlyVideoReady_(yearlyVideo_(t.year, has)); });
  return {
    year: t.year, at: t.at.toISOString(), armedNow: armed,
    triggers: ScriptApp.getProjectTriggers().map(function (tr) { return tr.getHandlerFunction(); }),
    sentAt: PropertiesService.getScriptProperties().getProperty('YEARLY_POST_SENT_' + t.year) || null,
    result: JSON.parse(PropertiesService.getScriptProperties().getProperty('YEARLY_POST_RESULT_' + t.year) || 'null'),
    recipients: to.length,
    noRecord: to.filter(function (m) { return !mine[m.userId]; }).map(function (m) { return m.name; }),
    friends: lineFriendCount_(),
    videoReady: ready,
    messages: to.map(function (m) { return { name: m.name, video: yearlyVideo_(t.year, !!mine[m.userId]).originalContentUrl.split('/').pop(), text: yearlyPersonalText_(text, t.year, m.name, mine[m.userId] || null, ready[mine[m.userId] ? 0 : 1]) }; })
  };
}
/** 公式アカウントの友だちの人数(前日時点)。取れない時は null。アプリもトークも使ったことがない友だちは名簿に載らないので、その差を見るため */
function lineFriendCount_() {
  try {
    var day = Utilities.formatDate(new Date(Date.now() - 24 * 3600 * 1000), 'Asia/Tokyo', 'yyyyMMdd');
    var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/insight/followers?date=' + day, { headers: { Authorization: 'Bearer ' + getLineToken_() }, muteHttpExceptions: true });
    var d = JSON.parse(res.getContentText());
    return { status: d.status || null, followers: d.followers == null ? null : d.followers, blocks: d.blocks == null ? null : d.blocks };
  } catch (e) { return null; }
}

/** フェス開始の告知を送る。
 * 自動: weeklyMvpPost がフェス前日(日曜)の投稿のあとに { eve: true } で呼ぶ(「明日から」の文面)。
 * 手動: 開催中に告知し忘れた時などは引数なしで1回実行する(「開催中」の文面)。 */
function sendFestKickoff(opts) {
  var eve = !!(opts && opts.eve);
  var shots = getShots_();
  var memberMap = {};
  getKnownUsers_().forEach(function (m) { memberMap[m.userId] = m.name; });
  uniqueMembers_(shots).forEach(function (m) { memberMap[m.userId] = m.name; });
  var range = festDateRange_();
  var when = fmtMd_(range.monday) + '〜' + fmtMd_(range.sunday);
  var text = appMsg_((eve ? '🎉 明日から' + FEST_NAME + '！(' + when + ')' : '🎉 ' + FEST_NAME + ' 開催中！(' + when + ')') + '\n\n'
    + 'チームみんなのシュート本数を合計して、目標達成を目指します🏀\n'
    + '🥉1段階目 ' + FEST_TIERS[0] + '本\n'
    + '🥈2段階目 ' + FEST_TIERS[1] + '本\n'
    + '🥇3段階目 ' + FEST_TIERS[2] + '本\n\n'
    + 'アプリを開けば今の進み具合が見られます。みんなでシュートしまくろう🔥');
  var targets = broadcastTargets_(memberMap, null);
  var failed = [];
  targets.forEach(function (uid) { if (!pushLineMessageTo_(uid, text)) failed.push(memberMap[uid]); });
  if (failed.length) Logger.log('送信できなかった人(未フォロー等): ' + failed.join(', '));
  Logger.log(FEST_NAME + '告知を' + targets.length + '人に送信しました');
}

/** 手動実行用: 週次トリガー未設定のため日曜に自動送信されなかった週(先週=直近のフェス週)の
 * フェス最終結果+本数ランキングをまとめて送る。1回だけ実行する。
 * weeklyMvpPost()は「今日が属する週」で集計するため月曜以降に実行すると空のランキングになってしまうので使わない。
 * festDateRange_()はまだ月が変わっていない間は直近のフェス週を指すので、そこから対象週を取る。
 */
function sendFestWeekReportManual() {
  var shots = getShots_();
  var range = festDateRange_();
  var byUser = {};
  var teamTotal = 0;
  shots.forEach(function (s) {
    if (s.date < range.monday || s.date > range.sunday) return;
    var u = byUser[s.userId] || (byUser[s.userId] = { name: s.displayName, attempts: 0 });
    u.name = s.displayName || u.name;
    u.attempts += s.attempts;
    teamTotal += s.attempts;
  });
  var ranked = Object.keys(byUser).map(function (uid) { return { userId: uid, name: byUser[uid].name, attempts: byUser[uid].attempts }; })
    .sort(function (a, b) { return b.attempts - a.attempts; });

  var medals = ['🥇', '🥈', '🥉'];
  var lines = ['📣 先週(' + range.monday + '〜' + range.sunday + ')のシュート本数ランキング'];
  if (ranked.length) {
    ranked.slice(0, 3).forEach(function (u, i) { lines.push(medals[i] + ' ' + u.name + ' ' + u.attempts + '本'); });
    lines.push('');
    lines.push('チーム合計: ' + teamTotal + '本');
  } else {
    lines.push('先週は記録がありませんでした');
  }

  // festFinalMessageBlock_は「今日が対象週の日曜」の時しか結果を返さない(月曜には使えない)ため、
  // 同じ文面をgetFestStatus_の値から組み立てる
  var status = getFestStatus_(null, shots);
  lines.push('');
  lines.push('🎉 ' + FEST_NAME + ' 最終結果');
  lines.push('合計: ' + status.displayTotal + '本(' + status.tierReached + '/' + FEST_TIERS.length + '段階達成)');
  if (status.tierReached >= FEST_TIERS.length) {
    lines.push('全段階達成、お疲れさまでした🏆');
  } else if (festIsRecordWeek_(shots, status.displayTotal)) {
    lines.push('目標には届きませんでしたが、このチーム合計はこれまでで一番の記録です！お疲れさまでした🎉');
  } else {
    lines.push('お疲れさまでした！');
  }
  var rankingText = lines.join('\n');

  var attemptsByUser = {};
  ranked.forEach(function (u) { attemptsByUser[u.userId] = u.attempts; });
  var memberMap = {};
  getKnownUsers_().forEach(function (m) { memberMap[m.userId] = m.name; });
  uniqueMembers_(shots).forEach(function (m) { memberMap[m.userId] = m.name; });
  var allMembers = broadcastTargets_(memberMap, null).map(function (uid) { return { userId: uid, name: memberMap[uid] }; });
  var failed = [];
  allMembers.forEach(function (m) {
    var myAttempts = attemptsByUser[m.userId] || 0;
    var personal = myAttempts > 0 ? 'あなたは先週 ' + myAttempts + '本 シュートを打ちました！\n' : '';
    var text = appMsg_(rankingText + '\n\n' + personal + '先週もお疲れさまでした！🏀');
    if (!pushLineMessageTo_(m.userId, text)) failed.push(m.name);
  });
  if (failed.length) Logger.log('送信できなかった人(未フォロー等): ' + failed.join(', '));
  Logger.log('先週のフェス結果+ランキングを' + allMembers.length + '人に送信しました');
}

// 今週(月曜〜今日)のシュート本数ランキングを、メンバー1人ずつに個別メッセージで送る。
// (グループ投稿ではなく個別チャットに送ることで、各自のトーク履歴の上位に来るようにする)
// 確率は含めない(本数だけなら誰でも上位を狙える)。今週の記録がなければ何もしない。
// 注意: LINEの仕様上、botを「友だち追加」していない人には個別メッセージは届かない。
// 今週(月曜〜今日)のユーザーごとの本数を集計する(投稿・閲覧の両方から使う共通ロジック)
function computeWeeklyRanking_(shots) {
  var today = dateOf_(new Date());
  var monday = weekKeyOf_(today);
  var byUser = {}; // userId -> {name, attempts}
  var teamTotal = 0;
  shots.forEach(function (s) {
    if (s.date < monday || s.date > today) return;
    var u = byUser[s.userId] || (byUser[s.userId] = { name: s.displayName, attempts: 0 });
    u.name = s.displayName || u.name;
    u.attempts += s.attempts;
    teamTotal += s.attempts;
  });
  var ranked = Object.keys(byUser).map(function (uid) { return { userId: uid, name: byUser[uid].name, attempts: byUser[uid].attempts }; })
    .sort(function (a, b) { return b.attempts - a.attempts; });
  return { weekStart: monday, today: today, ranked: ranked, teamTotal: teamTotal };
}

// 「見るだけ」用(通知は送らない)。今週のランキングをアプリ側から確認したいときに使う。
function actionGetWeeklyRanking_(body) {
  var r = computeWeeklyRanking_(getShots_());
  return { weekStart: r.weekStart, today: r.today, teamTotal: r.teamTotal, ranked: r.ranked };
}

// フェス最終日(日曜)の場合のみ、週間ランキングDMに結果を統合するための文面ブロックを作る。
// 通数節約のため専用の配信は行わず、既存の週間DMに載せる形にする。
// この週の合計(displayTotal)が、過去の全週(この週自身を除く)の実績を上回っているか。
// 目標未達でも「チーム合計は過去最高だった」と胸を張って言えるかどうかの判定に使う。
function festIsRecordWeek_(shots, thisWeekTotal) {
  var range = festDateRange_();
  var byWeek = {};
  shots.forEach(function (s) {
    var wk = weekKeyOf_(s.date);
    if (wk === range.monday) return; // 今週自身は比較対象から除く
    byWeek[wk] = (byWeek[wk] || 0) + s.attempts;
  });
  var maxPrior = 0;
  Object.keys(byWeek).forEach(function (wk) { if (byWeek[wk] > maxPrior) maxPrior = byWeek[wk]; });
  return thisWeekTotal > maxPrior;
}

function festFinalMessageBlock_(shots) {
  if (!FEST_ENABLED) return null;
  var range = festDateRange_();
  if (dateOf_(new Date()) !== range.sunday) return null;
  var status = getFestStatus_(null, shots);
  var lines = ['', '🎉 ' + FEST_NAME + ' 最終結果', '合計: ' + status.displayTotal + '本(' + status.tierReached + '/' + FEST_TIERS.length + '段階達成)'];
  if (status.tierReached >= FEST_TIERS.length) {
    // 2倍デーの後押しで届いた場合も、仕組みの説明はせず素直に祝う
    lines.push('全段階達成、お疲れさまでした🏆');
    if (status.extra && status.extra.participants) {
      var ex = status.extra;
      lines.push('エクストラミッション: ' + ex.participants + '人参加 → 日曜の目標' + ex.target + '本に対して' + ex.progress + '本'
        + (ex.achieved ? '、達成🎁' : '、あと一歩'));
    }
  } else if (festIsRecordWeek_(shots, status.displayTotal)) {
    lines.push('目標には届きませんでしたが、このチーム合計はこれまでで一番の記録です！お疲れさまでした🎉');
  } else {
    lines.push('お疲れさまでした！');
  }
  return lines.join('\n');
}

function weeklyMvpPost() {
  var shots = getShots_();
  var r = computeWeeklyRanking_(shots);
  var ranked = r.ranked; // 今週シュートがあった人のみ
  var teamTotal = r.teamTotal;

  var medals = ['🥇', '🥈', '🥉'];
  var rankingLines = ['📣 今週のシュート本数ランキング'];
  if (ranked.length) {
    ranked.slice(0, 3).forEach(function (u, i) { rankingLines.push(medals[i] + ' ' + u.name + ' ' + u.attempts + '本'); });
    rankingLines.push('');
    rankingLines.push('チーム合計: ' + teamTotal + '本');
  } else {
    rankingLines.push('今週はまだ誰も記録していません');
  }
  var festBlock = festFinalMessageBlock_(shots);
  if (festBlock) rankingLines.push(festBlock);
  // フェス週でない日曜は、次のフェスがいつかを1行添える(通数は増えない)。
  // 前日(明日から)の日曜だけは、この行の代わりに下で告知を1通別送する(トーク一覧のプレビュー=1行目に「明日からフェス」を出すため)。
  var todayStrW = dateOf_(new Date());
  var nextFest = null;
  if (FEST_ENABLED) {
    var festNow = festDateRange_();
    var inFestWeek = todayStrW >= festNow.monday && todayStrW <= festNow.sunday;
    if (!inFestWeek) nextFest = nextFestInfo_(todayStrW);
  }
  if (nextFest && nextFest.daysUntil !== 1) {
    rankingLines.push('');
    rankingLines.push('📅 次の' + FEST_NAME + ': ' + fmtMd_(nextFest.monday) + '〜' + fmtMd_(nextFest.sunday) + '(あと' + nextFest.daysUntil + '日)');
  }
  var rankingText = rankingLines.join('\n');
  var attemptsByUser = {};
  ranked.forEach(function (u) { attemptsByUser[u.userId] = u.attempts; });

  // 送信先 = 「記録したことがある人」+「botにメッセージを送ったことがある人」の合算(重複はuserIdで排除)。
  // アプリを一度も開いていなくても、botに一言でも送ったことがあれば対象に含められる。
  // (「友だち追加しただけで一度も何もしていない人」はLINEの仕様上どうしても特定できない)
  // 目的はトーク履歴を上げてアプリの存在を思い出してもらうことなので、0本の人こそ送る意味がある。
  // ただし0本の人への文面は責める内容にせず、軽く誘うだけに留める(順位も入れない)。
  var memberMap = {};
  getKnownUsers_().forEach(function (m) { memberMap[m.userId] = m.name; });
  uniqueMembers_(shots).forEach(function (m) { memberMap[m.userId] = m.name; }); // アプリの表示名の方が新しい可能性が高いので優先
  var allMembers = broadcastTargets_(memberMap, null).map(function (uid) { return { userId: uid, name: memberMap[uid] }; });
  var failed = [];
  allMembers.forEach(function (m) {
    // 0本の人には個人本数に触れない(送る目的はトーク履歴を上げることなので、それ以外は言及しない)
    var myAttempts = attemptsByUser[m.userId] || 0;
    var personal = myAttempts > 0 ? 'あなたは今週 ' + myAttempts + '本 シュートを打ちました！\n' : '';
    var text = appMsg_(rankingText + '\n\n' + personal + '今週もお疲れさまでした！🏀');
    if (!pushLineMessageTo_(m.userId, text)) failed.push(m.name);
  });
  if (failed.length) Logger.log('送信できなかった人(未フォロー等): ' + failed.join(', '));
  // フェス前日(日曜)は、ランキングとは別に「明日からフェス」を1通送る。
  // 以前は手動実行(sendFestKickoff)に頼っていて2026-09は送り忘れ、「この週フェスだったのか」という声が出た。
  if (nextFest && nextFest.daysUntil === 1) sendFestKickoff({ eve: true });
}

// extra: 文章のあとに付けるもの(動画など)。1回の送信にまとめるので、通数は1人1通のまま
function pushLineMessageTo_(to, text, extra) {
  var token = getLineToken_();
  if (!token) { Logger.log('LINE_TOKEN未設定のため送信しません'); return false; }
  var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ to: to, messages: [{ type: 'text', text: text }].concat(extra ? [extra] : []) }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    Logger.log('送信失敗(' + to + '): ' + res.getContentText());
    return false;
  }
  return true;
}

// 複数人へ同じ文面を一括送信する。1人ずつ直列に送ると人数×0.3〜0.5秒かかり、
// 記録保存のレスポンス(=解放演出の表示)がその分遅れてしまうため、fetchAllで並列に送る
function pushLineMessageBatch_(userIds, text) {
  var token = getLineToken_();
  if (!token) { Logger.log('LINE_TOKEN未設定のため送信しません'); return; }
  if (!userIds.length) return;
  var reqs = userIds.map(function (uid) {
    return {
      url: 'https://api.line.me/v2/bot/message/push',
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ to: uid, messages: [{ type: 'text', text: text }] }),
      muteHttpExceptions: true
    };
  });
  var results = UrlFetchApp.fetchAll(reqs);
  results.forEach(function (res, i) {
    if (res.getResponseCode() !== 200) Logger.log('送信失敗(' + userIds[i] + '): ' + res.getContentText());
  });
}

// ===== 紹介ページのミニゲーム(30秒チャレンジ)ランキング =====
// 名前は任意の表示名(最大10文字、未入力は「ななし」)。個人情報は持たない。端末ごとのIDでベストだけ残す。
var MINI_NG_WORDS = ['死ね','殺す','ころす','バカ','ばか','アホ','あほ','クソ','くそ','ゴミ','きもい','キモい','うざい','消えろ','レイプ','セックス','ちんこ','まんこ','おっぱい','エロ','えろ','差別','部落','在日','チョン','ニガー','ホモ','オカマ','障害者','知的障害','精神病','キチガイ','きちがい','ガイジ','池沼','fuck','shit','bitch','sex','porn','nigger','http','www.','.com','.jp','@'];
function miniNameNg_(name) {
  var n = String(name).toLowerCase().replace(/[\s　・._-]/g, '');
  if (/\d{7,}/.test(n)) return true; // 電話番号っぽい数字の並び
  for (var i = 0; i < MINI_NG_WORDS.length; i++) if (n.indexOf(MINI_NG_WORDS[i]) !== -1) return true;
  return false;
}
function miniRanking_() {
  var rows = getSheet_(SHEET_MINIGAME).getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var score = Number(rows[i][2]);
    if (rows[i][1] && score > 0) out.push({ name: String(rows[i][1]), score: score });
  }
  out.sort(function(a, b) { return b.score - a.score; });
  return out.slice(0, 10);
}
function actionGetMiniRanking_() { return { ranking: miniRanking_() }; }
function actionSubmitMiniScore_(body) {
  var clientId = String(body.clientId || '').slice(0, 64);
  var name = String(body.name || '').replace(/[<>&"']/g, '').trim().slice(0, 10) || 'ななし';
  var score = Math.floor(Number(body.score));
  if (!clientId) throw new Error('登録できませんでした');
  if (miniNameNg_(name)) throw new Error('その名前は使えません');
  if (!(score >= 1 && score <= 200)) throw new Error('本数が範囲外です');
  var sh = getSheet_(SHEET_MINIGAME);
  if (sh.getLastRow() === 0) sh.appendRow(['clientId', 'name', 'score', 'at']);
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === clientId) {
      if (score > Number(rows[i][2])) sh.getRange(i + 1, 2, 1, 3).setValues([[name, score, new Date().toISOString()]]);
      return { ranking: miniRanking_() };
    }
  }
  sh.appendRow([clientId, name, score, new Date().toISOString()]);
  return { ranking: miniRanking_() };
}
