/* ============================================================================
 * 별별사주 (bbsaju.com) · 별별타로 (tarot.bbsaju.com)
 * ai-client-patch.js — "AI 맞춤 문장" 브라우저 헬퍼  (window.BBSajuAI)
 * ----------------------------------------------------------------------------
 *  · Supabase Edge Function `generate-reading`을 호출하는 얇고 조용한 래퍼.
 *  · 실패할 때는 언제나 `null`을 돌려줍니다 — 예외를 던지지 않고, console.error도
 *    찍지 않으며, DOM을 건드리지 않습니다. 그래서 사이트의 기존 결정형 풀이는
 *    100% 그대로 동작합니다(UI 깨짐 없음).
 *  · 오프라인, Pickle 미니앱 샌드박스(iframe), Edge Function 미배포/미설정(404·503),
 *    타임아웃, 한도 초과 — 모두 조용히 null → 기본 풀이로 폴백.
 *  · localStorage 캐시: 키 = (app | mode | lang | deterministic_signature)
 *      signature = "t{tier}-{payload.signature 또는 data의 안정 해시}"
 *    → 같은 리딩을 다시 열면 API 호출 0회.
 *
 *  ── 사용법 (index.html, 기존 메인 <script> 뒤 · </body> 앞) ──
 *      <script src="ai-client-patch.js"></script>
 *      <script>
 *        window.BBSajuAI.generate({
 *          app: "saju", tier: 2, lang: "ko", mode: "love",
 *          data: { pillars: {...}, dayMaster: "甲", elements: {...}, score: 78, city: {...} }
 *        }).then(function (res) {
 *          if (res && res.ok && res.reading) {
 *            // res.reading.headline / sub / sections[{id,title,body}] / advice[] / closing
 *            // → 기존 풀이의 문장 자리에 자연스럽게 덮어쓰기
 *          }
 *          // null 이면: 아무것도 하지 않음 (기존 결정형 풀이 유지)
 *        });
 *      </script>
 *
 *  ── 배포 전 킬 스위치 (스크립트보다 먼저) ──
 *      <script>window.BBSAJU_AI_CONFIG = { enabled: false };</script>
 *
 *  ── 선택 설정 (스크립트보다 먼저) ──
 *      window.BBSAJU_AI_CONFIG = {
 *        endpoint: "https://gawrhizkwnisbppgazfl.supabase.co/functions/v1/generate-reading",
 *        anonKey: "sb_publishable_...",   // 공개용 Publishable 키 (비밀 키 아님!)
 *        enabled: true, debug: false, timeoutMs: 14000,
 *        cacheTtlMs: 604800000, cacheMax: 40, allowIframe: false
 *      };
 * ========================================================================== */
