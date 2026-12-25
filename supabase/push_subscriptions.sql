-- ============================================================================
-- 별별사주 (bbsaju.com) · 별별타로 (tarot.bbsaju.com) 공용 웹 푸시 구독 테이블
-- Supabase 프로젝트 gawrhizkwnisbppgazfl — SQL Editor 에서 1회 실행하면 됩니다.
-- ----------------------------------------------------------------------------
--  • service 컬럼('saju' | 'tarot')으로 두 서비스를 한 테이블에서 구분합니다.
--    → 별별사주는 service = 'saju', 별별타로는 service = 'tarot' 행만 등록/발송합니다.
--  • 두 사이트 모두 같은 SECURITY DEFINER RPC 로만 등록·해제합니다.
--      register_push_subscription(p_service, p_endpoint, p_p256dh, p_auth,
--                                p_timezone, p_send_hour, p_lang)
--      unregister_push_subscription(p_service, p_endpoint)
--    (로그인 전 anon 도 등록 가능 · 로그인 상태면 user_id 가 함께 기록됨)
--  • RLS 활성화. anon / authenticated 는 테이블 직접 쓰기 권한이 없고,
--    로그인 사용자는 자기 행만 SELECT 할 수 있습니다.
--    발송 Edge Function 은 service_role 키로 RLS 를 우회해 읽습니다.
--  • 비밀키(VAPID private key, service_role key)는 이 파일에 없습니다.
--  • 여러 번 실행해도 안전(idempotent)합니다. 이미 같은 이름의 테이블이 있어도
--    빠진 컬럼을 보강합니다.
-- ============================================================================

create extension if not exists pgcrypto;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  service text not null default 'tarot' check (service in ('saju', 'tarot')),
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  timezone text not null default 'Asia/Seoul',
  send_hour smallint not null default 8 check (send_hour between 0 and 23),
  lang text not null default 'ko' check (lang in ('ko', 'en', 'ja', 'zh')),
  enabled boolean not null default true,
  user_agent text,
  fail_count integer not null default 0,
  last_sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 기존 테이블이 먼저 만들어져 있어도 충돌 없이 컬럼 보강
alter table public.push_subscriptions add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.push_subscriptions add column if not exists service text not null default 'tarot';
alter table public.push_subscriptions add column if not exists timezone text not null default 'Asia/Seoul';
alter table public.push_subscriptions add column if not exists send_hour smallint not null default 8;
alter table public.push_subscriptions add column if not exists lang text not null default 'ko';
alter table public.push_subscriptions add column if not exists enabled boolean not null default true;
alter table public.push_subscriptions add column if not exists user_agent text;
alter table public.push_subscriptions add column if not exists fail_count integer not null default 0;
alter table public.push_subscriptions add column if not exists last_sent_at timestamptz;
alter table public.push_subscriptions add column if not exists last_error text;
alter table public.push_subscriptions add column if not exists created_at timestamptz not null default now();
alter table public.push_subscriptions add column if not exists updated_at timestamptz not null default now();

create unique index if not exists push_subscriptions_endpoint_key on public.push_subscriptions (endpoint);
create index if not exists push_subscriptions_service_enabled_idx on public.push_subscriptions (service, enabled);
create index if not exists push_subscriptions_service_hour_idx on public.push_subscriptions (service, enabled, send_hour);

-- updated_at 자동 갱신
create or replace function public.push_subscriptions_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_push_subscriptions_touch on public.push_subscriptions;
create trigger trg_push_subscriptions_touch
  before update on public.push_subscriptions
  for each row execute function public.push_subscriptions_touch_updated_at();

-- ────────────────────────────────────────────────────────────────────────────
-- RLS: 직접 접근 차단 (로그인 사용자는 자기 행만 SELECT 가능)
-- Edge Function 은 service_role 키로 RLS 를 우회해 읽고 갱신합니다.
-- ────────────────────────────────────────────────────────────────────────────
alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own"
  on public.push_subscriptions
  for select
  to authenticated
  using (user_id = auth.uid());

revoke all on table public.push_subscriptions from anon, authenticated;
grant select on table public.push_subscriptions to authenticated;
grant all on table public.push_subscriptions to service_role;
-- service_role(서버)은 RLS bypass 권한과 함께 위 테이블 권한으로 전체 구독을 읽고 갱신합니다.

