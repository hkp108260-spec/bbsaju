/* ============================================================================
 * 별별사주 (bbsaju.com) — Supabase Auth (Google / Kakao / Email) + Referral
 * Ticket live-DB client patch
 * ----------------------------------------------------------------------------
 * PROJECT: gawrhizkwnisbppgazfl (https://gawrhizkwnisbppgazfl.supabase.co)
 *   The SUPABASE_URL / SUPABASE_ANON_KEY constants below are filled in with the
 *   project's public Publishable key (sb_publishable_...). That key is meant
 *   for browsers; the private service_role / sb_secret_... key is NEVER used.
 *
 * HOW IT IS WIRED IN (already done in byeolbyeol-saju-web/index.html):
 *   1. The two constants below hold the project URL + public Publishable key
 *      (or set, BEFORE this script runs:
 *        window.BBSAJU_SUPABASE_CONFIG = { url: "https://xxxx.supabase.co", anonKey: "..." };
 *      )
 *   2. One line right before </body>, AFTER the main inline <script>:
 *        <script src="auth-client-patch.js"></script>
 *      (This file loads supabase-js 2.121.0 from the jsDelivr CDN itself, pinned
 *       to an exact version with a SHA-384 Subresource Integrity hash —
 *       verified working with sb_publishable_ keys. When bumping the version,
 *       update SUPABASE_JS_VERSION / SUPABASE_JS_CDN / SUPABASE_JS_SRI together.)
 *
 * GRACEFUL FALLBACK (unconfigured keys OR offline, e.g. an embedded mini-app)
 *   Nothing on the page is changed until supabase-js has loaded successfully.
 *   If the keys are placeholders the script returns at once; if the CDN script
 *   cannot load (mini-app runs offline) it logs one line and leaves the page's
 *   original localStorage "preview" UI 100% untouched.
 *
 * WHAT IT DOES WHEN CONFIGURED
 *   • signInWithOAuth({ provider: 'google' | 'kakao', options: { redirectTo } })
 *   • signInWithOtp({ email })  — magic-link email login (inline email form in
 *     the existing login modal)
 *   • client.auth.signOut()     — account menu on the header button
 *   • Saves ?ref=CODE in localStorage before the OAuth round-trip and calls the
 *     SECURITY DEFINER RPC claim_referral(code) right after the session returns
 *   • Header 로그인 button shows avatar + nickname and opens a small account
 *     menu (name / email / ticket count / 로그아웃)
 *   • The 990원 별 나눠주기 modal reads live DB values:
 *       ref_code, tickets, invites_sent, joined friends (referrals count)
 *     Link copy / share call increment_invites_sent(); manual code entry calls
 *     claim_referral(); signed-out users are politely asked to log in first.
 *
 * LOCALIZATION: ko / en / ja / zh-TW (reads the site's localStorage "saju_lang").
 * ========================================================================== */
