/**
 * 英語HP自動生成（Zapier の置き換え）
 *
 * Googleフォームの回答をきっかけに、次をまとめて行う。
 *   1. Slack に「申し込みがありました」を通知
 *   2. GitHub からマスターテンプレートを取得し、[[TOKEN]] に回答を差し込む
 *   3. フォームに添付された画像を Drive から直接読み込み（フォームの持ち主として読むので、Drive の共有設定は不要）
 *   4. HTML と画像を GitHub に1回の commit で保存（sites/{slug}.html と images/clients/{slug}/）
 *   5. Slack に「公開されました」を通知
 *   6. スプレッドシートの「完了シート」に1行追加
 *
 * 設定はスクリプトプロパティに入れる（gas/README.md 参照）。
 */

// ---------------- 設定 ----------------
var CONFIG = {
  FORM_ID: '1NmCd6sjOQT6TYFiVUvdORZlMOD479cmAiqth3L3YNpo',
  REPO: 'league-jp/hp-en',
  BRANCH: 'main',
  TEMPLATE_PATH: 'template/site-template-master.html',
  PAGES_BASE: 'https://league-jp.github.io/hp-en/sites/',
  DONE_SHEET_NAME: '完了シート',
  DEFAULT_ACCENT: '#3f7396',
  DEFAULT_ABOUT: '../images/about-default.jpg',
  DEFAULT_SERVICES: '../images/services-default.jpg',
  IMAGE_SIZE: 2000, // 画像の長辺の上限（px）。Zapier 時代の sz=w2000 と同じ
  // Slack のメンション（Zapier の Step 2 / Step 6 と同じ相手）
  MENTION_RECEIVED: '<@U0AP3GTF7DM>',
  MENTION_PUBLISHED: '<@U074C30TZUK> <@U0AP3F6PYJK> <@U0AQD6YMNCQ> <@U0AP3GTF7DM>'
};

// フォームの質問タイトル（完全一致。前後の空白は無視）
var QUESTIONS = {
  companyName: '会社名（英語表記）',
  slug: 'URL用の会社名（半角英数字）',
  slogan: 'スローガン（英語）',
  capital: '資本金（任意）',
  ceoName: '代表者名（英語表記）',
  ceoBio: '代表者の経歴・強み（英語）',
  address: '会社住所（英語表記）',
  email: 'お問い合わせ用メールアドレス（任意）',
  foundedYear: '創業年',
  businessOverview: '事業概要（英語）',
  accentColor: '基調色',
  logo: '会社ロゴ',
  photo: '代表者または会社の写真',
  image1: 'お好きな画像 1',
  image2: 'お好きな画像 2',
  image3: 'お好きな画像 3'
};

// ---------------- トリガー ----------------

/** 最初に1回だけ手動で実行する：フォーム送信時のトリガーを登録 */
function setupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'onFormSubmit') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onFormSubmit').forForm(CONFIG.FORM_ID).onFormSubmit().create();
  Logger.log('トリガーを登録しました');
}

/** フォーム送信時に呼ばれる */
function onFormSubmit(e) {
  processResponse_(e.response);
}

/** 動作確認用：一番新しい回答でもう一度実行する（同じ slug のページは上書きされる） */
function runForLatestResponse() {
  var responses = FormApp.openById(CONFIG.FORM_ID).getResponses();
  processResponse_(responses[responses.length - 1]);
}

/** 1回だけ手動で実行する：フォームの「会社住所」の下に、問い合わせ用メールアドレスの質問（任意）を追加 */
function addEmailQuestion() {
  var form = FormApp.openById(CONFIG.FORM_ID);
  var items = form.getItems();
  if (items.some(function (i) { return i.getTitle().trim() === QUESTIONS.email; })) {
    Logger.log('すでに追加されています');
    return;
  }
  var item = form.addTextItem()
    .setTitle(QUESTIONS.email)
    .setHelpText('海外メーカーなどからの問い合わせを受け付けるメールアドレスを入力すると、HPの Company Profile に掲載されます。掲載しない場合は空欄のままにしてください。')
    .setRequired(false)
    .setValidation(FormApp.createTextValidation().requireTextIsEmail().setHelpText('メールアドレスの形式で入力してください').build());
  var address = items.filter(function (i) { return i.getTitle().trim() === QUESTIONS.address; })[0];
  if (address) form.moveItem(item.getIndex(), address.getIndex() + 1);
  Logger.log('質問を追加しました');
}

/** 質問タイトルの確認用：フォームの質問を一覧してログに出す */
function listQuestions() {
  FormApp.openById(CONFIG.FORM_ID).getItems().forEach(function (item) {
    Logger.log('[' + item.getType() + '] ' + item.getTitle());
  });
}

// ---------------- 本体 ----------------

