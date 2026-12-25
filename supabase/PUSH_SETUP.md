# 🔔 별별사주 아침 운세 알림 — 웹 푸시 서버 (연결 완료 · 운영 메모)

> **현재 상태 (2026-12-25 연결 완료)**
> - ✅ 프런트엔드(`push-client-patch.js` · `sw.js` `bbsaju-sw-v3`) — VAPID **공개키** 반영 → 라이브 `https://bbsaju.com`
> - ✅ Supabase 공용 테이블 `public.push_subscriptions` (`service = 'saju' | 'tarot'`) + RPC `register_push_subscription` / `unregister_push_subscription`
> - ✅ Edge Function `send-daily-push` 배포 완료 (`verify_jwt = false`, 함수 안에서 `x-push-cron-secret` 검증)
> - ✅ Edge Function Secrets 등록: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_CRON_SECRET`, `CRON_SECRET`(타로와 공용 이름)
> - ✅ pg_cron `send-daily-push-hourly` (`0 * * * *`, 매시 정각 UTC) 등록 — Vault `push_cron_secret`
> - 이 문서와 저장소에는 **비밀값이 하나도 없습니다.** VAPID **공개키만** `push-client-patch.js`의 `CFG.VAPID_PUBLIC_KEY`에 있습니다.

## 동작 방식

- **알림 ON** → 브라우저 `pushManager.subscribe()` → `register_push_subscription(p_service: 'saju', p_endpoint, p_p256dh, p_auth, p_timezone, p_send_hour, p_lang)` RPC로 저장
  (로그인 전 anon 도 저장 가능 · 로그인 상태면 `user_id` 가 함께 기록됨 · 이미 켜 둔 사용자는 앱을 열 때 자동 재구독)
- **알림 시간 변경**(07·08(기본)·09·10·12·18·20·21시 KST) → 같은 RPC로 `send_hour` 갱신
- **알림 OFF** → `unregister_push_subscription('saju', endpoint)` → `enabled = false` + 브라우저 구독 해제
- **매시 정각 pg_cron** → `net.http_post(send-daily-push, x-push-cron-secret: vault.push_cron_secret)`
  → 함수가 지금 KST 시각의 `send_hour` 와 같은 `service = 'saju'` & `enabled = true` 구독에만 4개 언어로 발송
  → 404/410(구독 만료)은 해당 행을 `enabled = false` 로 자동 비활성
- **알림 클릭** → `https://bbsaju.com/?from=daily-push` → 오늘의 운세 화면

## 수동 확인

```bash
BASE="https://gawrhizkwnisbppgazfl.supabase.co/functions/v1/send-daily-push"

# 1) 대상 수만 확인 (실제 발송 없음)
curl -s -X POST "$BASE" -H "Content-Type: application/json" \
  -H "x-push-cron-secret: <PUSH_CRON_SECRET>" \
  -d '{"hour": 8, "dryRun": true}'

# 2) 지금 KST 시각 구독자에게 실제 발송
curl -s -X POST "$BASE" -H "Content-Type: application/json" \
  -H "x-push-cron-secret: <PUSH_CRON_SECRET>" -d '{}'

# 3) 특정 시각 구독자에게 실제 발송 (예: 8시)
curl -s -X POST "$BASE" -H "Content-Type: application/json" \
  -H "x-push-cron-secret: <PUSH_CRON_SECRET>" -d '{"hour": 8}'
```

- 시크릿 값: Pickle Vault `PUSH_CRON_SECRET` · Supabase Vault `push_cron_secret` (값은 여기 적지 않음)
- 스케줄 확인: `select jobname, schedule, active from cron.job;` · 실행 기록: `select * from cron.job_run_details order by start_time desc limit 5;`
- 구독 확인: `select id, service, send_hour, lang, enabled, last_sent_at, created_at from push_subscriptions order by created_at desc;`
- 되돌리기: `select cron.unschedule('send-daily-push-hourly');`

## 문제 해결

- **알림이 안 옴**: 브라우저·OS 알림 권한, 집중 모드/방해 금지, iOS는 **홈 화면에 추가한 PWA**에서만 웹 푸시 허용(16.4+)
- **`vapid_not_configured`**: Edge Function Secrets 누락 → 다시 저장(재배포 불필요)
- **401 `unauthorized`**: `x-push-cron-secret` 헤더 값이 `PUSH_CRON_SECRET`(Vault `push_cron_secret`)과 다름
- **구독이 금방 사라짐**: 시크릿 브라우징·사이트 데이터 삭제 시 브라우저 구독이 사라짐 → 스위치를 다시 켜면 됨
- **프런트 스위치 OFF**: 즉시 `pushManager.unsubscribe()` + `unregister_push_subscription` → `enabled = false`