(function () {
  "use strict";

  /* ────────────────────────────────────────────────────────────────────────
   * 1. CONFIG — fill these in
   * ──────────────────────────────────────────────────────────────────────── */
  var SUPABASE_URL = "https://gawrhizkwnisbppgazfl.supabase.co";
  var SUPABASE_ANON_KEY = "sb_publishable_eowr2ruHaJF54mHckcWayw_9CLHZ07c";
  // ── Supabase JS SDK — exact version pin + Subresource Integrity (security R5) ──
  //  • Do NOT use the floating "@2" path here: jsDelivr rewrites/minifies that file
  //    on the fly, so its bytes (and any SRI hash) can change without notice.
  //  • The URL below is the immutable, exact-version UMD bundle (2.121.0).
  //  • To upgrade: bump SUPABASE_JS_VERSION + SUPABASE_JS_CDN, then recompute the hash
  //      curl -sL "<SUPABASE_JS_CDN>" | openssl dgst -sha384 -binary | openssl base64 -A
  //    and write "sha384-<value>" into SUPABASE_JS_SRI. A mismatch makes the browser
  //    refuse the script (login falls back to preview mode) — always test after a bump.
  var SUPABASE_JS_VERSION = "2.121.0";
  var SUPABASE_JS_CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js";
  var SUPABASE_JS_SRI = "sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p";
  var CANONICAL_SITE = "https://bbsaju.com/";
  var PENDING_REF_KEY = "bbsaju_pending_ref";

  var override = (typeof window !== "undefined" && window.BBSAJU_SUPABASE_CONFIG) || null;
  var usingOverride = !!(override && override.url && override.anonKey);
  if (usingOverride) {
    SUPABASE_URL = String(override.url);
    SUPABASE_ANON_KEY = String(override.anonKey);
  }

  function isConfigured() {
    if (usingOverride) return true;
    var urlOk = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(String(SUPABASE_URL)) &&
      !/__|your|placeholder|xxxx/i.test(String(SUPABASE_URL));
    var keyOk = typeof SUPABASE_ANON_KEY === "string" &&
      SUPABASE_ANON_KEY.length >= 20 &&
      !/__|your|placeholder|xxxx/i.test(SUPABASE_ANON_KEY);
    return urlOk && keyOk;
  }

  var api = { configured: false, ready: false, sdkLoaded: false, activated: false, version: "1.0.0" };
  if (typeof window !== "undefined") window.BBSajuAuth = api;

  if (!isConfigured()) {
    console.info("[bbsaju-auth] Supabase keys are not filled in yet — preview fallback mode stays active.");
    return;
  }
  api.configured = true;

  /* ────────────────────────────────────────────────────────────────────────
   * 2. Localized strings (ko / en / ja / zh-TW)
   * ──────────────────────────────────────────────────────────────────────── */
  var I18N = {
    ko: {
      loginBtn: "로그인",
      loginCta: "카카오 · Google 간편 로그인",
      welcomeBack: "환영해요, {name}님!",
      loginNote: "Google · 카카오 계정으로 안전하게 로그인할 수 있어요. 이메일은 로그인 링크로 전송돼요.",
      ticketLoginRequired: "로그인 후 확인",
      ticketNoteLive: "출시 전 무료 미리보기예요. 로그인한 계정에 초대 기록과 ⭐ 별이 안전하게 저장되고, 친구가 내 링크로 처음 로그인하면 서로 1개씩 적립돼요! (초대 링크로 신규 첫 로그인 완료 기준 · 하루 최대 5명 · 매일 자정 초기화 · 누적 제한 없음 · 내 계정당 1회 등록)",
      ticketNoteCapped: "오늘 초대 5명을 모두 채웠어요! 매일 자정에 다시 받을 수 있어요. 내 링크로 새로 로그인한 친구는 여전히 990원 별 1개를 받아요.",
      ticketLinkSignedOut: "로그인 후 내 초대 링크가 만들어져요",
      loginRequired: "로그인 후 이용할 수 있어요",
      naverSoon: "네이버 로그인은 준비 중이에요. 카카오나 Google로 로그인해 주세요.",
      invalidCode: "초대 코드를 정확히 입력해 주세요",
      selfReferral: "내 초대 코드는 입력할 수 없어요",
      alreadyRedeemed: "이미 초대 코드를 사용했어요",
      cycleNotAllowed: "이미 내가 초대한 친구의 코드는 추가로 등록할 수 없어요",
      redeemed: "초대 코드 확인 완료! 990원 별 1개를 받았어요 🎁",
      linkCopied: "링크가 복사됐어요!",
      linkFail: "링크를 복사하지 못했어요",
      shareCopied: "메시지가 복사됐어요! SNS에 붙여넣어 주세요",
      kakaoCopied: "메시지가 복사됐어요! 카카오톡에 붙여넣어 주세요",
      smsCopied: "메시지가 복사됐어요! 문자 앱에 붙여넣어 주세요",
      copyFail: "복사하지 못했어요. 아래 문구를 길게 눌러 복사해 주세요.",
      shareTitle: "별별사주 · 990원 무료 별 선물",
      shareText: "별별사주 990원 무료 별 선물했어요! 🎁 아래 링크로 들어오면 {nyYear} 신년운세·연애운·궁합을 무료로 볼 수 있어요.",
      otpPlaceholder: "이메일 주소",
      otpSend: "로그인 링크 받기",
      otpSending: "보내는 중…",
      otpSent: "로그인 링크를 이메일로 보냈어요! 메일함을 확인해 주세요.",
      otpInvalid: "이메일 주소를 정확히 입력해 주세요",
      otpError: "메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.",
      signedOut: "로그아웃했어요",
      signOut: "로그아웃",
      myTicketsLine: "내 ⭐ 별 {n}개",
      defaultName: "친구",
      loginFailed: "로그인에 실패했어요. 다시 시도해 주세요.",
      genericError: "잠시 문제가 생겼어요. 다시 시도해 주세요.",
      loading: "확인 중…",
      pillFmt: "보유 {n}개",
      pillOne: "보유 1개",
      ownerFreeBadge: "👑 대표자 무료",
      ownerFreeLine: "👑 대표자 무제한 무료",
      accountMenuAria: "{name}님 계정 메뉴"
    },
    en: {
      loginBtn: "Log in",
      loginCta: "Sign in with Google",
      welcomeBack: "Welcome, {name}!",
      loginNote: "Sign in safely with Google. Email sign-in sends a login link to your inbox.",
      ticketLoginRequired: "Log in to view",
      ticketNoteLive: "Pre-launch free preview. Your invites and ⭐ Stars are saved securely to your account — when a friend logs in for the first time via your link, you both get 1 Star! (New first-time login via link · Up to 5 friends/day · Resets daily at midnight (KST) · No lifetime cap · One claim per account.)",
      ticketNoteCapped: "You've reached today's limit of 5 friends! It resets daily at midnight (KST). Friends who log in via your link still receive 1 free Star.",
      ticketLinkSignedOut: "Your invite link appears after you log in",
      loginRequired: "Please log in first",
      naverSoon: "Naver login is coming soon. Please use Kakao or Google.",
      invalidCode: "Enter the invite code exactly",
      selfReferral: "You can't enter your own invite code",
      alreadyRedeemed: "An invite code has already been redeemed",
      cycleNotAllowed: "You can't also redeem a code from someone you already invited",
      redeemed: "Invite code confirmed! You received 1 Star 🎁",
      linkCopied: "Link copied!",
      linkFail: "Couldn't copy the link",
      shareCopied: "Message copied! Paste it into any SNS app.",
      kakaoCopied: "Message copied! Paste it into KakaoTalk.",
      smsCopied: "Message copied! Paste it into your messaging app.",
      copyFail: "Couldn't copy. Long-press the text below to copy it.",
      shareTitle: "ByeolByeol Saju · Free Star Gift",
      shareText: "I'm gifting you a free Star on ByeolByeol Saju! 🎁 Open the link to view your {nyYear} New Year fortune, love fortune and compatibility for free.",
      otpPlaceholder: "Email address",
      otpSend: "Send login link",
      otpSending: "Sending…",
      otpSent: "Login link sent! Please check your inbox.",
      otpInvalid: "Enter a valid email address",
      otpError: "Couldn't send the email. Please try again shortly.",
      signedOut: "Logged out",
      signOut: "Log out",
      myTicketsLine: "My Stars: {n}",
      defaultName: "Friend",
      loginFailed: "Sign-in failed. Please try again.",
      genericError: "Something went wrong. Please try again.",
      loading: "Checking…",
      pillFmt: "{n} Stars",
      pillOne: "1 Star",
      ownerFreeBadge: "👑 Owner · Free",
      ownerFreeLine: "👑 Owner · Unlimited free",
      accountMenuAria: "Account menu for {name}"
    },
    ja: {
      loginBtn: "ログイン",
      loginCta: "Googleでログイン",
      welcomeBack: "ようこそ、{name}さん！",
      loginNote: "Googleアカウントで安全にログインできます。メールはログインリンクで送信されます。",
      ticketLoginRequired: "ログイン後に確認",
      ticketNoteLive: "リリース前の無料プレビューです。ログインしたアカウントに招待履歴と ⭐ 星が安全に保存され、友だちがあなたのリンクで初めてログインすると、お互いに1個ずつもらえます！（新規初回ログイン完了時 · 1日最大5人 · 毎日0時リセット · 累計上限なし · 1アカウント1回まで）",
      ticketNoteCapped: "今日の招待5人に達しました！毎日0時にリセットされます。リンクから新しくログインした友だちは、今も星を1個受け取れます。",
      ticketLinkSignedOut: "ログイン後に招待リンクが表示されます",
      loginRequired: "ログインしてからご利用ください",
      naverSoon: "NAVERログインは準備中です。KakaoかGoogleでログインしてください。",
      invalidCode: "招待コードを正確に入力してください",
      selfReferral: "自分の招待コードは入力できません",
      alreadyRedeemed: "すでに招待コードを使用しています",
      cycleNotAllowed: "すでに招待した友だちのコードは追加で登録できません",
      redeemed: "招待コード確認完了！星を1個受け取りました 🎁",
      linkCopied: "リンクをコピーしました！",
      linkFail: "リンクをコピーできませんでした",
      shareCopied: "メッセージをコピーしました！SNSに貼り付けてください。",
      kakaoCopied: "メッセージをコピーしました！KakaoTalkに貼り付けてください。",
      smsCopied: "メッセージをコピーしました！メッセージアプリに貼り付けてください。",
      copyFail: "コピーできませんでした。下の文を長押ししてコピーしてください。",
      shareTitle: "星々四柱 · 星のプレゼント",
      shareText: "星々四柱の星をプレゼント！🎁 下のリンクから、{nyYear}年の新年運勢・恋愛運・相性を無料で見られます。",
      otpPlaceholder: "メールアドレス",
      otpSend: "ログインリンクを受け取る",
      otpSending: "送信中…",
      otpSent: "ログインリンクをメールで送信しました！受信箱をご確認ください。",
      otpInvalid: "メールアドレスを正確に入力してください",
      otpError: "メールを送信できませんでした。少し時間をおいて再度お試しください。",
      signedOut: "ログアウトしました",
      signOut: "ログアウト",
      myTicketsLine: "私の星 {n}個",
      defaultName: "友だち",
      loginFailed: "ログインに失敗しました。もう一度お試しください。",
      genericError: "問題が発生しました。もう一度お試しください。",
      loading: "確認中…",
      pillFmt: "保有 {n}個",
      pillOne: "保有 1個",
      ownerFreeBadge: "👑 オーナー無料",
      ownerFreeLine: "👑 オーナー・無制限無料",
      accountMenuAria: "{name}さんのアカウントメニュー"
    },
    zh: {
      loginBtn: "登入",
      loginCta: "使用 Google 快速登入",
      welcomeBack: "歡迎，{name}！",
      loginNote: "可用 Google 帳號安全登入。Email 會以登入連結寄送。",
      ticketLoginRequired: "登入後查看",
      ticketNoteLive: "上市前免費預覽。邀請紀錄與 ⭐ 星星會安全儲存在你的登入帳號中，朋友透過你的連結首次登入，雙方各得 1 顆星！（透過邀請連結完成首次註冊登入 · 每天最多5位 · 每日午夜重置 · 無累計上限 · 每個帳號限領一次）",
      ticketNoteCapped: "今天的5位邀請已達上限！每日午夜重置。用你的連結首次登入的朋友仍可獲得 1 顆星星。",
      ticketLinkSignedOut: "登入後就會產生你的邀請連結",
      loginRequired: "請先登入",
      naverSoon: "Naver 登入準備中，請使用 Kakao 或 Google。",
      invalidCode: "請正確輸入邀請碼",
      selfReferral: "不能輸入自己的邀請碼",
      alreadyRedeemed: "已經使用過邀請碼了",
      cycleNotAllowed: "已邀請過的朋友之邀請碼無法再兌換",
      redeemed: "邀請碼確認完成！已獲得 1 顆星星 🎁",
      linkCopied: "已複製連結！",
      linkFail: "無法複製連結",
      shareCopied: "已複製訊息！請貼到 SNS 傳送。",
      kakaoCopied: "已複製訊息！請貼到 KakaoTalk 傳送。",
      smsCopied: "已複製訊息！請貼到簡訊 App 傳送。",
      copyFail: "無法複製。請長按下方文字複製。",
      shareTitle: "星辰八字 · 星星禮物",
      shareText: "送你一顆星辰八字星星！🎁 點開下方連結，就能免費查看 {nyYear} 新年運勢、戀愛運與八字合盤。",
      otpPlaceholder: "Email 地址",
      otpSend: "寄送登入連結",
      otpSending: "寄送中…",
      otpSent: "登入連結已寄出！請查看信箱。",
      otpInvalid: "請正確輸入 Email 地址",
      otpError: "無法寄送郵件，請稍後再試。",
      signedOut: "已登出",
      signOut: "登出",
      myTicketsLine: "我的星星 {n} 顆",
      defaultName: "朋友",
      loginFailed: "登入失敗，請再試一次。",
      genericError: "發生問題，請再試一次。",
      loading: "確認中…",
      pillFmt: "持有 {n} 顆",
      pillOne: "持有 1 顆",
      ownerFreeBadge: "👑 代表免費",
      ownerFreeLine: "👑 代表・無限免費",
      accountMenuAria: "{name} 的帳號選單"
    }
  };

  function currentLang() {
    var lang = "ko";
    try { lang = localStorage.getItem("saju_lang") || "ko"; } catch (e) {}
    if (!I18N[lang]) lang = "ko";
    return lang;
  }

  /* 신년운세 시즌: 11월 1일부터 다음 해가 대상 연도 (본문 앱과 같은 규칙) */
  function getTargetNewYear() {
    var d = new Date();
    return d.getMonth() >= 10 ? d.getFullYear() + 1 : d.getFullYear();
  }

  function tt(key, vars) {
    var table = I18N[currentLang()] || I18N.ko;
    var s = table[key];
    if (typeof s !== "string") s = I18N.ko[key];
    if (typeof s !== "string") return key;
    if (s.indexOf("{nyYear}") !== -1) s = s.replace(/\{nyYear\}/g, String(getTargetNewYear()));
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, function (m, k) {
      return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m;
    });
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 3. Small helpers
   * ──────────────────────────────────────────────────────────────────────── */
  var REF_CODE_RE = /^BB[A-HJ-NP-Z2-9]{4}$/;   // same alphabet as public.generate_ref_code()
  var REFERRAL_DAILY_CAP = 5;                  // referrer earns at most 5 referral tickets per day, KST 00:00 reset (same as SQL claim_referral)
  var REFERRAL_TICKET_CAP = REFERRAL_DAILY_CAP; // backwards-compatible alias
  function kstDateKey(now) {
    var t = new Date((now ? now.getTime() : Date.now()) + 9 * 3600 * 1000);
    return t.toISOString().slice(0, 10);
  }
  function kstDayStartIso() {
    // KST 00:00 today as a timestamptz string for Supabase filters
    return kstDateKey() + "T00:00:00+09:00";
  }

  /* ── 👑 대표자 무제한 무료 프리패스 ─────────────────────────────────────────
     신뢰 근거는 오직 Supabase 로그인 세션뿐이다.
     - URL 파라미터·localStorage·쿼리 값은 절대 보지 않는다.
     - session.user.email(소문자)이 허용 목록에 있고, email_confirmed_at이 있거나
       OAuth(Google·카카오) 인증 세션일 때만 true.
     - access_token이 있는 실제 세션만 인정한다. */
  var OWNER_EMAILS = ["hkp108260@gmail.com", "bbsaju.help@gmail.com", "help.bbstudio@gmail.com"];

  function sessionOwnerEmail(sess) {
    var u = (sess && sess.user) || null;
    if (!u || !u.email) return "";
    return String(u.email).trim().toLowerCase();
  }
  function sessionIsOAuth(sess) {
    var u = (sess && sess.user) || null;
    if (!u) return false;
    var meta = u.app_metadata || {};
    var provider = String(meta.provider || "").toLowerCase();
    if (provider && provider !== "email" && provider !== "phone") return true;
    var ids = Array.isArray(u.identities) ? u.identities : [];
    for (var i = 0; i < ids.length; i++) {
      var p = String((ids[i] && ids[i].provider) || "").toLowerCase();
      if (p && p !== "email" && p !== "phone") return true;
    }
    return false;
  }
  function isVerifiedOwnerSession(sess) {
    var u = (sess && sess.user) || null;
    if (!u || !sess.access_token) return false;
    var email = sessionOwnerEmail(sess);
    if (!email || OWNER_EMAILS.indexOf(email) === -1) return false;
    if (!(u.email_confirmed_at || u.confirmed_at) && !sessionIsOAuth(sess)) return false;
    return true;
  }
  function isOwnerAccount() {
    return isVerifiedOwnerSession(session);
  }

  function normalizeRefCode(raw) {
    return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function isValidRefCode(code) {
    return REF_CODE_RE.test(String(code || ""));
  }
  function clearChildren(el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
  }
  function storeGet(key) {
    try { return localStorage.getItem(key) || ""; } catch (e) { return ""; }
  }
  function storeSet(key, value) {
    try { localStorage.setItem(key, String(value)); } catch (e) {}
  }
  function storeRemove(key) {
    try { localStorage.removeItem(key); } catch (e) {}
  }

  function showToast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    if (showToast._timer) clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { el.classList.remove("show"); }, 2200);
  }

  function siteUrl() {
    var host = String(location.hostname || "").toLowerCase();
    if (host === "bbsaju.com" || host === "www.bbsaju.com") return CANONICAL_SITE;
    var p = location.pathname || "/";
    return location.origin + p;
  }

  function readRefParam() {
    try {
      var code = normalizeRefCode(new URLSearchParams(location.search).get("ref") || "");
      return isValidRefCode(code) ? code : "";
    } catch (e) { return ""; }
  }

  function cleanUrl() {
    try {
      var url = new URL(location.href);
      var changed = false;
      if (url.searchParams.has("ref")) { url.searchParams.delete("ref"); changed = true; }
      if (url.hash && /(access_token|refresh_token|error_description|error_code|provider_token)=/.test(url.hash)) {
        url.hash = "";
        changed = true;
      }
      if (changed) history.replaceState(null, "", url.pathname + (url.search || "") + (url.hash || ""));
    } catch (e) {}
    // Hand the now-clean URL back to the page's history router (it deliberately skipped
    // replaceState at load while the OAuth / magic-link callback was still in the URL).
    try {
      if (typeof window !== "undefined" && typeof window.BBSajuAfterAuthUrlClean === "function") window.BBSajuAfterAuthUrlClean();
    } catch (e) {}
  }

  function captureUrlRefToPending() {
    var code = readRefParam();
    if (code) storeSet(PENDING_REF_KEY, code);
  }

  function getPendingRef() {
    var code = normalizeRefCode(storeGet(PENDING_REF_KEY));
    return isValidRefCode(code) ? code : "";
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 4. State
   * ──────────────────────────────────────────────────────────────────────── */
  var client = null;
  var session = null;
  var profile = null;        // { id, display_name, avatar_url, ref_code, referred_by, tickets, invites_sent }
  var joinedCount = 0;       // referrals where referrer_id = me (lifetime)
  var joinedToday = 0;       // referrals where referrer_id = me since KST 00:00 today (daily cap)
  var applySeq = 0;
  var claimBusy = false;
  var injectedClient = (typeof window !== "undefined" && window.BBSAJU_SUPABASE_CLIENT) || null;

  function isSignedIn() {
    return !!(session && session.user);
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 5. Injected styles (matches the pastel cream theme of 별별사주)
   * ──────────────────────────────────────────────────────────────────────── */
  function injectStyles() {
    if (document.getElementById("bbsAuthStyles")) return;
    var css = [
      ".top-login-btn.bbs-signed-in{display:inline-flex;align-items:center;gap:6px;padding:0 12px 0 6px;max-width:170px;}",
      ".bbs-avatar{position:relative;flex:0 0 auto;width:26px;height:26px;border-radius:50%;background:#FFF3D6;color:#7A4A12;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;overflow:hidden;border:1.5px solid rgba(255,255,255,0.85);}",
      ".bbs-avatar-lg{width:44px;height:44px;font-size:18px;border-color:rgba(200,130,60,0.25);}",
      ".bbs-avatar img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;border-radius:50%;}",
      ".bbs-avatar-initial{line-height:1;}",
      ".bbs-top-name{max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".bbs-account-menu{display:none;position:absolute;top:46px;right:0;width:236px;background:#FFFFFF;border-radius:18px;padding:14px;border:1px solid rgba(145,110,82,0.12);box-shadow:0 14px 34px rgba(44,35,32,0.18);z-index:70;}",
      ".bbs-account-menu.open{display:block;}",
      ".bbs-account-head{display:flex;align-items:center;gap:10px;}",
      ".bbs-account-meta{display:flex;flex-direction:column;min-width:0;flex:1;}",
      ".bbs-account-meta strong{font-size:14.5px;color:#2C2320;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".bbs-account-meta span{font-size:11.5px;color:#8C7A71;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".bbs-account-tickets{margin-top:10px;padding:8px 10px;border-radius:12px;background:#FFF6E6;color:#8A4E18;font-size:12.5px;font-weight:800;}",
      ".bbs-account-tickets.is-owner{background:linear-gradient(135deg,#FFF1C9,#FFE3EC);color:#7A3E12;border:1px solid rgba(217,134,50,0.35);}",
      ".bbs-signout-btn{width:100%;margin-top:10px;min-height:40px;border-radius:12px;border:1.5px solid rgba(200,130,60,0.35);background:#FFF4DC;color:#8A4E18;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer;}",
      ".bbs-email-form{display:flex;flex-direction:column;gap:8px;margin:10px 0 2px;}",
      ".bbs-email-form[hidden]{display:none;}",
      ".bbs-email-input{width:100%;min-height:44px;border-radius:12px;border:1.5px solid rgba(145,110,82,0.22);padding:0 12px;font-family:inherit;font-size:14px;color:#2C2320;background:#FFFFFF;}",
      ".bbs-email-submit{min-height:44px;border-radius:12px;border:0;background:#FFCF56;color:#2C2320;font-family:inherit;font-size:13.5px;font-weight:800;cursor:pointer;}",
      ".bbs-email-submit:disabled{opacity:0.6;cursor:default;}"
    ].join("");
    var style = document.createElement("style");
    style.id = "bbsAuthStyles";
    style.textContent = css;
    document.head.appendChild(style);
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 6. DOM builders
   * ──────────────────────────────────────────────────────────────────────── */
  function displayName() {
    if (profile && profile.display_name) return String(profile.display_name).slice(0, 40);
    var meta = (session && session.user && session.user.user_metadata) || {};
    var name = meta.full_name || meta.name || meta.nickname || meta.preferred_username || "";
    if (!name && session && session.user && session.user.email) {
      name = String(session.user.email).split("@")[0];
    }
    return String(name || tt("defaultName")).slice(0, 40);
  }

  function avatarUrl() {
    if (profile && profile.avatar_url) return String(profile.avatar_url);
    var meta = (session && session.user && session.user.user_metadata) || {};
    return String(meta.avatar_url || meta.picture || "");
  }

  function buildAvatarNode(large) {
    var wrap = document.createElement("span");
    wrap.className = "bbs-avatar" + (large ? " bbs-avatar-lg" : "");
    var initial = document.createElement("span");
    initial.className = "bbs-avatar-initial";
    var nm = displayName();
    initial.textContent = (nm ? nm.charAt(0) : "?").toUpperCase();
    wrap.appendChild(initial);

    var url = avatarUrl();
    if (url && /^https?:\/\//i.test(url)) {
      var img = document.createElement("img");
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.src = url;
      img.onerror = function () {
        if (img && img.parentNode) img.parentNode.removeChild(img);
      };
      wrap.appendChild(img);
    }
    return wrap;
  }

  function buildAccountMenu() {
    if (document.getElementById("bbsAccountMenu")) return;
    var topUtil = document.querySelector(".top-util");
    if (!topUtil) return;

    var menu = document.createElement("div");
    menu.id = "bbsAccountMenu";
    menu.className = "bbs-account-menu";
    menu.setAttribute("role", "menu");

    var head = document.createElement("div");
    head.className = "bbs-account-head";

    var avatarWrap = document.createElement("span");
    avatarWrap.id = "bbsAccountAvatar";

    var meta = document.createElement("div");
    meta.className = "bbs-account-meta";
    var nameEl = document.createElement("strong");
    nameEl.id = "bbsAccountName";
    var emailEl = document.createElement("span");
    emailEl.id = "bbsAccountEmail";
    meta.appendChild(nameEl);
    meta.appendChild(emailEl);

    head.appendChild(avatarWrap);
    head.appendChild(meta);

    var ticketsEl = document.createElement("div");
    ticketsEl.id = "bbsAccountTickets";
    ticketsEl.className = "bbs-account-tickets";

    var signOutBtn = document.createElement("button");
    signOutBtn.type = "button";
    signOutBtn.id = "bbsSignOutBtn";
    signOutBtn.className = "bbs-signout-btn";
    signOutBtn.setAttribute("role", "menuitem");

    menu.appendChild(head);
    menu.appendChild(ticketsEl);
    menu.appendChild(signOutBtn);
    topUtil.appendChild(menu);
  }

  function buildEmailForm() {
    if (document.getElementById("bbsEmailForm")) return;
    var body = document.querySelector("#loginSheet .login-body");
    if (!body) return;

    var form = document.createElement("form");
    form.id = "bbsEmailForm";
    form.className = "bbs-email-form";
    form.hidden = true;
    form.setAttribute("novalidate", "novalidate");   // use our localized validation toast

    var input = document.createElement("input");
    input.type = "email";
    input.id = "bbsEmailInput";
    input.className = "bbs-email-input";
    input.setAttribute("autocomplete", "email");
    input.setAttribute("inputmode", "email");
    input.setAttribute("required", "required");

    var btn = document.createElement("button");
    btn.type = "submit";
    btn.id = "bbsEmailSubmit";
    btn.className = "bbs-email-submit";

    form.appendChild(input);
    form.appendChild(btn);

    var note = body.querySelector(".login-demo-note");
    if (note) body.insertBefore(form, note);
    else body.appendChild(form);

    form.addEventListener("submit", onSubmitEmail);
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 7. Rendering
   * ──────────────────────────────────────────────────────────────────────── */
  function applyStaticTexts() {
    // Login modal: replace the old "preview" note with the live sign-in note.
    var note = document.querySelector("#loginSheet .login-demo-note");
    if (note) {
      note.removeAttribute("data-i18n");
      note.textContent = tt("loginNote");
    }
    // Naver is not part of this Supabase rollout — hide its button for now.
    var naverBtn = document.querySelector("#loginSheet .sns-naver");
    if (naverBtn) naverBtn.style.display = "none";

    // Ticket modal: replace the old "preview" note with the live DB note.
    // A signed-in referrer who already has 5 referrals today sees the cap-reached note.
    var ticketNote = document.querySelector("#shareTicketSheet .ticket-note");
    if (ticketNote) {
      var capped = isSignedIn() && (Number(joinedToday) || 0) >= REFERRAL_DAILY_CAP;
      ticketNote.removeAttribute("data-i18n");
      ticketNote.textContent = capped ? tt("ticketNoteCapped") : tt("ticketNoteLive");
    }

    // The home CTA used to say "미리보기". Use a DB-mode i18n key that the
    // site's own applyLang() does not know, so it leaves our text alone.
    var openBtn = document.getElementById("openLoginBtn");
    if (openBtn) openBtn.setAttribute("data-i18n", "bbsLoginCtaLive");

    var emailInput = document.getElementById("bbsEmailInput");
    if (emailInput) emailInput.placeholder = tt("otpPlaceholder");
    var emailBtn = document.getElementById("bbsEmailSubmit");
    if (emailBtn && !emailBtn.disabled) emailBtn.textContent = tt("otpSend");
  }

  function renderHeader() {
    var topBtn = document.getElementById("topLoginBtn");
    var openBtn = document.getElementById("openLoginBtn");
    var name = displayName();

    if (topBtn) {
      if (isSignedIn()) {
        topBtn.classList.add("bbs-signed-in");
        topBtn.removeAttribute("data-i18n");
        topBtn.setAttribute("aria-label", tt("accountMenuAria", { name: name }));
        topBtn.setAttribute("aria-haspopup", "menu");
        topBtn.setAttribute("aria-expanded", "false");
        clearChildren(topBtn);
        topBtn.appendChild(buildAvatarNode(false));
        var nameSpan = document.createElement("span");
        nameSpan.className = "bbs-top-name";
        nameSpan.textContent = name;
        topBtn.appendChild(nameSpan);
      } else {
        topBtn.classList.remove("bbs-signed-in");
        topBtn.setAttribute("data-i18n", "loginBtn");
        topBtn.removeAttribute("aria-label");
        topBtn.removeAttribute("aria-haspopup");
        topBtn.removeAttribute("aria-expanded");
        clearChildren(topBtn);
        topBtn.textContent = tt("loginBtn");
      }
    }

    if (openBtn) {
      openBtn.textContent = isSignedIn() ? tt("welcomeBack", { name: name }) : tt("loginCta");
    }
  }

  function renderAccountMenu() {
    var menu = document.getElementById("bbsAccountMenu");
    if (!menu) return;
    var nameEl = document.getElementById("bbsAccountName");
    var emailEl = document.getElementById("bbsAccountEmail");
    var avatarWrap = document.getElementById("bbsAccountAvatar");
    var ticketsEl = document.getElementById("bbsAccountTickets");
    var signOutBtn = document.getElementById("bbsSignOutBtn");

    if (nameEl) nameEl.textContent = displayName();
    if (emailEl) emailEl.textContent = (session && session.user && session.user.email) || "";
    if (avatarWrap) {
      clearChildren(avatarWrap);
      avatarWrap.appendChild(buildAvatarNode(true));
    }
    if (ticketsEl) {
      if (isOwnerAccount()) {
        ticketsEl.textContent = tt("ownerFreeLine");
        ticketsEl.classList.add("is-owner");
      } else {
        ticketsEl.textContent = profile ? tt("myTicketsLine", { n: Number(profile.tickets) || 0 }) : "";
        ticketsEl.classList.remove("is-owner");
      }
    }
    if (signOutBtn) signOutBtn.textContent = tt("signOut");
    menu.setAttribute("aria-label", tt("accountMenuAria", { name: displayName() }));
  }

  function renderTicketUI() {
    var pill = document.getElementById("ticketCountPill");
    var codeEl = document.getElementById("refCodeText");
    var linkEl = document.getElementById("refLinkText");
    var sentEl = document.getElementById("refSentCount");
    var joinedEl = document.getElementById("refJoinedCount");
    var ticketEl = document.getElementById("refTicketCount");
    var todayEl = document.getElementById("refTodayCount");

    if (!isSignedIn()) {
      if (pill) pill.textContent = tt("ticketLoginRequired");
      if (codeEl) codeEl.textContent = "------";
      if (linkEl) { linkEl.value = ""; linkEl.placeholder = tt("ticketLinkSignedOut"); }
      if (sentEl) sentEl.textContent = "–";
      if (joinedEl) joinedEl.textContent = "–";
      if (ticketEl) ticketEl.textContent = "–";
      if (todayEl) todayEl.textContent = "0/" + REFERRAL_DAILY_CAP;
      syncShareTargets();
      return;
    }

    if (linkEl) linkEl.placeholder = "";
    if (!profile) {
      if (pill) pill.textContent = tt("loading");
      if (codeEl) codeEl.textContent = "------";
      if (linkEl) linkEl.value = "";
      if (sentEl) sentEl.textContent = "–";
      if (joinedEl) joinedEl.textContent = "–";
      if (ticketEl) ticketEl.textContent = "–";
      if (todayEl) todayEl.textContent = "–";
      syncShareTargets();
      return;
    }

    var n = Number(profile.tickets) || 0;
    if (pill) pill.textContent = n === 1 ? tt("pillOne") : tt("pillFmt", { n: n });
    if (codeEl) codeEl.textContent = profile.ref_code || "------";
    if (linkEl) {
      linkEl.value = profile.ref_code
        ? (CANONICAL_SITE + "?ref=" + encodeURIComponent(profile.ref_code))
        : "";
    }
    if (sentEl) sentEl.textContent = String(Number(profile.invites_sent) || 0);
    if (joinedEl) joinedEl.textContent = String(Number(joinedCount) || 0);
    if (ticketEl) ticketEl.textContent = String(n);
    if (todayEl) todayEl.textContent = String(Number(joinedToday) || 0) + "/" + REFERRAL_DAILY_CAP;
    syncShareTargets();
  }

  function renderAllAuthUI() {
    applyStaticTexts();
    renderHeader();
    renderAccountMenu();
    renderTicketUI();
    // The welcome banner only belongs to a signed-in user who just claimed.
    if (!isSignedIn()) {
      var banner = document.getElementById("refWelcomeBanner");
      if (banner) banner.classList.remove("show");
    }
    notifyMySajuBar();
    notifyAuthChange();
  }

  // Tell the page (upsell badges etc.) whenever the verified owner state changes.
  function notifyAuthChange() {
    var owner = isOwnerAccount();
    try {
      document.documentElement.classList.toggle("bbs-owner-pass", owner);
    } catch (e) {}
    var detail = { signedIn: isSignedIn(), owner: owner };
    try {
      if (typeof window !== "undefined" && typeof window.BBSajuOnAuthChange === "function") {
        window.BBSajuOnAuthChange(detail);
      }
    } catch (e) {}
    try {
      if (typeof document !== "undefined" && typeof CustomEvent === "function") {
        document.dispatchEvent(new CustomEvent("bbsaju:authchange", { detail: detail }));
      }
    } catch (e) {}
  }

  // Tell the page's slim 'my saju' row whether the visitor is signed in or out.
  function notifyMySajuBar() {
    try {
      if (typeof window !== "undefined" && typeof window.BBSajuUpdateMySajuBar === "function") {
        window.BBSajuUpdateMySajuBar();
      }
    } catch (e) {}
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 8. Account menu open/close
   * ──────────────────────────────────────────────────────────────────────── */
  function openAccountMenu() {
    renderAccountMenu();
    var menu = document.getElementById("bbsAccountMenu");
    if (menu) menu.classList.add("open");
    var topBtn = document.getElementById("topLoginBtn");
    if (topBtn) topBtn.setAttribute("aria-expanded", "true");
  }
  function closeAccountMenu() {
    var menu = document.getElementById("bbsAccountMenu");
    if (menu) menu.classList.remove("open");
    var topBtn = document.getElementById("topLoginBtn");
    if (topBtn) topBtn.setAttribute("aria-expanded", "false");
  }
  function toggleAccountMenu() {
    var menu = document.getElementById("bbsAccountMenu");
    if (menu && menu.classList.contains("open")) closeAccountMenu();
    else openAccountMenu();
  }

  function openLoginModal() {
    var sheet = document.getElementById("loginSheet");
    if (sheet) sheet.classList.add("open");
  }
  function closeLoginSheet() {
    var sheet = document.getElementById("loginSheet");
    if (sheet) sheet.classList.remove("open");
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 9. Auth flows
   * ──────────────────────────────────────────────────────────────────────── */
  function handleSnsClick(btn) {
    if (btn.classList.contains("sns-kakao")) { startOAuth("kakao"); return; }
    if (btn.classList.contains("sns-google")) { startOAuth("google"); return; }
    if (btn.classList.contains("sns-email")) {
      var form = document.getElementById("bbsEmailForm");
      var show = !form || form.hidden;
      toggleEmailForm(show);
      return;
    }
    if (btn.classList.contains("sns-naver")) {
      showToast(tt("naverSoon"));
      return;
    }
  }

  function startOAuth(provider) {
    if (!client) { showToast(tt("genericError")); return; }
    captureUrlRefToPending();
    closeLoginSheet();
    var options = { redirectTo: siteUrl() };
    if (provider === "google") options.queryParams = { prompt: "select_account" };
    try {
      var p = client.auth.signInWithOAuth({ provider: provider, options: options });
      Promise.resolve(p).then(function (res) {
        if (res && res.error) {
          console.warn("[bbsaju-auth] signInWithOAuth error:", res.error);
          showToast(tt("loginFailed"));
        }
      }).catch(function (err) {
        console.warn("[bbsaju-auth] signInWithOAuth failed:", err);
        showToast(tt("loginFailed"));
      });
    } catch (err) {
      console.warn("[bbsaju-auth] signInWithOAuth threw:", err);
      showToast(tt("loginFailed"));
    }
  }

  function toggleEmailForm(show) {
    var form = document.getElementById("bbsEmailForm");
    if (!form) return;
    var willShow = typeof show === "boolean" ? show : form.hidden;
    form.hidden = !willShow;
    if (willShow) {
      var input = document.getElementById("bbsEmailInput");
      if (input) setTimeout(function () { try { input.focus(); } catch (e) {} }, 30);
    }
  }

  function onSubmitEmail(e) {
    if (e && e.preventDefault) e.preventDefault();
    var input = document.getElementById("bbsEmailInput");
    var btn = document.getElementById("bbsEmailSubmit");
    var email = input ? String(input.value || "").trim() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showToast(tt("otpInvalid")); return; }
    if (!client) { showToast(tt("genericError")); return; }

    if (btn) { btn.disabled = true; btn.textContent = tt("otpSending"); }
    captureUrlRefToPending();
    Promise.resolve()
      .then(function () {
        return client.auth.signInWithOtp({
          email: email,
          options: { emailRedirectTo: siteUrl(), shouldCreateUser: true }
        });
      })
      .then(function (res) {
        if (res && res.error) {
          console.warn("[bbsaju-auth] signInWithOtp error:", res.error);
          showToast(tt("otpError"));
        } else {
          showToast(tt("otpSent"));
          if (input) input.value = "";
          toggleEmailForm(false);
        }
      })
      .catch(function (err) {
        console.warn("[bbsaju-auth] signInWithOtp failed:", err);
        showToast(tt("otpError"));
      })
      .then(function () {
        if (btn) { btn.disabled = false; btn.textContent = tt("otpSend"); }
      });
  }

  function handleSignOut() {
    closeAccountMenu();
    var done = function () {
      session = null; profile = null; joinedCount = 0; joinedToday = 0; applySeq++;
      api.session = null;
      renderAllAuthUI();
      showToast(tt("signedOut"));
    };
    if (!client) { done(); return; }
    Promise.resolve()
      .then(function () { return client.auth.signOut(); })
      .catch(function (err) { console.warn("[bbsaju-auth] signOut failed:", err); })
      .then(done);
  }

  function refreshProfile(seq) {
    if (!client || !session || !session.user) return Promise.resolve();
    var uid = session.user.id;
    return Promise.resolve()
      .then(function () {
        return client.from("profiles")
          .select("id, display_name, avatar_url, ref_code, referred_by, tickets, invites_sent")
          .eq("id", uid)
          .maybeSingle();
      })
      .then(function (r) {
        if (seq !== applySeq) return null;
        if (r && r.error) console.warn("[bbsaju-auth] profile fetch error:", r.error.message || r.error);
        profile = (r && !r.error && r.data) ? r.data : null;
        return client.from("referrals")
          .select("id", { count: "exact", head: true })
          .eq("referrer_id", uid);
      })
      .then(function (c) {
        if (seq !== applySeq || !c) return;
        joinedCount = (typeof c.count === "number") ? c.count : 0;
        // Daily counter (KST 00:00 reset) for the 3-friends-a-day reward cap.
        return client.from("referrals")
          .select("id", { count: "exact", head: true })
          .eq("referrer_id", uid)
          .gte("created_at", kstDayStartIso());
      })
      .then(function (d) {
        if (seq !== applySeq || !d) return;
        joinedToday = (typeof d.count === "number") ? d.count : 0;
      })
      .catch(function (err) {
        console.warn("[bbsaju-auth] refreshProfile failed:", err);
      });
  }

  function applySession(newSession) {
    applySeq++;
    var seq = applySeq;
    session = newSession || null;
    api.session = session;
    if (!session) {
      profile = null; joinedCount = 0; joinedToday = 0;
      renderAllAuthUI();
      return Promise.resolve();
    }
    return refreshProfile(seq).then(function () {
      if (seq !== applySeq) return;
      renderAllAuthUI();
      return processPendingRef();
    });
  }

  function refreshProfileAndUI() {
    applySeq++;
    var seq = applySeq;
    return refreshProfile(seq).then(function () {
      if (seq !== applySeq) return;
      renderAllAuthUI();
    });
  }

  function processPendingRef() {
    if (claimBusy) return Promise.resolve();
    if (!client || !isSignedIn()) return Promise.resolve();
    var code = getPendingRef();
    if (!code) return Promise.resolve();

    // Arriving through your own invite link: nothing to claim.
    if (profile && profile.ref_code === code) {
      storeRemove(PENDING_KEY_SAFE());
      return Promise.resolve();
    }

    claimBusy = true;
    return Promise.resolve()
      .then(function () {
        return client.rpc("claim_referral", { p_ref_code: code });
      })
      .then(function (res) {
        if (res && res.error) {
          // Network / transient error: keep the pending code for next time.
          console.warn("[bbsaju-auth] claim_referral error:", res.error.message || res.error);
          return;
        }
        var data = res ? res.data : null;
        if (!data || typeof data !== "object") return;
        if (data.ok) {
          storeRemove(PENDING_KEY_SAFE());
          if (profile && typeof data.tickets === "number") profile.tickets = data.tickets;
          return refreshProfileAndUI().then(function () {
            var banner = document.getElementById("refWelcomeBanner");
            if (banner) banner.classList.add("show");
          });
        }
        // Terminal answers — no reason to keep retrying this code.
        var msg = data.message;
        if (msg === "invalid_code" || msg === "self_referral" || msg === "already_redeemed" || msg === "cycle_not_allowed") {
          storeRemove(PENDING_KEY_SAFE());
        }
        if (msg === "self_referral") showToast(tt("selfReferral"));
        else if (msg === "already_redeemed") showToast(tt("alreadyRedeemed"));
        else if (msg === "cycle_not_allowed") showToast(tt("cycleNotAllowed"));
      })
      .catch(function (err) {
        console.warn("[bbsaju-auth] claim_referral failed:", err);
      })
      .then(function () { claimBusy = false; });
  }

  // Lazily replace PENDING_REF_KEY through a function (one place to change).
  function PENDING_KEY_SAFE() { return PENDING_REF_KEY; }

  function mapClaimError(message) {
    if (message === "invalid_code") return "invalidCode";
    if (message === "self_referral") return "selfReferral";
    if (message === "already_redeemed") return "alreadyRedeemed";
    if (message === "cycle_not_allowed") return "cycleNotAllowed";
    if (message === "auth_required") return "loginRequired";
    return "genericError";
  }

  function handleRedeemClick() {
    var input = document.getElementById("refCodeInput");
    var raw = input ? input.value : "";
    if (!requireLogin()) return;

    var code = normalizeRefCode(raw);
    if (!isValidRefCode(code)) { showToast(tt("invalidCode")); return; }
    if (profile && profile.ref_code === code) { showToast(tt("selfReferral")); return; }
    if (!client) { showToast(tt("genericError")); return; }

    var btn = document.getElementById("redeemRefBtn");
    if (btn) btn.disabled = true;

    Promise.resolve()
      .then(function () { return client.rpc("claim_referral", { p_ref_code: code }); })
      .then(function (res) {
        if (res && res.error) {
          console.warn("[bbsaju-auth] claim_referral error:", res.error.message || res.error);
          showToast(tt("genericError"));
          return;
        }
        var data = res ? res.data : null;
        if (!data || typeof data !== "object") { showToast(tt("genericError")); return; }
        if (data.ok) {
          if (input) input.value = "";
          if (profile && typeof data.tickets === "number") profile.tickets = data.tickets;
          showToast(tt("redeemed"));
          return refreshProfileAndUI();
        }
        showToast(tt(mapClaimError(data.message)));
      })
      .catch(function (err) {
        console.warn("[bbsaju-auth] claim_referral failed:", err);
        showToast(tt("genericError"));
      })
      .then(function () { if (btn) btn.disabled = false; });
  }

  function requireLogin() {
    if (isSignedIn()) return true;
    showToast(tt("loginRequired"));
    var ticketSheet = document.getElementById("shareTicketSheet");
    if (ticketSheet) ticketSheet.classList.remove("open");
    openLoginModal();
    return false;
  }

  function copyText(text) {
    return new Promise(function (resolve) {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(fallbackCopy(text)); });
        return;
      }
      resolve(fallbackCopy(text));
    });
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      ta.style.left = "-1000px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function showShareFallback(text) {
    var sm = document.getElementById("shareModal");
    var sft = document.getElementById("shareFallbackText");
    if (sm && sft) {
      sft.value = text;
      sm.classList.add("open");
      setTimeout(function () { try { sft.focus(); sft.select(); } catch (e) {} }, 80);
    }
  }

  function inviteUrl() {
    var code = profile && profile.ref_code;
    return code ? (CANONICAL_SITE + "?ref=" + encodeURIComponent(code)) : "";
  }

  function bumpInvites() {
    if (!client || !isSignedIn()) return Promise.resolve();
    return Promise.resolve()
      .then(function () { return client.rpc("increment_invites_sent"); })
      .then(function (res) {
        if (res && res.error) {
          console.warn("[bbsaju-auth] increment_invites_sent error:", res.error.message || res.error);
          return;
        }
        var data = res ? res.data : null;
        if (data && data.ok && profile && typeof data.invites_sent === "number") {
          profile.invites_sent = data.invites_sent;
        }
        renderTicketUI();
      })
      .catch(function (err) {
        console.warn("[bbsaju-auth] increment_invites_sent failed:", err);
      });
  }

  function isMobileDevice() {
    try {
      return /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent || "") ||
        ((navigator.maxTouchPoints || 0) > 1 && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches);
    } catch (e) { return false; }
  }

  function shareFullText(text, url) { return text + "\n" + url; }

  function shareTargetUrls() {
    var url = inviteUrl();
    var title = tt("shareTitle");
    var text = tt("shareText");
    var enc = encodeURIComponent;
    return {
      url: url,
      naver: "https://share.naver.com/web/shareView?url=" + enc(url) + "&title=" + enc(title),
      line: "https://social-plugins.line.me/lineit/share?url=" + enc(url),
      sms: "sms:?&body=" + enc(shareFullText(text, url))
    };
  }

  function syncShareTargets() {
    var targets = shareTargetUrls();
    var naver = document.getElementById("shareNaverBtn");
    if (naver) naver.href = targets.url ? targets.naver : "#";
    var line = document.getElementById("shareLineBtn");
    if (line) line.href = targets.url ? targets.line : "#";
    var sms = document.getElementById("shareSmsBtn");
    if (sms) sms.href = targets.url ? targets.sms : "#";
    // 🌍 언어별 공유 행(2026-12-30): 사이트 스크립트가 현재 언어·로그인 상태의 초대 링크로 다시 그린다
    if (typeof window !== "undefined" && typeof window.BBShareRowSync === "function") { try { window.BBShareRowSync(); } catch (e) {} }
  }

  function copyShareFallback(text, toastKey) {
    return copyText(text).then(function (ok) {
      if (ok) { showToast(tt(toastKey)); return bumpInvites(); }
      showShareFallback(text);
      showToast(tt("copyFail"));
      return null;
    });
  }

  function handleCopyRef() {
    if (!requireLogin()) return;
    var url = inviteUrl();
    if (!url) { showToast(tt("genericError")); return; }
    copyText(url).then(function (ok) {
      if (ok) {
        showToast(tt("linkCopied"));
        return bumpInvites();
      }
      showShareFallback(url);
      showToast(tt("linkFail"));
      return null;
    });
  }

  function handleShareRef() {
    if (!requireLogin()) return;
    var url = inviteUrl();
    if (!url) { showToast(tt("genericError")); return; }
    var title = tt("shareTitle");
    var text = tt("shareText");
    var full = shareFullText(text, url);

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      navigator.share({ title: title, text: text, url: url }).then(function () {
        return bumpInvites();
      }, function (err) {
        if (err && err.name === "AbortError") return;
        copyShareFallback(full, "shareCopied");
      });
      return;
    }
    copyShareFallback(full, "shareCopied");
  }

  function handleKakaoShare() {
    if (!requireLogin()) return;
    var url = inviteUrl();
    if (!url) { showToast(tt("genericError")); return; }
    var title = tt("shareTitle");
    var text = tt("shareText");
    var full = shareFullText(text, url);

    // No registered Kakao JS SDK key on this page: mobile opens the native share sheet
    // (KakaoTalk sits right at the top), desktop copies the message + link for pasting.
    if (isMobileDevice() && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      navigator.share({ title: title, text: text, url: url }).then(function () {
        return bumpInvites();
      }, function (err) {
        if (err && err.name === "AbortError") return;
        copyShareFallback(full, "kakaoCopied");
      });
      return;
    }
    copyShareFallback(full, "kakaoCopied");
  }

  function handleSmsShare(e) {
    if (!requireLogin()) { if (e) e.preventDefault(); return; }
    var url = inviteUrl();
    if (!url) { if (e) e.preventDefault(); showToast(tt("genericError")); return; }
    if (isMobileDevice()) {
      // Default sms:?&body=... anchor navigation opens the SMS app with the message prefilled.
      bumpInvites();
      return;
    }
    if (e) e.preventDefault();
    copyShareFallback(shareFullText(tt("shareText"), url), "smsCopied");
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 10. Event interception (capture phase, so the legacy preview handlers
   *     on the same buttons do not also fire)
   * ──────────────────────────────────────────────────────────────────────── */
  function onDocumentClickCapture(e) {
    var target = e.target;
    if (!target || !target.closest) return;

    if (target.closest(".lang-option")) {
      closeAccountMenu();
      setTimeout(renderAllAuthUI, 0);
      return;
    }

    if (target.closest("#bbsAccountMenu")) {
      if (target.closest("#bbsSignOutBtn")) {
        e.preventDefault();
        e.stopPropagation();
        handleSignOut();
        return;
      }
      e.stopPropagation();
      return;
    }

    var snsBtn = target.closest("[data-sns]");
    if (snsBtn) {
      e.preventDefault();
      e.stopPropagation();
      handleSnsClick(snsBtn);
      return;
    }

    if (target.closest("#topLoginBtn")) {
      if (isSignedIn()) {
        e.preventDefault();
        e.stopPropagation();
        toggleAccountMenu();
      }
      // signed out: fall through to the site's handler that opens the login modal
      return;
    }

    if (target.closest("#openLoginBtn")) {
      if (isSignedIn()) {
        e.preventDefault();
        e.stopPropagation();
        toggleAccountMenu();
      }
      return;
    }

    if (target.closest("#openShareTicketBtn")) {
      // Let the site open the modal, then overwrite its local preview values.
      setTimeout(renderTicketUI, 0);
      return;
    }

    // 🌍 언어별 공유 버튼(data-share) — 사이트 공유 행이 언어마다 다시 그려지므로 여기서 capture 단계로 가로챈다
    var shareChip = target.closest("#shareTicketSheet [data-share]");
    if (shareChip) {
      var chipKind = shareChip.getAttribute("data-share");
      if (chipKind === "copy") { e.preventDefault(); e.stopPropagation(); handleCopyRef(); return; }
      if (chipKind === "more") { e.preventDefault(); e.stopPropagation(); handleShareRef(); return; }
      if (chipKind === "kakao") { e.preventDefault(); e.stopPropagation(); handleKakaoShare(); return; }
      if (chipKind === "sms") {
        if (!isSignedIn()) { e.preventDefault(); e.stopPropagation(); requireLogin(); return; }
        e.stopPropagation();
        if (isMobileDevice()) {
          if (!inviteUrl()) { e.preventDefault(); showToast(tt("genericError")); return; }
          bumpInvites();
          return;
        }
        e.preventDefault();
        handleSmsShare(e);
        return;
      }
      // 외부 메신저 링크(네이버·라인·왓츠앱·텔레그램·X·FB)
      if (!isSignedIn()) { e.preventDefault(); e.stopPropagation(); requireLogin(); return; }
      if (!inviteUrl()) { e.preventDefault(); e.stopPropagation(); showToast(tt("genericError")); return; }
      e.stopPropagation();
      bumpInvites();
      return;
    }

    if (target.closest("#copyRefLinkBtn")) {
      e.preventDefault();
      e.stopPropagation();
      handleCopyRef();
      return;
    }
    if (target.closest("#shareTicketBtn")) {
      e.preventDefault();
      e.stopPropagation();
      handleShareRef();
      return;
    }
    if (target.closest("#shareKakaoBtn")) {
      e.preventDefault();
      e.stopPropagation();
      handleKakaoShare();
      return;
    }
    if (target.closest("#shareNaverBtn") || target.closest("#shareLineBtn")) {
      if (!isSignedIn()) {
        e.preventDefault();
        e.stopPropagation();
        requireLogin();
        return;
      }
      if (!inviteUrl()) {
        e.preventDefault();
        e.stopPropagation();
        showToast(tt("genericError"));
        return;
      }
      e.stopPropagation();
      bumpInvites();
      return;
    }
    if (target.closest("#shareSmsBtn")) {
      if (!isSignedIn()) {
        e.preventDefault();
        e.stopPropagation();
        requireLogin();
        return;
      }
      e.stopPropagation();
      if (isMobileDevice()) {
        if (!inviteUrl()) { e.preventDefault(); showToast(tt("genericError")); return; }
        bumpInvites();
        return;
      }
      e.preventDefault();
      handleSmsShare(e);
      return;
    }
    if (target.closest("#redeemRefBtn")) {
      e.preventDefault();
      e.stopPropagation();
      handleRedeemClick();
      return;
    }

    if (target.closest("#loginSheet") || target.closest("#shareTicketSheet")) {
      return;
    }

    if (isAccountMenuOpen()) closeAccountMenu();
  }

  function isAccountMenuOpen() {
    var menu = document.getElementById("bbsAccountMenu");
    return !!(menu && menu.classList.contains("open"));
  }

  function onDocumentKeydownCapture(e) {
    if (e.key === "Escape" && isAccountMenuOpen()) closeAccountMenu();
  }

  var listenersBound = false;
  function bindInterceptors() {
    if (listenersBound) return;
    listenersBound = true;
    document.addEventListener("click", onDocumentClickCapture, true);
    document.addEventListener("keydown", onDocumentKeydownCapture, true);
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 11. Init
   * ──────────────────────────────────────────────────────────────────────── */
  function checkUrlAuthError() {
    var raw = "";
    if (location.hash && location.hash.length > 1) raw += location.hash.slice(1) + "&";
    if (location.search && location.search.length > 1) raw += location.search.slice(1);
    if (!raw) return false;
    try {
      var params = new URLSearchParams(raw);
      var err = params.get("error_description") || params.get("error");
      if (err) { showToast(tt("loginFailed")); return true; }
    } catch (e) {}
    return false;
  }

  function loadSdk() {
    return new Promise(function (resolve, reject) {
      if (window.supabase && typeof window.supabase.createClient === "function") {
        resolve(window.supabase);
        return;
      }
      var s = document.createElement("script");
      s.src = SUPABASE_JS_CDN;
      s.async = true;
      s.integrity = SUPABASE_JS_SRI;   // SRI — the browser refuses tampered/mismatched bytes
      s.crossOrigin = "anonymous";     // required for SRI checks on a cross-origin script
      s.onload = function () {
        if (window.supabase && typeof window.supabase.createClient === "function") resolve(window.supabase);
        else reject(new Error("supabase-js loaded but window.supabase.createClient is missing"));
      };
      s.onerror = function () { reject(new Error("Failed to load " + SUPABASE_JS_CDN)); };
      document.head.appendChild(s);
    });
  }

  function activate() {
    // The legacy local-preview initReferral() may have shown the welcome
    // banner for ?ref=. In DB mode the banner only shows after a server claim.
    var legacyBanner = document.getElementById("refWelcomeBanner");
    if (legacyBanner) legacyBanner.classList.remove("show");

    injectStyles();
    buildAccountMenu();
    buildEmailForm();
    checkUrlAuthError();
    bindInterceptors();
    renderAllAuthUI();     // signed-out DB-mode placeholders right away

    client.auth.onAuthStateChange(function (event, newSession) {
      // Never await supabase calls synchronously inside this callback.
      setTimeout(function () {
        if (event === "SIGNED_OUT") {
          applySeq++;
          session = null; profile = null; joinedCount = 0; joinedToday = 0;
          api.session = null;
          renderAllAuthUI();
          return;
        }
        if (event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
          applySession(newSession);
        }
      }, 0);
    });

    return client.auth.getSession().then(function (res) {
      var initial = (res && res.data && res.data.session) ? res.data.session : null;
      return applySession(initial);
    }).then(function () {
      cleanUrl();
      api.ready = true;
    });
  }

  function init() {
    // Remember ?ref=CODE even before the SDK is up (survives OAuth redirects).
    captureUrlRefToPending();

    // IMPORTANT: do not touch any existing UI until supabase-js is actually
    // loaded. In an offline context (embedded mini-app) the CDN script cannot
    // load, so the page keeps its original localStorage preview behaviour.
    var clientPromise = injectedClient
      ? Promise.resolve(injectedClient)
      : loadSdk().then(function (sdk) {
          return sdk.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" }
          });
        });

    clientPromise
      .then(function (c) {
        client = c;
        api.client = client;
        api.sdkLoaded = true;
        return activate().then(function () { api.activated = true; notifyMySajuBar(); });
      })
      .catch(function (err) {
        console.warn("[bbsaju-auth] Supabase is unavailable — the preview fallback stays active:", err);
        api.sdkLoaded = false;
      });
  }

  function boot() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }

  // Small public surface for debugging / automated checks.
  api.REFERRAL_TICKET_CAP = REFERRAL_TICKET_CAP;
  api.REFERRAL_DAILY_CAP = REFERRAL_DAILY_CAP;
  api.supabaseJsVersion = SUPABASE_JS_VERSION;
  api.supabaseJsCdn = SUPABASE_JS_CDN;
  api.supabaseJsSri = SUPABASE_JS_SRI;
  api.OWNER_EMAILS = OWNER_EMAILS.slice();
  api.isOwnerAccount = isOwnerAccount;
  api.ownerBadgeText = function () { return tt("ownerFreeBadge"); };
  api.ownerLineText = function () { return tt("ownerFreeLine"); };
  api.normalizeRefCode = normalizeRefCode;
  api.isValidRefCode = isValidRefCode;
  api.siteUrl = siteUrl;
  api.render = renderAllAuthUI;
  api.getSession = function () { return session; };
  api.getProfile = function () { return profile; };
  api.handleSnsClick = handleSnsClick;
  api.handleRedeemClick = handleRedeemClick;
  api.processPendingRef = processPendingRef;
  api.startOAuth = startOAuth;
  api.handleSignOut = handleSignOut;

  boot();
})();
