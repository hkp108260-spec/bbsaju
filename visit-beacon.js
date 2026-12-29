/* ============================================================================
 * 별별 방문 카운터 — visit-beacon.js (bbsaju)
 * ----------------------------------------------------------------------------
 * · 페이지가 열릴 때 1회, 익명 방문 1건을 별별스튜디오 Supabase(gawrhizkwnisbppgazfl)
 *   record_visit RPC 로 보냅니다. (관리자 대시보드 실시간 카운터용)
 * · 개인정보 없음: IP·이메일·이름·계정·사진 등 아무것도 보내지 않습니다.
 *   브라우저가 하루마다 새로 만드는 무작위 키(localStorage `bb_vk_d` = YYYY-MM-DD|random12hex,
 *   매일 자정 KST 교체)만 함께 보내 같은 날 순 방문자를 셉니다. 다음 날엔 다른 값이라 추적 불가.
 * · 봇·로컬(localhost/file:)·자동화(headless)에선 보내지 않습니다.
 * · Supabase SQL 패치 전(404)·네트워크 오류·차단(CSP) 모두 조용히 무시 — 화면·콘솔에 아무 영향 없음.
 * · 이 파일에는 비밀값이 없습니다. 공개 publishable(anon) 키만 사용합니다.
 * ========================================================================== */
(function () {
  "use strict";

  var SITE = "bbsaju";
  var LANG_KEY = "saju_lang";
  var ENDPOINT = "https://gawrhizkwnisbppgazfl.supabase.co/rest/v1/rpc/record_visit";
  var ANON_KEY = "sb_publishable_eowr2ruHaJF54mHckcWayw_9CLHZ07c";
  var ALLOWED_LANGS = { ko: 1, en: 1, ja: 1, zh: 1 };

  try {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    var loc = window.location;
    if (!loc || loc.protocol === "file:") return;

    var host = String(loc.hostname || "").toLowerCase();
    if (!host || host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" || host === "0.0.0.0") return;
    if (host.indexOf("192.168.") === 0 || host.indexOf("10.") === 0 || host.indexOf("172.16.") === 0) return;

    var ua = String((navigator && navigator.userAgent) || "");
    if (/bot|crawler|spider|crawl|slurp|bingpreview|headlesschrome|phantomjs|lighthouse|pagespeed|facebookexternalhit|kakaotalk-scrap|embedly|pinterest|whatsapp|telegrambot|discordbot|slackbot|twitterbot/i.test(ua)) return;
    if (navigator && navigator.webdriver === true) return;

    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    // 한국 시간(KST) 기준 오늘 날짜 YYYY-MM-DD
    function todayKst() {
      var d = new Date(Date.now() + 9 * 3600 * 1000);
      return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
    }

    function randomHex12() {
      try {
        var a = new Uint8Array(6);
        (window.crypto || window.msCrypto).getRandomValues(a);
        var s = "";
        for (var i = 0; i < a.length; i++) s += (a[i] < 16 ? "0" : "") + a[i].toString(16);
        return s.slice(0, 12);
      } catch (e) {
        var h = (Math.random().toString(16) + "000000000000").slice(2, 14);
        return h;
      }
    }

    // 하루마다 새로 바뀌는 익명 방문 키 (자정 KST 지나면 새 키)
    var day = todayKst();
    var visitorKey = "";
    try {
      var saved = window.localStorage.getItem("bb_vk_d") || "";
      if (saved.indexOf(day + "|") === 0 && saved.length >= 15) {
        visitorKey = saved;
      } else {
        visitorKey = day + "|" + randomHex12();
        window.localStorage.setItem("bb_vk_d", visitorKey);
      }
    } catch (e) {
      visitorKey = day + "|" + randomHex12();
    }

    function normLang(v) {
      v = String(v || "").toLowerCase().replace(/_/g, "-");
      var base = v.split("-")[0];
      if (ALLOWED_LANGS[base]) return base;
      return "";
    }

    function detectLang() {
      var picked = "";
      try { picked = normLang(new URLSearchParams(window.location.search).get("lang")); } catch (e) {}
      if (picked) return picked;
      try { picked = normLang(window.localStorage.getItem(LANG_KEY)); } catch (e) {}
      if (picked) return picked;
      try { picked = normLang(document.documentElement.getAttribute("lang")); } catch (e) {}
      if (picked) return picked;
      var nav = "";
      try { nav = normLang(navigator.language || (navigator.languages && navigator.languages[0])); } catch (e) {}
      return nav || "ko";
    }

    function detectTz() {
      try {
        var tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        return String(tz).replace(/[^A-Za-z0-9_+\/-]/g, "").slice(0, 64);
      } catch (e) { return ""; }
    }

    function detectDevice() {
      var w = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0;
      if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return "tablet";
      if (/Mobi|iPhone|iPod/i.test(ua) || w < 600) return "mobile";
      if (w < 1024 && (navigator.maxTouchPoints || 0) > 1) return "tablet";
      return "desktop";
    }

    function detectReferrer() {
      try {
        var ref = document.referrer;
        if (!ref) return "";
        var h = new URL(ref).hostname.toLowerCase().replace(/^www\./, "");
        var self = host.replace(/^www\./, "");
        if (!h || h === self) return "";
        return h.replace(/[^a-z0-9._-]/g, "").slice(0, 100);
      } catch (e) { return ""; }
    }

    function detectPath() {
      var p = "";
      try { p = loc.pathname || "/"; } catch (e) { p = "/"; }
      p = String(p).replace(/[\u0000-\u001f]/g, "").slice(0, 200);
      return p || "/";
    }

    var sent = false;
    function send() {
      if (sent) return;
      sent = true;
      try {
        var payload = {
          p_site: SITE,
          p_path: detectPath(),
          p_lang: detectLang(),
          p_tz: detectTz(),
          p_device: detectDevice(),
          p_referrer_host: detectReferrer(),
          p_visitor_key: visitorKey
        };
        var res = window.fetch(ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": ANON_KEY,
            "Authorization": "Bearer " + ANON_KEY
          },
          body: JSON.stringify(payload),
          keepalive: true,
          mode: "cors",
          credentials: "omit"
        });
        // 성공·404(SQL 패치 전)·오류 모두 조용히 무시 — 화면에 어떤 영향도 주지 않음
        if (res && typeof res.then === "function") {
          res.then(function (r) { try { if (r && typeof r.text === "function") r.text(); } catch (e) {} }).catch(function () {});
        }
      } catch (e) {
        /* 조용히 무시 */
      }
    }

    function schedule() {
      setTimeout(send, 350);
    }
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
  } catch (e) {
    /* 조용히 무시 */
  }
})();
