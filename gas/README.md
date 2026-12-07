# 英語HP自動生成（GAS版）

Zapier で行っていた「フォーム回答 → Slack通知 → HP生成・公開 → Slack通知 → スプレッドシート登録」を、Google Apps Script（`Code.gs`）で行います。

- 画像はフォームの持ち主の権限で Drive から直接読み込み、`images/clients/{slug}/` に保存します。**Drive の共有設定は「制限付き」で問題ありません。**
- HTML と画像は、1回の commit で `league-jp/hp-en` の `main` に保存されます。

## 初回セットアップ（フォームの持ち主のアカウントで行う）

### 1. コードを貼る
Apps Script プロジェクトを開き、`コード.gs` の中身を `gas/Code.gs` の内容に置き換えて保存します。

### 2. GitHub のトークンを作る
GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token

- Resource owner：`league-jp`
- Repository access：Only select repositories → `league-jp/hp-en`
- Permissions → Repository permissions → **Contents：Read and write**
- 有効期限は組織のルールに合わせる（期限が切れると生成が止まるので、期限前に作り直す）

組織の設定によっては、league-jp の管理者の承認が必要です。

### 3. Slack の Incoming Webhook を作る
Slack アプリの Incoming Webhooks で、通知先チャンネルの Webhook URL を発行します。

### 4. スクリプトプロパティを設定
Apps Script の「プロジェクトの設定」→「スクリプト プロパティ」に追加します。

| プロパティ | 値 |
|---|---|
| `GITHUB_TOKEN` | 2 で作ったトークン |
| `SLACK_WEBHOOK_URL` | 3 で作った Webhook URL |
| `SPREADSHEET_ID` | （任意）「League｜英語HP作成フォーム 回答」の ID。省略するとフォームの回答先スプレッドシートを使う |

### 5. 質問タイトルを確認
エディタで `listQuestions` を実行し、ログに出る質問タイトルが `Code.gs` の `QUESTIONS` と一致しているか確認します（初回は権限の承認画面が出ます）。

### 6. 動作確認
`runForLatestResponse` を実行すると、一番新しい回答でHPを作り直し、Slack 通知とスプレッドシート登録まで行います（同じ slug のページは上書きされます）。

### 7. トリガー登録と Zapier の停止
`setupTrigger` を1回実行すると、以降はフォーム送信時に自動で動きます。**Zapier の Zap は必ずオフにしてください**（両方動くと二重に生成・通知されます）。

## うまく動かないとき
Apps Script の「実行数」画面にエラーが出ます。よくある原因：
- `GitHub API ... 401/403`：トークンの期限切れ、または権限不足
- `スクリプトプロパティ ... が設定されていません`：手順4の設定漏れ
- `シート「完了シート」が見つかりません`：シート名の変更、または `SPREADSHEET_ID` の誤り
