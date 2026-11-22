#!/usr/bin/env bash
# 隣のリポジトリから表紙と PDF を inbox/ に集める(inbox/ はコミットしない)。
# 表紙: inbox/covers/<book>.png|jpg  PDF: inbox/pdf/<book>.pdf
# 使い方: scripts/prepare-inbox.sh
set -euo pipefail
cd "$(dirname "$0")/.."
P=~/Project
mkdir -p inbox/covers inbox/pdf

cover_from_pdf() { # <front-cover.pdf> <out.png>
  pdftoppm -png -r 72 -singlefile "$1" "${2%.png}"
}
cover_from_png() { # <in.png> <out.png>  幅 600px に縮める
  sips -Z 900 "$1" --out "$2" >/dev/null
}
cover_from_jpg() { # <in.jpg> <out.jpg>
  sips -Z 900 "$1" --out "$2" >/dev/null
}

# 表紙(21 と 18 の cover.png は古いので front-cover.pdf から起こす)
cover_from_pdf "$P/techbookfest-21/covers/front-cover.pdf" inbox/covers/tbf21.png
cover_from_png "$P/techbookfest-20/covers/cover.png"       inbox/covers/tbf20.png
cover_from_png "$P/techbookfest-19/covers/cover.png"       inbox/covers/tbf19.png
cover_from_pdf "$P/techbookfest-18/covers/front-cover.pdf" inbox/covers/tbf18.png
for n in 14 15 16 17; do
  cover_from_jpg "$P/techbookfest-qr/thumbnails/tbf$n.jpg" "inbox/covers/tbf$n.jpg"
done

# PDF(コピーせずシンボリックリンク。原本はリポジトリに入れない)
ln -sf "$P/techbookfest-21/ebook.pdf" inbox/pdf/tbf21.pdf
ln -sf "$P/techbookfest-20/ebook.pdf" inbox/pdf/tbf20.pdf
ln -sf "$P/techbookfest-19/ebook.pdf" inbox/pdf/tbf19.pdf
for n in 14 15 16 17 18; do
  ln -sf "$P/techbookfest-qr/books/tbf$n.pdf" "inbox/pdf/tbf$n.pdf"
done
[ -f "$P/techbookfest-21-sub/main.pdf" ] && ln -sf "$P/techbookfest-21-sub/main.pdf" inbox/pdf/tbf21-sheet.pdf

ls -la inbox/covers inbox/pdf
