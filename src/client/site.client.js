/* 公開面のクライアント JS(メインビジュアルのスライドと紙面サンプルのモーダル)。/assets/site.js として配信する */
(function () {
  "use strict";

  // シェアの URL は books.428lab.net で組んである。workers.dev などで動いているあいだは表示中の origin に差し替える
  var origin = location.origin;
  document.querySelectorAll("[data-share-origin]").forEach(function (box) {
    var canon = box.getAttribute("data-share-origin");
    if (!canon || canon === origin) return;
    box.querySelectorAll("a").forEach(function (a) {
      a.href = a.href.split(encodeURIComponent(canon)).join(encodeURIComponent(origin)).split(encodeURI(canon)).join(origin).split(canon).join(origin);
    });
  });

  // メインビジュアル: 画像が読めないスライドは外し、1 枚も残らなければ段ごと隠す
  function initMainVisual() {
    var el = document.querySelector(".js-mv");
    if (!el) return;
    var hero = el.closest(".p-index-hero");
    var imgs = Array.prototype.slice.call(el.querySelectorAll("img"));
    var pending = imgs.length;
    var start = function () {
      var slides = el.querySelectorAll(".swiper-slide");
      if (slides.length === 0) {
        if (hero) hero.hidden = true;
        return;
      }
      if (typeof Swiper === "undefined") return;
      var many = slides.length > 1;
      // 旧サイトと同じ設定: fade(crossFade)、loop、3 秒ごと、マウスを乗せると止まる
      new Swiper(el, {
        slidesPerView: 1,
        loop: many,
        effect: "fade",
        fadeEffect: { crossFade: true },
        autoplay: many ? { delay: 3000, disableOnInteraction: false, pauseOnMouseEnter: true } : false,
      });
    };
    if (pending === 0) return start();
    imgs.forEach(function (img) {
      var done = function (ok) {
        if (!ok) {
          var slide = img.closest(".swiper-slide");
          if (slide) slide.remove();
        }
        if (--pending === 0) start();
      };
      if (img.complete) done(img.naturalWidth > 0);
      else {
        img.addEventListener("load", function () { done(true); }, { once: true });
        img.addEventListener("error", function () { done(false); }, { once: true });
      }
    });
  }

  // 紙面サンプル: ボタンでモーダルを開き、中の Swiper で前後に送る。モーダルごとに独立させる
  function initSamples() {
    document.querySelectorAll(".js-sample").forEach(function (root) {
      var modal = root.querySelector(".modal");
      var slider = root.querySelector(".swiper");
      if (!modal || !slider) return;
      var swiper = null;
      var opener = null;
      var open = function (e) {
        opener = e.currentTarget;
        modal.classList.add("is-active");
        // 閉じた状態(opacity 0)でも幅は取れるが、開いたときに測り直す
        if (!swiper && typeof Swiper !== "undefined") {
          swiper = new Swiper(slider, {
            loop: slider.querySelectorAll(".swiper-slide").length > 1,
            navigation: { nextEl: root.querySelector(".swiper-button-next"), prevEl: root.querySelector(".swiper-button-prev") },
            spaceBetween: 10,
          });
        } else if (swiper) swiper.update();
        var btn = root.querySelector(".modal__close-btn");
        if (btn) btn.focus();
      };
      var close = function () {
        modal.classList.remove("is-active");
        if (opener) opener.focus();
      };
      root.querySelectorAll(".modalOpen").forEach(function (b) { b.addEventListener("click", open); });
      root.querySelectorAll(".modalClose").forEach(function (b) {
        b.addEventListener("click", close);
        b.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); close(); }
        });
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && modal.classList.contains("is-active")) close();
      });
    });
  }

  initMainVisual();
  initSamples();
})();
