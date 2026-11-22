#!/usr/bin/env bash
# 配信用の外部ライブラリを node_modules から src/client/vendor/ にコピーする(npm install 後に自動で走る)。
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p src/client/vendor
cp node_modules/swiper/swiper-bundle.min.js  src/client/vendor/swiper.vendor.js
cp node_modules/swiper/swiper-bundle.min.css src/client/vendor/swiper.vendor.css
echo "vendor: swiper $(node -p 'require("swiper/package.json").version')"
