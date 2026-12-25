# 🔔 별별사주 아침 운세 알림 — 실제 매일 자동 발송 켜기 (약 5분)

> **현재 상태 (2026-12-25)**
> - ✅ 프런트엔드(웹 푸시 UI + PWA + Service Worker + `🔔 테스트 알림 미리보기`)는 **라이브(`https://bbsaju.com`)에 배포되어 동작**합니다.
> - ⏳ **실제 매일 오전 8:00 백그라운드 자동 발송은 아직 켜지지 않았습니다.** 아래 1~6단계(비밀키 등록 · SQL 실행 · Edge Function 배포 · pg_cron 등록 · VAPID 공개키 반영)를 마쳐야 자동으로 도착하기 시작합니다.
> - 이 문서와 저장소에는 **비밀값이 하나도 없습니다.** VAPID 비밀키·서비스 키·시크릿은 Supabase Dashboard/CLI에서만 다룹니다.

## 무엇이 필요한가 (한눈에)

| 단계 | 할 일 | 어디서 |
| --- | --- | --- |
| 1 | VAPID 키 쌍 생성 (공개키 / 비밀키) | 내 PC (Node) |
| 2 | `push_subscriptions` 테이블 + RLS 생성 | Supabase SQL Editor — `supabase/push_subscriptions.sql` |
| 3 | 시크릿 4개 등록 (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_CRON_SECRET`) | Supabase Dashboard → Edge Functions → Secrets |
| 4 | `send-daily-push` Edge Function 배포 | Supabase CLI |
| 5 | **VAPID 공개키만** `push-client-patch.js`의 `CFG.VAPID_PUBLIC_KEY`에 붙여 커밋 → 라이브 반영 | GitHub `main` |
| 6 | 매시간 실행 pg_cron 등록 (KST 08:00 = UTC 23:00) | Supabase SQL Editor |

> Supabase **Personal Access Token**이 필요합니다. 이전 Gemini 배포 때처럼 [Dashboard → Account → Access Tokens](https://supabase.com/dashboard/account/tokens)에서 **임시 토큰**을 만들어 그 터미널 세션에만 넘기고, 끝나면 바로 삭제하세요. 토큰·비밀키를 파일이나 깃에 저장하지 마세요.

---

## 1) VAPID 키 쌍 생성

```bash
npx web-push generate-vapid-keys
# Public Key:  B...   ← 프런트(공개 저장소)에 넣어도 되는 공개키
# Private Key: ...    ← Supabase Secrets 에만! 절대 커밋/문서/채팅 금지
```

Node가 없다면 아무 프로젝트에서 `node -e "const w=require('web-push');console.log(w.generateVAPIDKeys())"`.

## 2) 테이블 · RLS 만들기

Supabase Dashboard → **SQL Editor** → `supabase/push_subscriptions.sql` 전체를 붙여넣고 Run.
(여러 번 실행해도 안전합니다.)

- 로그인한 사용자는 **본인 행만** select/insert/update/delete (RLS)
- 발송 함수는 `service_role` 키로 RLS를 우회해 `enabled = true` 구독만 조회
- 게스트(비로그인)는 브라우저에만 설정이 저장되고 DB에는 저장하지 않음

## 3) 시크릿 등록

Dashboard → Project Settings → **Edge Functions → Secrets** 에서 추가하거나:

```bash
supabase secrets set \
  VAPID_PUBLIC_KEY="<1단계 공개키>" \
  VAPID_PRIVATE_KEY="<1단계 비밀키>" \
  VAPID_SUBJECT="mailto:bbsaju.help@gmail.com" \
  PUSH_CRON_SECRET="$(openssl rand -hex 32)"
```

- `PUSH_CRON_SECRET`: pg_cron이 함수를 호출할 때 보내는 헤더 값(`x-push-cron-secret`)입니다. 6단계에서 Vault에 같은 값을 넣습니다.
- `SUPABASE_URL` · `SUPABASE_SERVICE_ROLE_KEY`는 Supabase가 자동 주입합니다(따로 넣지 않아도 됨).
- `VAPID_PRIVATE_KEY`는 **절대** 이 저장소·`push-client-patch.js`·`sw.js`에 넣지 마세요.

## 4) Edge Function 배포

```bash
cd /workspace/bbsaju-repo      # 또는 저장소 루트 (supabase/ 가 있는 곳)
export SUPABASE_ACCESS_TOKEN="<Dashboard에서 만든 임시 토큰>"
supabase link --project-ref gawrhizkwnisbppgazfl
supabase functions deploy send-daily-push --no-verify-jwt
```

- 함수 안에서 `x-push-cron-secret` 헤더를 직접 검증하므로 `--no-verify-jwt`로 배포합니다.
- `supabase/config.toml`에 아래를 추가해도 같은 효과입니다:

```toml
[functions.send-daily-push]
verify_jwt = false
```

- 배포 후 토큰은 Dashboard에서 삭제하세요.

## 5) 프런트에 공개키 반영 → 라이브 배포

`push-client-patch.js` 맨 위:

```js
VAPID_PUBLIC_KEY: "B...<공개키>",
```

만 붙여넣고 `hkp108260-spec/bbsaju` `main`에 커밋·푸시하면 GitHub Pages에 반영됩니다.
그 순간부터 사용자가 스위치를 켜면 `pushManager.subscribe` → `push_subscriptions`에 구독이 저장됩니다.
(공개키가 비어 있는 동안에는 설정만 저장되고 “발송 서버 연결 후 자동 도착” 안내 + 테스트 미리보기만 동작합니다.)

## 6) 매시간 pg_cron 등록 (KST 08:00 발송)

Supabase Dashboard → SQL Editor. 먼저 시크릿을 Vault에 저장:

```sql
select vault.create_secret('<3단계에서 만든 PUSH_CRON_SECRET 값>', 'push_cron_secret');
```

그다음 매시간 정각에 함수를 호출하는 cron (pg_cron 스케줄은 **UTC** 기준):

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'send-daily-push-hourly',
  '0 * * * *',
  $$
  select net.http_post(
    url := 'https://gawrhizkwnisbppgazfl.supabase.co/functions/v1/send-daily-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-cron-secret',
        (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret' limit 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
  $$
);
```

- 함수는 호출 시각의 **KST 시(hour)** 를 계산해 `notify_hour = 그 시각` 이고 `enabled = true` 인 구독에만 발송합니다.
- 따라서 `notify_hour` 기본값 8 → **매일 08:00 KST(전날 23:00 UTC)** 에 발송됩니다. 사용자는 앱의 `🔔 아침 운세 알림` 카드·시트에서 **알림 시간**(07·08·09·10·12·18·20·21시 KST)을 고를 수 있고, 그 값이 `push_subscriptions.notify_hour`에 저장됩니다. 기본값을 바꾸려면 프런트 `CFG.NOTIFY_HOUR`를 수정하세요.
- 구독이 404/410(만료·해지)을 돌려주면 함수가 해당 행을 `enabled = false`로 자동 비활성화합니다.

## 7) 확인 체크리스트

1. 라이브 `https://bbsaju.com` → **오늘의 운세** → 🔔 아침 운세 알림 스위치 ON → 알림 권한 **허용** → 로그인 상태면 Supabase Table Editor의 `push_subscriptions`에 행이 생겼는지 확인.
2. 🔔 테스트 알림 미리보기 → 실제 알림창 확인(클릭 시 `https://bbsaju.com/?from=daily-push` → 오늘의 운세 화면).
3. 함수 수동 확인(대상 수만):

```bash
curl -s -X POST "https://gawrhizkwnisbppgazfl.supabase.co/functions/v1/send-daily-push" \
  -H "Content-Type: application/json" \
  -H "x-push-cron-secret: <PUSH_CRON_SECRET>" \
  -d '{"hour": 8, "dryRun": true}'
# → {"ok":true,"dryRun":true,"hourKst":8,"total":N,...}
```

4. 실제 발송 테스트: `{"hour": <현재 KST 시각>}` (dryRun 없이) → 폰에 알림 도착 확인.
5. `select * from cron.job_run_details order by start_time desc limit 5;` 로 스케줄 실행 확인.
6. 다음 날 08:00 KST에 알림이 도착하는지 최종 확인.

## 문제 해결

- **알림이 안 옴**: 브라우저·OS 알림 권한, 집중 모드/방해 금지, iOS는 **홈 화면에 추가한 PWA**에서만 웹 푸시 허용(16.4+).
- **`vapid_not_configured`**: 3단계 시크릿 누락. 다시 배포할 필요 없이 Secrets 저장 후 재호출.
- **401 `unauthorized`**: `x-push-cron-secret` 헤더 값이 `PUSH_CRON_SECRET`과 다름(6단계 Vault 값 확인).
- **401/403 이 발송 실패로 잡힘**: `VAPID_PUBLIC_KEY`가 프런트와 Supabase 시크릿에서 같은지 확인.
- **구독이 금방 사라짐**: 시크릿 브라우징·사이트 데이터 삭제 시 브라우저 구독이 사라짐 → 스위치를 다시 켜면 됨.

## 되돌리기

```sql
select cron.unschedule('send-daily-push-hourly');
```

프런트 스위치 OFF는 즉시 `pushManager.unsubscribe()` + DB 행 삭제로 이어집니다.
