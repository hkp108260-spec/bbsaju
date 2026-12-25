-- ============================================================================
-- 별별사주 (bbsaju.com) — 🔔 아침 운세 웹 푸시 구독 테이블
-- Supabase 프로젝트: gawrhizkwnisbppgazfl
-- ----------------------------------------------------------------------------
-- Supabase Dashboard → SQL Editor 에 붙여넣고 실행하세요. 여러 번 실행해도 안전합니다.
-- 공개 저장소 파일이므로 비밀값(키·토큰)은 이 파일에 없습니다.
--
--  · push_subscriptions: 브라우저별 웹 푸시 구독 1행 (endpoint 유니크)
--  · RLS: 로그인한 본인(user_id = auth.uid())만 select/insert/update/delete
--         발송 서버(service_role)는 RLS를 우회해 enabled=true 전체 구독을 조회한다.
--  · 게스트(비로그인)는 서버에 저장하지 않고 브라우저 설정만 저장한다.
-- ============================================================================

create extension if not exists pgcrypto;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  lang text not null default 'ko',
  enabled boolean not null default true,
  notify_hour int not null default 8,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.push_subscriptions is '별별사주 아침 운세 웹 푸시 구독 (브라우저별 1행)';
comment on column public.push_subscriptions.endpoint is 'Push service endpoint URL (브라우저별 고유)';
comment on column public.push_subscriptions.p256dh is 'Push subscription p256dh key (암호화용 공개키)';
comment on column public.push_subscriptions.auth is 'Push subscription auth secret';
comment on column public.push_subscriptions.notify_hour is '발송 시각 (0~23, Asia/Seoul 기준)';
comment on column public.push_subscriptions.enabled is 'false = 사용자가 끔 또는 404/410 만료로 자동 비활성';

-- endpoint 유니크 (같은 브라우저가 다시 켜면 upsert 로 갱신)
create unique index if not exists push_subscriptions_endpoint_key
  on public.push_subscriptions (endpoint);

-- 매시간 발송 함수가 enabled + notify_hour 로 조회
create index if not exists push_subscriptions_due_idx
  on public.push_subscriptions (enabled, notify_hour, lang);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

-- 값 검증 제약 (이미 있으면 건너뜀)
do $$ begin
  alter table public.push_subscriptions
    add constraint push_subscriptions_lang_chk check (lang in ('ko', 'en', 'ja', 'zh'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.push_subscriptions
    add constraint push_subscriptions_notify_hour_chk check (notify_hour between 0 and 23);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.push_subscriptions
    add constraint push_subscriptions_endpoint_chk check (char_length(endpoint) between 10 and 4096);
exception when duplicate_object then null; end $$;

-- updated_at 자동 갱신
create or replace function public.push_subscriptions_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_push_subscriptions_updated_at on public.push_subscriptions;
create trigger trg_push_subscriptions_updated_at
  before update on public.push_subscriptions
  for each row execute function public.push_subscriptions_set_updated_at();

-- ── RLS ────────────────────────────────────────────────────────────────────
alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own"
  on public.push_subscriptions
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own"
  on public.push_subscriptions
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own"
  on public.push_subscriptions
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own"
  on public.push_subscriptions
  for delete
  to authenticated
  using (user_id = auth.uid());

-- ── 권한 ───────────────────────────────────────────────────────────────────
-- 로그인 사용자만 본인 행을 읽고 쓸 수 있고, 익명(anon) 사용자는 접근할 수 없다.
-- 발송 Edge Function 은 service_role 키로 RLS 를 우회해 전체 구독을 조회한다.
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;