function processResponse_(response) {
  var a = readAnswers_(response);
  var slug = a.slug.replace(/[^A-Za-z0-9_-]/g, '');
  if (!slug) throw new Error('URL用の会社名が空、または半角英数字が含まれていません: ' + a.slug);

  slack_([
    CONFIG.MENTION_RECEIVED,
    '📄 クライアントの英語HP申し込みがありました。',
    '会社名：' + slackEsc_(a.companyName),
    'クライアント名：' + slackEsc_([a.companyName, a.ceoName].filter(Boolean).join(' ')),
    '',
    '数分後に、公開通知とリンクがあるか確認してください。'
  ].join('\n'));

  var lock = LockService.getScriptLock();
  lock.waitLock(5 * 60 * 1000); // 同時に送信されたときに commit がぶつからないよう1件ずつ処理
  try {
    var files = {}; // リポジトリ内のパス → { base64 } または { text }
    var imageSrc = function (fileIds, name, fallback) {
      if (!fileIds.length) return fallback;
      var img = loadImage_(fileIds[0]);
      var path = 'images/clients/' + slug + '/' + name + '.' + img.ext;
      files[path] = { base64: Utilities.base64Encode(img.bytes) };
      return '../' + path;
    };

    var replacements = {
      '[[COMPANY_NAME]]': esc_(a.companyName),
      '[[SLOGAN]]': esc_(a.slogan),
      '[[CAPITAL]]': esc_(a.capital),
      '[[CEO_NAME]]': esc_(a.ceoName),
      '[[CEO_BIO]]': esc_(a.ceoBio),
      '[[ADDRESS]]': esc_(a.address),
      '[[EMAIL]]': esc_(/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(a.email) ? a.email : ''), // 空欄や形式違いなら Email 行は非表示になる
      '[[FOUNDED_YEAR]]': esc_(a.foundedYear),
      '[[BUSINESS_OVERVIEW]]': esc_(a.businessOverview),
      '[[ACCENT_COLOR]]': normalizeColor_(a.accentColor) || CONFIG.DEFAULT_ACCENT,
      '[[LOGO_SRC]]': imageSrc(a.logo, 'logo', ''),
      '[[PHOTO_SRC]]': imageSrc(a.photo, 'ceo', ''),
      '[[IMAGE1_SRC]]': imageSrc(a.image1, 'hero', ''),
      '[[IMAGE2_SRC]]': imageSrc(a.image2, 'about', CONFIG.DEFAULT_ABOUT),
      '[[IMAGE3_SRC]]': imageSrc(a.image3, 'services', CONFIG.DEFAULT_SERVICES)
    };

    var html = github_('GET', '/contents/' + CONFIG.TEMPLATE_PATH + '?ref=' + CONFIG.BRANCH, null, 'raw');
    Object.keys(replacements).forEach(function (token) {
      html = html.split(token).join(replacements[token]);
    });
    files['sites/' + slug + '.html'] = { text: html };

    commitFiles_(files, 'Add site for ' + a.companyName);
  } finally {
    lock.releaseLock();
  }

  var url = CONFIG.PAGES_BASE + slug + '.html';
  slack_([
    CONFIG.MENTION_PUBLISHED,
    '📄 クライアントの英語HPが公開されました。確認をお願いします。',
    '会社名：' + slackEsc_(a.companyName),
    'URL：' + url,
    'フォーム回答：https://docs.google.com/forms/d/' + CONFIG.FORM_ID + '/edit#responses',
    '',
    '✅確認ポイント',
    '□ 誤字脱字・英語表現',
    '□ 画像（ロゴ／お好きな画像1〜3／代表者写真）が正しく表示されているか',
    '□ 基調色の反映',
    '□ Company Profileの数値（資本金・創業年など）',
    '',
    '問題なければ、クライアントに下記メッセージを送りこのスレッドに「✅」をつけてください。',
    '',
    '---',
    'お待たせいたしました。',
    '英語ホームページが完成しましたのでご確認ください。',
    url,
    '',
    'こちらのページは無料で公開しております。',
    'もしご自身でも個別に管理されたい場合は、',
    'このページのHTMLファイルをお送りします。',
    'ご希望の場合はお申し付けください。',
    '---'
  ].join('\n'));

  appendDoneRow_({
    'Timestamp': new Date(),
    '会社名（英語表記）': a.companyName,
    '代表者名（英語表記）': a.ceoName,
    'ＨＰリンク': url
  });
}

/** フォーム回答を質問タイトルで読み出す。ファイル添付の質問はファイルIDの配列になる */
function readAnswers_(response) {
  var byTitle = {};
  response.getItemResponses().forEach(function (ir) {
    byTitle[ir.getItem().getTitle().trim()] = ir.getResponse();
  });
  var a = {};
  Object.keys(QUESTIONS).forEach(function (key) {
    var v = byTitle[QUESTIONS[key]];
    if (['logo', 'photo', 'image1', 'image2', 'image3'].indexOf(key) !== -1) {
      a[key] = Array.isArray(v) ? v : (v ? [v] : []);
    } else {
      a[key] = v == null ? '' : String(v).trim();
    }
  });
  return a;
}

