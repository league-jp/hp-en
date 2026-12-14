#!/usr/bin/env bash
# GitHub Pages の配信内容が、リポジトリのファイルと一致しているかを点検する。
# 空や不一致のページがあれば Pages の公開処理をやり直し、結果を Slack に通知する。
#
# 環境変数
#   REPO               owner/name（例 league-jp/hp-en）
#   GH_TOKEN           gh コマンド用のトークン（Pages の write 権限が必要）
#   SLACK_WEBHOOK_URL  通知先（未設定なら通知しない）
#   INITIAL_WAIT       点検を始める前に待つ秒数（公開直後の反映待ち）
#   DRY_RUN=1          点検だけ行い、やり直しと通知はしない
set -uo pipefail

BASE="https://league-jp.github.io/hp-en"
TARGETS=(sites docs template images logos)

# 公開済みのコミットのファイルと、公開サイトの中身を比べ、一致しないパスを出力する
check() {
  local commit p want got
  commit=$(gh api "repos/$REPO/pages/builds/latest" --jq .commit) || { echo "公開状況を取得できませんでした" >&2; return 2; }
  git cat-file -e "$commit" 2>/dev/null || git fetch -q origin "$commit"
  while IFS= read -r p; do
    want=$(git show "$commit:$p" | sha256sum | cut -d' ' -f1)
    got=$(curl -sfL --retry 2 -H 'Accept-Encoding: identity' "$BASE/$p?healthcheck=$RANDOM$RANDOM" | sha256sum | cut -d' ' -f1)
    [ "$want" = "$got" ] || echo "$p"
  done < <(git ls-tree -r --name-only "$commit" -- "${TARGETS[@]}" | grep -v '/\.gitkeep$')
}

# 公開直後の古いキャッシュを誤検知しないよう、間隔をあけて数回確かめる
check_settled() {
  local tries=$1 wait=$2 bad
  for ((i = 1; i <= tries; i++)); do
    bad=$(check) || return 2
    [ -z "$bad" ] && return 0
    [ "$i" -lt "$tries" ] && sleep "$wait"
  done
  printf '%s\n' "$bad"
  return 1
}

notify() {
  [ -n "${SLACK_WEBHOOK_URL:-}" ] || { echo "（Slack 未設定のため通知なし）"; return; }
  jq -n --arg text "$1" '{text: $text}' | curl -sf -X POST -H 'Content-Type: application/json' -d @- "$SLACK_WEBHOOK_URL" >/dev/null
}

wait_for_build() {
  local status
  for ((i = 0; i < 60; i++)); do
    status=$(gh api "repos/$REPO/pages/builds/latest" --jq .status)
    case "$status" in
      built) return 0 ;;
      errored) return 1 ;;
    esac
    sleep 10
  done
  return 1
}

sleep "${INITIAL_WAIT:-0}"

bad=$(check_settled 3 120)
rc=$?
if [ $rc -eq 0 ]; then
  echo "全ファイルが一致しています"
  exit 0
elif [ $rc -eq 2 ]; then
  exit 1
fi

echo "一致しないファイル:"; printf '  %s\n' $bad
[ "${DRY_RUN:-}" = "1" ] && exit 1
found="$bad"

for attempt in 1 2; do
  echo "公開処理をやり直します（${attempt}回目）"
  gh api -X POST "repos/$REPO/pages/builds" >/dev/null || break
  sleep 15
  wait_for_build || echo "公開処理が完了しませんでした"
  sleep 60
  bad=$(check_settled 3 60) && {
    notify "$(printf '✅ 英語HP（hp-en）の公開ページの不具合を自動で直しました。\n公開サイトの中身が空、またはリポジトリと違っていたファイル：\n%s\n\nGitHub Pages の公開処理をやり直し、すべて一致したことを確認済みです。' "$(printf '• %s\n' $found)")"
    echo "直りました"
    exit 0
  }
done

notify "$(printf '⚠️ 英語HP（hp-en）の公開ページに不具合があり、自動では直りませんでした。確認をお願いします。\n公開サイトの中身が空、またはリポジトリと違っているファイル：\n%s\n\n点検の記録：%s' "$(printf '• %s\n' $bad)" "${RUN_URL:-}")"
exit 1