-- ────────────────────────────────────────────────────────────────────────────
-- RPC 1) register_push_subscription — 구독 등록/갱신 (endpoint 기준 upsert)
--   p_service : 'saju' (별별사주) | 'tarot' (별별타로)
--   반환      : { ok, id, updated } 또는 { ok:false, message }
-- ────────────────────────────────────────────────────────────────────────────
create or replace function public.register_push_subscription(
  p_service text,
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_timezone text default 'Asia/Seoul',
  p_send_hour smallint default 8,
  p_lang text default 'ko'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_service text := lower(coalesce(nullif(trim(p_service), ''), 'tarot'));
  v_lang text := lower(coalesce(nullif(trim(p_lang), ''), 'ko'));
  v_hour smallint := greatest(0, least(23, coalesce(p_send_hour, 8)))::smallint;
  v_tz text := coalesce(nullif(trim(p_timezone), ''), 'Asia/Seoul');
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ua text := left(coalesce(v_headers ->> 'user-agent', ''), 300);
  v_row public.push_subscriptions%rowtype;
  v_id uuid;
begin
  if v_service not in ('saju', 'tarot') then
    return jsonb_build_object('ok', false, 'message', 'invalid_service');
  end if;
  if p_endpoint is null or length(p_endpoint) < 20 or length(p_endpoint) > 2048 or p_endpoint !~ '^https://' then
    return jsonb_build_object('ok', false, 'message', 'invalid_endpoint');
  end if;
  if p_p256dh is null or p_auth is null or length(p_p256dh) < 10 or length(p_auth) < 8 then
    return jsonb_build_object('ok', false, 'message', 'invalid_keys');
  end if;
  if v_lang not in ('ko', 'en', 'ja', 'zh') then v_lang := 'ko'; end if;
  if length(v_tz) > 64 or v_tz !~ '^[A-Za-z0-9_+\-/]+$' then v_tz := 'Asia/Seoul'; end if;

  select * into v_row from public.push_subscriptions where endpoint = p_endpoint for update;

  if found then
    -- 다른 로그인 사용자의 구독은 덮어쓰지 않습니다.
    if v_row.user_id is not null and v_uid is distinct from v_row.user_id then
      return jsonb_build_object('ok', false, 'message', 'endpoint_owned');
    end if;
    if v_row.service <> v_service then
      return jsonb_build_object('ok', false, 'message', 'service_mismatch');
    end if;

    update public.push_subscriptions
       set user_id = coalesce(v_uid, user_id),
           p256dh = p_p256dh,
           auth = p_auth,
           timezone = v_tz,
           send_hour = v_hour,
           lang = v_lang,
           enabled = true,
           fail_count = 0,
           last_error = null,
           user_agent = nullif(v_ua, '')
     where id = v_row.id;
    return jsonb_build_object('ok', true, 'id', v_row.id, 'updated', true);
  end if;

  insert into public.push_subscriptions (user_id, service, endpoint, p256dh, auth, timezone, send_hour, lang, enabled, user_agent)
  values (v_uid, v_service, p_endpoint, p_p256dh, p_auth, v_tz, v_hour, v_lang, true, nullif(v_ua, ''))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id, 'updated', false);
exception when others then
  -- 내부 오류 상세는 로그에만 남기고 클라이언트에는 일반 메시지
  raise warning 'register_push_subscription error: %', sqlerrm;
  return jsonb_build_object('ok', false, 'message', 'server_error');
end;
$$;

-- ────────────────────────────────────────────────────────────────────────────
-- RPC 2) unregister_push_subscription — 알림 OFF (enabled = false)
-- ────────────────────────────────────────────────────────────────────────────
create or replace function public.unregister_push_subscription(
  p_service text,
  p_endpoint text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_service text := lower(coalesce(nullif(trim(p_service), ''), 'tarot'));
  v_count integer := 0;
begin
  if v_service not in ('saju', 'tarot') then
    return jsonb_build_object('ok', false, 'message', 'invalid_service');
  end if;
  if p_endpoint is null or length(p_endpoint) < 20 then
    return jsonb_build_object('ok', false, 'message', 'invalid_endpoint');
  end if;

  update public.push_subscriptions
     set enabled = false
   where endpoint = p_endpoint
     and service = v_service
     and (user_id is null or user_id = v_uid);

  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'disabled', v_count);
end;
$$;

-- ────────────────────────────────────────────────────────────────────────────
-- 실행 권한: 로그인 전(anon)에도 알림 설정을 저장할 수 있게 두 RPC 만 허용
-- ────────────────────────────────────────────────────────────────────────────
revoke all on function public.register_push_subscription(text, text, text, text, text, smallint, text) from public;
grant execute on function public.register_push_subscription(text, text, text, text, text, smallint, text) to anon, authenticated;

revoke all on function public.unregister_push_subscription(text, text) from public;
grant execute on function public.unregister_push_subscription(text, text) to anon, authenticated;

comment on table public.push_subscriptions is '별별사주·별별타로 공용 웹 푸시 구독 (service = saju | tarot, 매일 아침 알림 ON/OFF)';