/**
 * Drive の画像を、長辺 CONFIG.IMAGE_SIZE px の JPEG/PNG として読み込む。
 * Drive のサムネイル（HEIC などもJPEGに変換される）を使い、取れない場合は元ファイルをそのまま使う。
 */
function loadImage_(fileId) {
  var token = ScriptApp.getOAuthToken();
  var meta = JSON.parse(UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + fileId + '?fields=mimeType,thumbnailLink&supportsAllDrives=true',
    { headers: { Authorization: 'Bearer ' + token } }
  ).getContentText());
  var blob = null;
  if (meta.thumbnailLink) {
    var res = UrlFetchApp.fetch(meta.thumbnailLink.replace(/=s\d+$/, '=s' + CONFIG.IMAGE_SIZE), {
      headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
    });
    if (res.getResponseCode() === 200 && /^image\//.test(res.getHeaders()['Content-Type'] || '')) blob = res.getBlob();
  }
  if (!blob) blob = DriveApp.getFileById(fileId).getBlob();
  var type = blob.getContentType();
  var ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' }[type];
  if (!ext) throw new Error('対応していない画像形式です: ' + type + '（ファイルID ' + fileId + '）');
  return { bytes: blob.getBytes(), ext: ext };
}

/** 複数ファイルを1回の commit で保存する（Git Data API） */
function commitFiles_(files, message) {
  for (var attempt = 0; attempt < 3; attempt++) {
    var ref = github_('GET', '/git/ref/heads/' + CONFIG.BRANCH);
    var baseCommit = github_('GET', '/git/commits/' + ref.object.sha);
    var tree = Object.keys(files).map(function (path) {
      var f = files[path];
      var blob = f.text != null
        ? github_('POST', '/git/blobs', { content: f.text, encoding: 'utf-8' })
        : github_('POST', '/git/blobs', { content: f.base64, encoding: 'base64' });
      return { path: path, mode: '100644', type: 'blob', sha: blob.sha };
    });
    var newTree = github_('POST', '/git/trees', { base_tree: baseCommit.tree.sha, tree: tree });
    var commit = github_('POST', '/git/commits', { message: message, tree: newTree.sha, parents: [ref.object.sha] });
    try {
      github_('PATCH', '/git/refs/heads/' + CONFIG.BRANCH, { sha: commit.sha });
      return;
    } catch (err) {
      // 他の commit が先に入った（fast-forward できない）場合は作り直す
      if (attempt === 2 || String(err).indexOf('422') === -1) throw err;
    }
  }
}

function github_(method, path, body, accept) {
  var res = UrlFetchApp.fetch('https://api.github.com/repos/' + CONFIG.REPO + path, {
    method: method,
    contentType: 'application/json',
    payload: body ? JSON.stringify(body) : undefined,
    headers: {
      Authorization: 'Bearer ' + prop_('GITHUB_TOKEN'),
      Accept: accept === 'raw' ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    },
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code >= 300) throw new Error('GitHub API ' + method + ' ' + path + ' → ' + code + ': ' + res.getContentText().slice(0, 300));
  return accept === 'raw' ? res.getContentText('UTF-8') : JSON.parse(res.getContentText());
}

/** 「完了シート」の見出し行に合わせて1行追加する */
function appendDoneRow_(values) {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')
    || FormApp.openById(CONFIG.FORM_ID).getDestinationId();
  var sheet = SpreadsheetApp.openById(id).getSheetByName(CONFIG.DONE_SHEET_NAME);
  if (!sheet) throw new Error('シート「' + CONFIG.DONE_SHEET_NAME + '」が見つかりません');
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  sheet.appendRow(headers.map(function (h) {
    var v = values[String(h).trim()];
    return v === undefined ? '' : v;
  }));
}

function slack_(text) {
  UrlFetchApp.fetch(prop_('SLACK_WEBHOOK_URL'), {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ text: text })
  });
}

function prop_(name) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  if (!v) throw new Error('スクリプトプロパティ ' + name + ' が設定されていません');
  return v;
}

/** HTML に差し込む文字をエスケープ（社名の & や " で HTML が崩れないように） */
function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Slack の本文で特別な意味を持つ & < > をエスケープ */
function slackEsc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** 基調色は #RRGGBB / #RGB / CSSの色名だけ受け付ける（それ以外はデフォルト色） */
function normalizeColor_(s) {
  s = String(s).trim();
  if (/^#?[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(s)) return s.charAt(0) === '#' ? s : '#' + s;
  if (/^[a-zA-Z]+$/.test(s)) return s;
  return '';
}
