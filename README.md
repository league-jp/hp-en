# hp-en

## 英語HP自動生成の流れ

1. クライアントがフォームに回答
   → 自動で英語HPが作成される
2. Slackで社内通知が来る
3. クライアントに確認して完了（修正があればClaude Codeで対応、手順は下記「修正対応の手順（Claude Code）」を参照）
4. 移管依頼があれば対応

## このリポジトリの役割

- **メイン**：クライアントからフォームで申し込みがあったら自動でHPを生成し、Slackへ通知する
  - フォームリンク：https://forms.gle/tYcisLbQMpKqvDWr5
- **サブ**：生成したHPをクライアント管理へ移行する際のスキル置き場

## 自動生成の仕組み（GAS）

Googleフォーム → Google Apps Script（GAS）→ このリポジトリ → GitHub Pages → Slack通知

- フォームの回答をきっかけに、GAS が `template/site-template-master.html` の `[[TOKEN]]` に回答を差し込み、`sites/{URL用の会社名}.html` と画像（`images/clients/{URL用の会社名}/`）を1回の commit で保存する
- GAS はフォームの持ち主のアカウントで動いている。コードは `gas/Code.gs`、初回セットアップは `gas/README.md` を参照
- **テンプレートを直すと、以降に生成されるページすべてに反映される**（生成済みの `sites/*.html` は自動では直らない）
- 以前は Zapier で生成していた。GAS に移行済みなので、Zapier の Zap はオンにしない（両方動くと二重に生成・通知される）

## ファイル構成

| パス | 中身 |
|---|---|
| `sites/{slug}.html` | 各クライアントのHP |
| `images/clients/{slug}/` | 各クライアントの画像（`logo`・`ceo`・`hero`・`about`・`services`） |
| `images/`・`logos/` | 全クライアント共通の画像（未提出時の代わりの画像、パートナーロゴなど） |
| `template/site-template-master.html` | 自動生成に使うテンプレート（`template/index.html` も同じ内容にしておく） |
| `gas/` | 自動生成の GAS のコードと設定手順 |
| `.github/` | 公開ページの自動点検（下記） |

## 公開ページの自動点検（GitHub Actions）

GitHub Pages の公開処理が「成功」なのに、一部のページが空（0バイト）で公開される不具合があったため（2026年12月）、自動で点検している。

- 公開処理が終わった直後と、その1時間後の2回、公開サイトの中身とリポジトリのファイル（`sites/`・`docs/`・`template/`・`images/`・`logos/`）が一致しているかを確認する
- 一致しないファイルがあれば、GitHub Pages の公開処理を自動でやり直し、結果を Slack に通知する（異常がなければ通知しない）
- 通知先はリポジトリの Settings → Secrets and variables → Actions の `SLACK_WEBHOOK_URL`
- 手動で点検したいときは、GitHub の Actions タブ →「Pages health check」→「Run workflow」

## クライアントから移管依頼があった際の手順リンク

- 社内手順書：https://league-jp.github.io/hp-en/docs/domain-migration-guide.html
- クライアント依頼手順書：https://league-jp.github.io/hp-en/docs/client-domain-migration-request.html

## 修正対応の手順（Claude Code）

クライアントから文言・ロゴなどの修正依頼があったとき、Claude Codeを使えば誰でも対応できます。特定の担当者（竹安）に依存しません。

### 事前準備（初回のみ）

1. GitHub（league-jp organization）へのアクセス権があることを確認する
2. ローカルPCにgitをインストールする
3. Claude Codeを使えるようにする
4. gitに自分の名前・メールアドレスを登録する（未設定だとコミット時にエラーになる）
   ```bash
   git config --global user.name "自分の名前"
   git config --global user.email "自分のメールアドレス"
   ```

### 修正対応の流れ

1. Claude Codeを起動し、このリポジトリをclone、またはclone済みのフォルダを開く
   ```bash
   git clone https://github.com/league-jp/hp-en.git
   ```
2. 対象のクライアントのHPファイル（`sites/〇〇.html`）を伝え、どこをどう直したいかをチャットで指示する
   - 例：「`sites/studionika.html` の社名を『STUDIO NIKA, Inc.』から『STUDIO NIKA』に直して」
   - スクリーンショットを貼って「この赤枠の部分を直して」のように伝えるとより正確
   - ロゴや写真を差し替えたい場合は画像ファイルをチャットに添付する（`images/clients/{slug}/` の画像が置き換わる）
3. Claude Codeが修正し、ブラウザで修正後の見た目を見せてくれるので確認する
   - おかしければ「ここが違う」と伝えて直してもらう
4. 問題なければ「コミットして、pushして」と伝える
   - Claude Codeがgitの変更内容を見せてくれるので、意図した修正だけになっているか確認してから進める
5. 1〜2分後、GitHub Pages に自動反映される

### 依頼の内容ごとの直し先

| 依頼 | 直すところ |
|---|---|
| 1つのHPの文言・画像 | `sites/{slug}.html`、`images/clients/{slug}/` |
| これから作るHP全部のデザイン・文言 | `template/site-template-master.html`（`template/index.html` も同じ内容に） |
| フォームの質問、Slack通知の文面、生成の処理 | `gas/Code.gs` を直して commit し、Apps Script にも貼り直す（フォームの持ち主のアカウントで作業） |

- テンプレートに新しい `[[TOKEN]]` を足すときは、**先に GAS を更新して Apps Script に貼り直してから**テンプレートを push する（逆の順番だと、新しいページに `[[TOKEN]]` の文字がそのまま出る）
- 共通画像（`images/`・`logos/`）は、GitHubの画面で名前を変更しない。名前変更で中身が空になったことがあるため、最初から正しいファイル名でアップロードする
- テスト用に作ったページは、`sites/{slug}.html` と `images/clients/{slug}/` を両方削除する

### 困ったとき

- GitHubの権限がない／pushできない場合は、league-jp organizationの管理者にアクセス権を依頼する
- どのファイルがどのクライアントのHPか分からない場合は、Slack通知やGoogleフォームの回答内容からクライアント名・ドメイン名で `sites/` 配下を検索する
- フォームに回答があったのにHPが作られない・Slack通知が来ない場合は、Apps Script の「実行数」画面のエラーを確認する（よくある原因は `gas/README.md` の「うまく動かないとき」）
