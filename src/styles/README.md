# 公開面のスタイル

旧サイト books.428lab.net(428lab/books、Astro)の `src/css` をそのまま持ってきたもの(FLOCSS 風の構成)。
`npm run build:css` で `src/client/site.css` にコンパイルし、Worker が `/assets/site.css` として配信する。
SCSS を直したら必ずビルドし直す(コンパイル結果もコミットする)。
