#!/usr/bin/env bash
# inbox/ の表紙・紙面サンプル・サイト画像・PDF を R2 に置く。既定はローカル(wrangler dev が読む .wrangler/state)。
# 使い方: scripts/upload-pdfs.sh [--local|--remote] [covers|samples|site|pdf|all]
#   --remote は本番バケット。wrangler whoami でアカウントを確認してから。
set -euo pipefail
cd "$(dirname "$0")/.."
BUCKET=books-files
MODE=--local
WHAT=all
for a in "$@"; do
  case "$a" in
    --local|--remote) MODE=$a ;;
    covers|samples|site|pdf|all) WHAT=$a ;;
    *) echo "unknown arg: $a" >&2; exit 1 ;;
  esac
done

put() { # <key> <file>
  local ct
  case "$2" in
    *.pdf) ct=application/pdf ;;
    *.png) ct=image/png ;;
    *.jpg|*.jpeg) ct=image/jpeg ;;
    *.webp) ct=image/webp ;;
    *.svg) ct=image/svg+xml ;;
    *.ico) ct=image/x-icon ;;
    *) ct=application/octet-stream ;;
  esac
  echo "put $1  <- $2"
  npx wrangler r2 object put "$BUCKET/$1" --file "$2" --content-type "$ct" "$MODE" >/dev/null
}

if [ "$WHAT" = covers ] || [ "$WHAT" = all ]; then
  for f in inbox/covers/*; do [ -f "$f" ] && put "covers/$(basename "$f")" "$f"; done
fi
if [ "$WHAT" = samples ] || [ "$WHAT" = all ]; then
  for f in inbox/samples/*/*.webp; do [ -f "$f" ] && put "samples/$(basename "$(dirname "$f")")/$(basename "$f")" "$f"; done
fi
if [ "$WHAT" = site ] || [ "$WHAT" = all ]; then
  # ロゴ・アイコン・背景・OGP・favicon・メインビジュアル(inbox/site/ 配下をそのままの相対パスで site/ に)
  find inbox/site -type f ! -name .DS_Store | while read -r f; do put "site/${f#inbox/site/}" "$f"; done
fi
if [ "$WHAT" = pdf ] || [ "$WHAT" = all ]; then
  for f in inbox/pdf/*.pdf; do [ -e "$f" ] && put "pdf/$(basename "$f")" "$f"; done
fi
echo done
