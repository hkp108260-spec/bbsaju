/* ============================================================================
 *  별별사주 (bbsaju.com) — Supabase Edge Function: send-daily-push
 *  (Deno / TypeScript)
 * ----------------------------------------------------------------------------
 *  매시간 정각(pg_cron → 0 * * * *) 호출되어, 지금이 한국 시간(KST) 기준
 *  send_hour 인 구독자(service = 'saju' & enabled = true)에게 오늘의 운세 웹 푸시를 보낸다.
 *  (별별타로와 같은 공용 테이블 push_subscriptions 를 service 컬럼으로 나눠 쓴다)
 *
 *  ▸ 시크릿 (Supabase Dashboard → Edge Functions → Secrets 에서만 설정)
 *      VAPID_PUBLIC_KEY       (필수)  웹 푸시 VAPID 공개키  (push-client-patch.js 와 동일)
 *      VAPID_PRIVATE_KEY      (필수)  웹 푸시 VAPID 비밀키  (공개 저장소·프런트에 절대 금지)
 *      VAPID_SUBJECT          (선택)  기본 "mailto:help.bbstudio@gmail.com"
 *      PUSH_CRON_SECRET       (필수)  pg_cron 호출용 공유 시크릿 (x-push-cron-secret 헤더)
 *      SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  → Supabase 가 자동 주입
 *
 *  ▸ 호출
 *      POST /functions/v1/send-daily-push
 *        headers: { "Content-Type": "application/json", "x-push-cron-secret": "<PUSH_CRON_SECRET>" }
 *        body:    {}                        → 지금 KST 시각의 send_hour 구독자(service='saju')에게 발송
 *                 { "hour": 8 }             → 특정 시각(0~23 KST) 구독자에게 발송 (테스트)
 *                 { "dryRun": true }        → 실제 발송 없이 대상 수만 반환
 *
 *  ▸ 응답 (200)
 *      { ok:true, hourKst, dryRun, total, sent, disabled, failed, dayKst }
 *      · 404 / 410 응답(구독 만료)은 push_subscriptions.enabled = false 로 자동 비활성화
 *
 *  ▸ 배포
 *      supabase functions deploy send-daily-push --no-verify-jwt
 *      (함수 안에서 x-push-cron-secret 를 직접 검증하므로 JWT 검증은 끄고 배포한다)
 *
 *  ▸ 보안 메모 (2026-12-26)
 *      - 서버 간 호출(pg_cron · 관리자 curl) 전용이므로 CORS 헤더(Access-Control-Allow-Origin: *)를
 *        두지 않는다. 브라우저에서 교차 출처로 호출하는 경로가 없다.
 *      - 호출 인증은 상수시간 비교(safeEqual)로 x-push-cron-secret 또는 service_role Bearer 를 검사한다.
 *      - 인앱/앱에서 이 함수를 직접 부를 일이 생기면 그때 별도 CORS 허용목록을 추가해야 한다.
 *
 *  ▸ 필요한 테이블: supabase/push_subscriptions.sql 참고
 * ========================================================================== */

import webpush from "npm:web-push@3.6.7";
import { createClient } from "jsr:@supabase/supabase-js@2";

export const FUNCTION_VERSION = "1.0.1";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

type Lang = "ko" | "en" | "ja" | "zh";

interface SubRow {
  id: string;
  user_id: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: Lang | null;
  send_hour: number;
}

const PUSH_COPY: Record<Lang, { title: string; body: string }> = {
  ko: {
    title: "오늘의 운세가 도착했어요 ☀️",
    body: "별별사주에서 오늘의 운세를 확인해 보세요. 오늘 하루의 기운과 행운 포인트를 무료로 알려 드려요!",
  },
  en: {
    title: "Your daily fortune has arrived ☀️",
    body: "Check today's fortune on StarSaju — free daily energy and lucky tips.",
  },
  ja: {
    title: "今日の運勢が届きました ☀️",
    body: "星々四柱で今日の運勢をチェック。今日の気運とラッキーポイントを無料で。",
  },
  zh: {
    title: "今日運勢已送達 ☀️",
    body: "到星辰八字查看今日運勢，免費掌握今日能量與幸運重點。",
  },
};

const PUSH_URL = "/?from=daily-push";

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  // 서버 간 호출 전용 — CORS 헤더를 두지 않는다(Access-Control-Allow-Origin: * 제거).
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function env(key: string): string {
  try {
    return (Deno.env.get(key) ?? "").trim();
  } catch (_e) {
    return "";
  }
}

function kstParts(now: Date): { hourKst: number; dayKst: string } {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(kst.getUTCDate()).padStart(2, "0");
  return { hourKst: kst.getUTCHours(), dayKst: `${y}-${m}-${d}` };
}

