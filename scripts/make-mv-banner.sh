#!/usr/bin/env bash
# トップのメインビジュアル用の画像を表紙から作る(デザイナーの画像ができるまでの代用)。
# 使い方: scripts/make-mv-banner.sh <本の id> "<タイトル>" "<ラベル(例: 技術書典21 新刊)>"
# 出力: inbox/site/mv/<id>-pc.png(1600x680)と <id>-sp.png(800x1019)。表紙は inbox/covers/<id>.(png|jpg|webp) を使う。
# ヘッドレスの Google Chrome で HTML を描いて撮る。作ったら scripts/upload-pdfs.sh site で R2 に置く。
set -euo pipefail
cd "$(dirname "$0")/.."
ID=${1:?本の id}; TITLE=${2:?タイトル}; LABEL=${3:-}
COVER=""
for ext in png jpg jpeg webp; do [ -f "inbox/covers/$ID.$ext" ] && COVER="inbox/covers/$ID.$ext" && break; done
[ -n "$COVER" ] || { echo "inbox/covers/$ID.* がありません" >&2; exit 1; }
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
mkdir -p inbox/site/mv
render() { # <pc|sp> <幅> <高さ>
  local kind=$1 w=$2 h=$3
  cat > "$TMP/$kind.html" <<HTML
<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:#f6f3ec;font-family:"Hiragino Sans","Noto Sans JP",sans-serif;color:#3d3935}
body{position:relative}
.bg{position:absolute;inset:0;background:
 radial-gradient(circle at 85% 20%,rgba(251,198,0,.35),transparent 42%),
 radial-gradient(circle at 10% 90%,rgba(216,0,17,.18),transparent 45%),
 radial-gradient(circle at 70% 95%,rgba(0,101,176,.18),transparent 40%)}
.wrap{position:absolute;inset:0;display:flex;align-items:center;gap:64px;padding:0 96px;box-sizing:border-box}
.sp .wrap{flex-direction:column;justify-content:center;gap:28px;padding:56px 56px}
img{box-shadow:0 18px 40px rgba(0,0,0,.25);border-radius:4px}
.pc img{height:560px}
.sp img{height:560px}
.text{min-width:0}
.sp .text{text-align:center}
.label{display:inline-block;background:#D80011;color:#fff;font-weight:700;font-size:28px;padding:6px 18px;border-radius:999px;letter-spacing:.04em}
h1{margin:18px 0 0;font-size:64px;line-height:1.2;font-weight:800;letter-spacing:.01em}
.sp h1{font-size:44px;margin-top:14px}
.brand{margin-top:22px;font-size:24px;font-weight:700;color:#0065B0;letter-spacing:.12em}
</style><body class="$kind"><div class="bg"></div><div class="wrap">
<img src="file://$PWD/$COVER" alt="">
<div class="text">${LABEL:+<span class="label">$LABEL</span>}<h1>$TITLE</h1><div class="brand">四谷ラボ BOOKS</div></div>
</div></body>
HTML
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --user-data-dir="$TMP/prof" \
    --window-size="$w,$h" --virtual-time-budget=3000 --screenshot="$PWD/inbox/site/mv/$ID-$kind.png" "file://$TMP/$kind.html" >"$TMP/chrome-$kind.log" 2>&1 \
    || { echo "Chrome が失敗しました:" >&2; tail -5 "$TMP/chrome-$kind.log" >&2; exit 1; }
  echo "inbox/site/mv/$ID-$kind.png"
}
render pc 1600 680
render sp 800 1019