(function () {
  "use strict";

  var VERSION = "1.0.0";
  var DEFAULT_ENDPOINT = "https://gawrhizkwnisbppgazfl.supabase.co/functions/v1/generate-reading";
  // 공개용(sb_publishable_...) 키만 사용합니다. service_role / sb_secret_* 는 절대 넣지 마세요.
  var DEFAULT_ANON_KEY = "sb_publishable_eowr2ruHaJF54mHckcWayw_9CLHZ07c";
  var CACHE_KEY = "bbsaju_ai_cache_v1";
  var CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var CACHE_MAX = 40;
  var DEFAULT_TIMEOUT_MS = 14000;
  var SUPABASE_SESSION_KEY = "sb-gawrhizkwnisbppgazfl-auth-token";
  var APPS = { saju: 1, tarot: 1 };
  var LANGS = { ko: 1, en: 1, ja: 1, zh: 1 };
  var MODE_RE = /^[a-z0-9_]{1,24}$/;

  var override = (typeof window !== "undefined" && window.BBSAJU_AI_CONFIG) || {};
  var config = {
    endpoint: String(override.endpoint || DEFAULT_ENDPOINT),
    anonKey: override.anonKey === undefined ? DEFAULT_ANON_KEY : String(override.anonKey || ""),
    enabled: override.enabled !== false,
    debug: !!override.debug,
    timeoutMs: Number(override.timeoutMs) > 0 ? Number(override.timeoutMs) : DEFAULT_TIMEOUT_MS,
    cacheTtlMs: Number(override.cacheTtlMs) > 0 ? Number(override.cacheTtlMs) : CACHE_TTL_MS,
    cacheMax: Number(override.cacheMax) > 0 ? Number(override.cacheMax) : CACHE_MAX,
    allowIframe: !!override.allowIframe
  };

  /* ── deterministic signature helpers ─────────────────────────────────── */

  function stableStringify(value) {
    if (value === null || value === undefined) return "null";
    var t = typeof value;
    if (t === "number") return isFinite(value) ? String(value) : "null";
    if (t === "boolean") return value ? "true" : "false";
    if (t === "string") return JSON.stringify(value);
    if (Array.isArray(value)) {
      var arr = [];
      for (var i = 0; i < value.length; i++) arr.push(stableStringify(value[i]));
      return "[" + arr.join(",") + "]";
    }
    if (t === "object") {
      var keys = Object.keys(value).filter(function (k) {
        var v = value[k];
        return v !== undefined && typeof v !== "function";
      }).sort();
      var parts = [];
      for (var j = 0; j < keys.length; j++) {
        parts.push(JSON.stringify(keys[j]) + ":" + stableStringify(value[keys[j]]));
      }
      return "{" + parts.join(",") + "}";
    }
    return "null";
  }

  function fnv1a(str, seed) {
    var h = (seed >>> 0) || 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function hashHex(str) {
    var a = fnv1a(str, 0x811c9dc5);
    var b = fnv1a(str, (0x9e3779b9 ^ a) >>> 0);
    return ("00000000" + a.toString(16)).slice(-8) + ("00000000" + b.toString(16)).slice(-8);
  }

  function normalizeLang(lang) {
    var l = String(lang || "").toLowerCase();
    if (l === "zh-tw" || l === "zh-hant" || l === "zh_cn" || l === "zh-hans" || l === "zh-cn" || l === "tw") return "zh";
    return l;
  }

  function signatureOf(payload) {
    if (!payload || typeof payload !== "object") return "";
    var tier = Number(payload.tier) === 2 ? 2 : 1;
    var supplied = typeof payload.signature === "string"
      ? payload.signature.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64)
      : "";
    var base;
    if (supplied) {
      base = supplied;
    } else {
      base = hashHex(stableStringify({
        app: String(payload.app || "").toLowerCase(),
        tier: tier,
        mode: String(payload.mode || "").toLowerCase(),
        lang: normalizeLang(payload.lang),
        data: payload.data || {},
        question: payload.question || ""
      }));
    }
    return "t" + tier + "-" + base;
  }

  /** Cache key = app | mode | lang | deterministic_signature (tier is folded into the signature). */
  function cacheKey(payload) {
    if (!payload || typeof payload !== "object") return "";
    return [
      String(payload.app || "").toLowerCase(),
      String(payload.mode || "").toLowerCase(),
      normalizeLang(payload.lang),
      signatureOf(payload)
    ].join("|");
  }

  function isValidPayloadShape(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
    var app = String(payload.app || "").toLowerCase();
    if (!APPS[app]) return false;
    var tier = Number(payload.tier);
    if (tier !== 1 && tier !== 2) return false;
    if (!LANGS[normalizeLang(payload.lang)]) return false;
    if (!MODE_RE.test(String(payload.mode || "").toLowerCase())) return false;
    if (!payload.data || typeof payload.data !== "object" || Array.isArray(payload.data)) return false;
    return true;
  }

  function buildWirePayload(payload) {
    var out = {
      app: String(payload.app || "").toLowerCase(),
      tier: Number(payload.tier),
      lang: normalizeLang(payload.lang),
      mode: String(payload.mode || "").toLowerCase(),
      data: payload.data
    };
    if (typeof payload.question === "string" && payload.question.trim()) {
      out.question = payload.question.trim().slice(0, 200);
    }
    var sig = payload.signature ? String(payload.signature).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) : "";
    if (sig) out.signature = sig;
    return out;
  }

  /* ── environment checks ──────────────────────────────────────────────── */

  function isOnline() {
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
    } catch (e) { /* ignore */ }
    return true;
  }

  function isSandbox() {
    try {
      var w = typeof window !== "undefined" ? window : null;
      if (!w) return true;
      // 1) Pickle mini-app markers (if the host injects one)
      if (w.__PICKLE_MINI_APP__ || w.PickleMiniApp || w.pickleMiniApp || w.__PICKLE__) return true;
      // 2) Loaded inside an iframe (Pickle mini-app sandbox / embedded preview)
      var topOk = true;
      try { topOk = (w.top === w.self); } catch (e2) { topOk = false; }
      if (!topOk && !config.allowIframe) return true;
      // 3) Opaque / sandboxed document origins
      try {
        var p = String((w.location && w.location.protocol) || "");
        if (p === "about:" || p === "data:" || p === "blob:") return true;
      } catch (e3) { return true; }
      // 4) Referrer from a Pickle host while framed
      try {
        if (!topOk && typeof document !== "undefined" && /pickle/i.test(String(document.referrer || ""))) return true;
      } catch (e4) { /* ignore */ }
      return false;
    } catch (e) {
      return true;
    }
  }

  function getSupabaseAccessToken() {
    try {
      if (typeof localStorage === "undefined") return "";
      var raw = localStorage.getItem(SUPABASE_SESSION_KEY);
      if (!raw) return "";
      var s = JSON.parse(raw);
      if (!s) return "";
      var cur = s.currentSession || s;
      var tok = cur.access_token || s.access_token || "";
      var exp = Number(cur.expires_at || s.expires_at || 0);
      if (tok && (!exp || exp * 1000 > Date.now() + 30000)) return String(tok);
      return "";
    } catch (e) {
      return "";
    }
  }

  /* ── localStorage cache ──────────────────────────────────────────────── */

  var memCache = {};

  function now() { return Date.now(); }

  function readStore() {
    try {
      if (typeof localStorage === "undefined") return { items: {} };
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return { items: {} };
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || !parsed.items || typeof parsed.items !== "object") return { items: {} };
      return parsed;
    } catch (e) {
      return { items: {} };
    }
  }

  function writeStore(store) {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(CACHE_KEY, JSON.stringify(store));
    } catch (e) { /* quota / private mode → memory cache still works */ }
  }

  function pruneStore(store) {
    var t = now();
    var keys = Object.keys(store.items);
    var alive = [];
    for (var i = 0; i < keys.length; i++) {
      var it = store.items[keys[i]];
      if (!it || typeof it !== "object" || typeof it.t !== "number" || (t - it.t) > config.cacheTtlMs) {
        delete store.items[keys[i]];
      } else {
        alive.push(keys[i]);
      }
    }
    if (alive.length > config.cacheMax) {
      alive.sort(function (a, b) { return store.items[a].t - store.items[b].t; });
      var drop = alive.length - config.cacheMax;
      for (var j = 0; j < drop; j++) delete store.items[alive[j]];
    }
    // memory cache mirrors the same TTL/cap
    var mkeys = Object.keys(memCache);
    for (var k = 0; k < mkeys.length; k++) {
      var m = memCache[mkeys[k]];
      if (!m || (t - m.t) > config.cacheTtlMs) delete memCache[mkeys[k]];
    }
    var mkeys2 = Object.keys(memCache);
    if (mkeys2.length > config.cacheMax) {
      mkeys2.sort(function (a, b) { return memCache[a].t - memCache[b].t; });
      var mdrop = mkeys2.length - config.cacheMax;
      for (var q = 0; q < mdrop; q++) delete memCache[mkeys2[q]];
    }
  }

  function cacheGet(key) {
    if (!key) return null;
    var t = now();
    var m = memCache[key];
    if (m && (t - m.t) <= config.cacheTtlMs) {
      return Object.assign({}, m.r, { cached: true });
    }
    var store = readStore();
    var it = store.items[key];
    if (it && typeof it.t === "number" && (t - it.t) <= config.cacheTtlMs && it.r && it.r.ok === true) {
      memCache[key] = it;
      return Object.assign({}, it.r, { cached: true });
    }
    return null;
  }

  function cacheSet(key, response) {
    if (!key || !response || response.ok !== true) return;
    var entry = { t: now(), r: response };
    memCache[key] = entry;
    var store = readStore();
    store.items[key] = entry;
    pruneStore(store);
    writeStore(store);
  }

  function clearCache() {
    memCache = {};
    try {
      if (typeof localStorage !== "undefined") localStorage.removeItem(CACHE_KEY);
    } catch (e) { /* ignore */ }
    return true;
  }

  function getCached(payload) {
    var key = cacheKey(payload);
    return key ? cacheGet(key) : null;
  }

  /* ── debug logging (never console.error) ─────────────────────────────── */

  function dbg() {
    if (!config.debug) return;
    try {
      if (typeof console !== "undefined" && console.info) {
        var args = Array.prototype.slice.call(arguments);
        args.unshift("[BBSajuAI]");
        console.info.apply(console, args);
      }
    } catch (e) { /* ignore */ }
  }

  /* ── main: generate(payload, opts) → Promise<response | null> ───────── */

  function isGoodResponse(j) {
    return !!(j && typeof j === "object" && j.ok === true && j.reading && typeof j.reading === "object" &&
      Array.isArray(j.reading.sections) && j.reading.sections.length > 0);
  }

  function generate(payload, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var settled = false;
      function finish(v) { if (!settled) { settled = true; resolve(v); } }
      try {
        if (!config.enabled) return finish(null);
        if (!isOnline()) return finish(null);
        if (!opts.force && isSandbox()) return finish(null);
        if (!isValidPayloadShape(payload)) return finish(null);

        var key = cacheKey(payload);
        if (!opts.noCache) {
          var hit = cacheGet(key);
          if (hit) { dbg("cache hit", key); return finish(hit); }
        }
        if (typeof fetch !== "function" || !config.endpoint) return finish(null);

        var wire = buildWirePayload(payload);
        var headers = { "content-type": "application/json" };
        if (config.anonKey) headers["apikey"] = config.anonKey;
        var token = getSupabaseAccessToken() || config.anonKey || "";
        if (token) headers["authorization"] = "Bearer " + token;

        var init = { method: "POST", headers: headers, body: JSON.stringify(wire), credentials: "omit", cache: "no-store" };
        var timer = null;
        if (typeof AbortController === "function") {
          try {
            var ctrl = new AbortController();
            init.signal = ctrl.signal;
            timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, config.timeoutMs);
          } catch (e) { /* ignore */ }
        }

        var p;
        try {
          p = fetch(config.endpoint, init);
        } catch (e) {
          if (timer) clearTimeout(timer);
          return finish(null);
        }

        Promise.resolve(p).then(function (res) {
          if (timer) clearTimeout(timer);
          if (!res) return finish(null);
          if (!res.ok) { dbg("http", res.status); return finish(null); }
          return res.json().then(function (j) {
            if (!isGoodResponse(j)) { dbg("bad payload", j && j.error); return finish(null); }
            var out = {};
            for (var k in j) if (Object.prototype.hasOwnProperty.call(j, k)) out[k] = j[k];
            out.cached = false;
            cacheSet(key, out);
            finish(out);
          }, function () { finish(null); });
        }).catch(function () {
          if (timer) clearTimeout(timer);
          finish(null);
        });
      } catch (e) {
        finish(null);
      }
    });
  }

  function configure(options) {
    if (!options || typeof options !== "object") return config;
    if (options.endpoint !== undefined) config.endpoint = String(options.endpoint || "");
    if (options.anonKey !== undefined) config.anonKey = String(options.anonKey || "");
    if (options.enabled !== undefined) config.enabled = options.enabled !== false;
    if (options.debug !== undefined) config.debug = !!options.debug;
    if (Number(options.timeoutMs) > 0) config.timeoutMs = Number(options.timeoutMs);
    if (Number(options.cacheTtlMs) > 0) config.cacheTtlMs = Number(options.cacheTtlMs);
    if (Number(options.cacheMax) > 0) config.cacheMax = Number(options.cacheMax);
    if (options.allowIframe !== undefined) config.allowIframe = !!options.allowIframe;
    return config;
  }

  var api = {
    version: VERSION,
    endpoint: config.endpoint,
    config: config,
    configure: configure,
    generate: generate,
    cacheKey: cacheKey,
    signatureOf: signatureOf,
    stableStringify: stableStringify,
    getCached: getCached,
    clearCache: clearCache,
    isSandbox: isSandbox,
    isOnline: isOnline,
    isValidPayloadShape: isValidPayloadShape
  };

  if (typeof window !== "undefined") window.BBSajuAI = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