function normalizeLang(v: unknown): Lang {
  const s = String(v ?? "ko").toLowerCase();
  if (s.startsWith("en")) return "en";
  if (s.startsWith("ja")) return "ja";
  if (s.startsWith("zh")) return "zh";
  return "ko";
}

function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isAuthorized(req: Request): boolean {
  const cronSecret = env("PUSH_CRON_SECRET");
  const headerSecret = req.headers.get("x-push-cron-secret") ?? "";
  if (cronSecret && headerSecret && safeEqual(cronSecret, headerSecret)) return true;

  // service_role 키를 Authorization: Bearer 로 직접 넘겨 수동 호출하는 경우도 허용
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (serviceKey && bearer && safeEqual(serviceKey, bearer)) return true;
  return false;
}

Deno.serve(async (req: Request): Promise<Response> => {
  // 서버 간 호출 전용 — 브라우저 사전 요청(OPTIONS)에 CORS 허용을 내주지 않는다.
  if (req.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);

  if (!isAuthorized(req)) {
    return jsonResponse({ ok: false, error: "unauthorized" }, 401);
  }

  const supabaseUrl = env("SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublic = env("VAPID_PUBLIC_KEY");
  const vapidPrivate = env("VAPID_PRIVATE_KEY");
  const vapidSubject = env("VAPID_SUBJECT") || "mailto:help.bbstudio@gmail.com";

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse({ ok: false, error: "supabase_env_missing" }, 500);
  }
  const dryRunEnv = env("PUSH_DRY_RUN") === "1";
  if (!vapidPublic || !vapidPrivate) {
    return jsonResponse({
      ok: false,
      error: "vapid_not_configured",
      hint: "Supabase Edge Function Secrets 에 VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY 를 등록하세요.",
    }, 500);
  }

  let body: Record<string, unknown> = {};
  try {
    const text = await req.text();
    if (text) body = JSON.parse(text);
  } catch (_e) {
    return jsonResponse({ ok: false, error: "invalid_json" }, 400);
  }

  const now = new Date();
  const { hourKst: nowHourKst, dayKst } = kstParts(now);
  const hourParam = Number(body.hour);
  const hourKst = Number.isInteger(hourParam) && hourParam >= 0 && hourParam <= 23 ? hourParam : nowHourKst;
  const dryRun = body.dryRun === true || dryRunEnv;

  try {
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  } catch (e) {
    return jsonResponse({ ok: false, error: "vapid_invalid", detail: String(e) }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("id,user_id,endpoint,p256dh,auth,lang,send_hour")
    .eq("service", "saju")
    .eq("enabled", true)
    .eq("send_hour", hourKst)
    .limit(5000);

  if (error) {
    return jsonResponse({ ok: false, error: "db_query_failed", detail: error.message }, 500);
  }

  const rows = (data ?? []) as SubRow[];
  if (dryRun) {
    return jsonResponse({ ok: true, dryRun: true, hourKst, dayKst, total: rows.length, sent: 0, disabled: 0, failed: 0, version: FUNCTION_VERSION });
  }

  let sent = 0;
  let failed = 0;
  const staleIds: string[] = [];

  const CHUNK = 40;
  for (let start = 0; start < rows.length; start += CHUNK) {
    const slice = rows.slice(start, start + CHUNK);
    await Promise.all(slice.map(async (row) => {
      const lang = normalizeLang(row.lang);
      const copy = PUSH_COPY[lang] ?? PUSH_COPY.ko;
      const payload = JSON.stringify({
        title: copy.title,
        body: copy.body,
        url: PUSH_URL,
        tag: `bbsaju-daily-${dayKst}`,
      });
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload,
          { TTL: 6 * 60 * 60, urgency: "normal" },
        );
        sent++;
        try {
          await supabase
            .from("push_subscriptions")
            .update({ last_sent_at: new Date().toISOString(), fail_count: 0, last_error: null })
            .eq("id", row.id);
        } catch (_e) { /* 발송 기록 갱신 실패는 다음 실행에 영향 없음 */ }
      } catch (e) {
        const status = Number((e as { statusCode?: number })?.statusCode ?? 0);
        if (status === 404 || status === 410) {
          staleIds.push(row.id);
        } else {
          failed++;
          console.error("[send-daily-push] failed", status || String(e));
        }
      }
    }));
  }

  if (staleIds.length) {
    try {
      await supabase.from("push_subscriptions").update({ enabled: false }).in("id", staleIds);
    } catch (_e) { /* 비활성화 실패는 다음 실행에서 다시 정리된다 */ }
  }

  return jsonResponse({
    ok: true,
    dryRun: false,
    hourKst,
    dayKst,
    total: rows.length,
    sent,
    disabled: staleIds.length,
    failed,
    version: FUNCTION_VERSION,
  });
});
