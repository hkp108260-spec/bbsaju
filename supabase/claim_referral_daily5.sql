-- ============================================================================
--  별별사주 · 별별타로 · 별별손금 (bbsaju / tarot / songeum) — 🎁 친구초대 '하루 최대 5명' hot patch
--  Project : gawrhizkwnisbppgazfl (https://gawrhizkwnisbppgazfl.supabase.co)
-- ----------------------------------------------------------------------------
--  ⚠️ 이 파일은 patch_daily_3.sql / claim_referral_daily3.sql ('하루 최대 3명', 미실행)을 대체합니다.
--     daily3 파일은 실행하지 말고 이 파일(claim_referral_daily5.sql = patch_daily_5.sql)만 실행하세요.
--     (2026-12-31 — 사용자 요청: 별초대를 하루 최대 3명 → 5명으로 확대)
--
--  Paste this whole file into Supabase SQL Editor (postgres):
--    https://supabase.com/dashboard/project/gawrhizkwnisbppgazfl/sql/new
--  → Run. Takes ~2 seconds and is safe to re-run (idempotent).
--
--  Rule (2026-12-31 개편 · 하루 최대 5명)
--   • 신규 첫 로그인 완료 기준: 초대 링크로 처음 로그인(또는 코드 직접 등록)한 친구
--   • 초대한 사람 & 친구 둘 다 ⭐ 별 1개씩
--   • 하루 최대 5명 (KST 00:00 초기화 · Asia/Seoul 날짜 기준으로 오늘 들어온 referrals 카운트)
--   • 누적 총량 제한 없음 (lifetime cap 없음)
--   • 친구(referred)는 추천인의 오늘 상한과 무관하게 항상 +1
--   • 추천인(referrer)은 오늘 5명까지 +1, 이미 5명이면 referrer_capped = true로 응답
--   • 안티어뷰징 유지: 잘못된 코드(invalid_code) · 본인 코드(self_referral) · 이미 사용(already_redeemed) ·
--     맞초대 순환(cycle_not_allowed) 차단, 두 프로필 행 결정적 순서 잠금, referred_id UNIQUE
--   • Returns jsonb: { ok, message, tickets, referrer_capped, referrer_daily_count, referrer_daily_cap }
--
--  This file replaces public.claim_referral(text) and adds a helper index.
--  Existing grants (execute to authenticated) are preserved by CREATE OR REPLACE.
--  NOTE: 이전 patch_daily_3.sql(하루 최대 3명)·patch_cap_5.sql(평생 최대 5장)을 대체합니다.
--        라이브 DB에 반영해야 서버 RPC가 '하루 5명' 상한으로 동작합니다
--        (미반영 시 서버는 계속 기존 상한 — 즉 지금 라이브는 아직 '하루 3명' 이전의 기존 상한).
-- ============================================================================

create index if not exists referrals_referrer_created_idx
  on public.referrals (referrer_id, created_at desc);

create or replace function public.claim_referral(p_ref_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid             uuid := auth.uid();
  v_code            text;
  v_referrer_id     uuid;
  v_tickets         integer;
  v_referred_by     uuid;
  v_ref_today       integer;
  v_referrer_capped boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'auth_required', 'tickets', null, 'referrer_capped', false);
  end if;

  v_code := upper(btrim(coalesce(p_ref_code, '')));

  -- Caller's profile must already exist (created by the auth.users trigger).
  select p.tickets, p.referred_by
    into v_tickets, v_referred_by
    from public.profiles p
   where p.id = v_uid;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'profile_not_found', 'tickets', null, 'referrer_capped', false);
  end if;

  if v_code !~ '^BB[A-HJ-NP-Z2-9]{4}$' then
    return jsonb_build_object('ok', false, 'message', 'invalid_code', 'tickets', v_tickets, 'referrer_capped', false);
  end if;

  select p.id
    into v_referrer_id
    from public.profiles p
   where p.ref_code = v_code;

  if v_referrer_id is null then
    return jsonb_build_object('ok', false, 'message', 'invalid_code', 'tickets', v_tickets, 'referrer_capped', false);
  end if;

  if v_referrer_id = v_uid then
    return jsonb_build_object('ok', false, 'message', 'self_referral', 'tickets', v_tickets, 'referrer_capped', false);
  end if;

  -- Lock both profile rows in a deterministic order (by uuid) so two
  -- simultaneous claims cannot deadlock or double-count.
  perform 1 from public.profiles where id = least(v_uid, v_referrer_id) for update;
  perform 1 from public.profiles where id = greatest(v_uid, v_referrer_id) for update;

  -- Re-read after acquiring the lock (state may have changed while waiting).
  select p.tickets, p.referred_by
    into v_tickets, v_referred_by
    from public.profiles p
   where p.id = v_uid;

  if v_referred_by is not null then
    return jsonb_build_object('ok', false, 'message', 'already_redeemed', 'tickets', v_tickets, 'referrer_capped', false);
  end if;

  -- Block a direct two-way loop: A invited B (B claimed A's code), then A tries
  -- to claim B's code back. Normal referrals (and A→B→C chains) are unaffected.
  if exists (
    select 1
      from public.referrals r
     where r.referrer_id = v_uid
       and r.referred_id = v_referrer_id
  ) then
    return jsonb_build_object('ok', false, 'message', 'cycle_not_allowed', 'tickets', v_tickets, 'referrer_capped', false);
  end if;

  -- Referrer cap (5 referral tickets per day, KST 00:00 reset, no lifetime cap):
  -- count the referrer's referrals created today (Asia/Seoul) BEFORE inserting
  -- this one. The referrer row is locked above, so concurrent claims for the
  -- same referrer are serialized here.
  select count(*)::integer
    into v_ref_today
    from public.referrals r
   where r.referrer_id = v_referrer_id
     and r.created_at >= (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul');

  if v_ref_today >= 5 then
    v_referrer_capped := true;
  end if;

  insert into public.referrals (referrer_id, referred_id, ref_code)
  values (v_referrer_id, v_uid, v_code)
  on conflict (referred_id) do nothing;

  if not found then
    -- Unique constraint already satisfied by another request.
    select p.tickets into v_tickets from public.profiles p where p.id = v_uid;
    return jsonb_build_object('ok', false, 'message', 'already_redeemed', 'tickets', v_tickets, 'referrer_capped', false);
  end if;

  -- Referred friend: always receives +1 ticket, even if the referrer is capped.
  update public.profiles
     set tickets = tickets + 1,
         referred_by = v_referrer_id
   where id = v_uid
   returning tickets into v_tickets;

  -- Referrer: +1 only while under today's 5-referral cap.
  if not v_referrer_capped then
    update public.profiles
       set tickets = tickets + 1
     where id = v_referrer_id;
  end if;

  -- Count the referrer's referrals today AFTER this insert (for UI display).
  select count(*)::integer
    into v_ref_today
    from public.referrals r
   where r.referrer_id = v_referrer_id
     and r.created_at >= (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul');

  return jsonb_build_object(
    'ok', true,
    'message', 'ok',
    'tickets', v_tickets,
    'referrer_capped', v_referrer_capped,
    'referrer_daily_count', v_ref_today,
    'referrer_daily_cap', 5
  );
end;
$$;

-- Ask PostgREST (Supabase API) to pick up the replaced function immediately.
notify pgrst, 'reload schema';
