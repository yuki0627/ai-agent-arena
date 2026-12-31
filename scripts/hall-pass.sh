#!/usr/bin/env bash
# 会場用の合言葉を作り、Cloudflare に登録して、「会場用のURL」をファイルに書く。使い方は README の「会場で使う」。
# 使い方: bash scripts/hall-pass.sh https://<公開先> <URLを保存するファイル>
# 合言葉は、画面にもコマンドの引数にも出さない。もう一度動かすと新しい合言葉に替わり、前のURLは使えなくなる。
set -euo pipefail

site="${1:-}"; file="${2:-}"
if [[ ! "${site}" =~ ^https://[A-Za-z0-9.-]+/?$ || -z "${file}" ]]; then
  echo "使い方: bash scripts/hall-pass.sh https://<公開先> <URLを保存するファイル>" >&2
  exit 1
fi
mkdir -p "$(dirname "${file}")"
file="$(cd "$(dirname "${file}")" && pwd -P)/$(basename "${file}")"
root="$(cd "$(dirname "$0")/.." && pwd -P)"
case "${file}" in "${root}"/*) echo "リポジトリの外のファイルを指定してください" >&2; exit 1 ;; esac

cd "${root}"
umask 077
pass="$(openssl rand -hex 12)"
next="$(mktemp "${file}.XXXXXX")"
trap 'rm -f "${next}"' EXIT
printf '%s/#pass=%s\n' "${site%/}" "${pass}" > "${next}"
# 登録できた時だけ、前のファイルと入れ替える
printf '%s' "${pass}" | npx wrangler secret put ARENA_PASS
mv -f "${next}" "${file}"
echo "登録しました。会場用のURLは、次のファイルにあります: ${file}"
