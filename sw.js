/* ============================================================================
 * 별별사주 (bbsaju.com) — Service Worker
 * ----------------------------------------------------------------------------
 *  • HTML(/) 및 모든 페이지 이동은 반드시 Network-First로 처리한다.
 *    (캐시 때문에 사용자가 수정본을 못 보는 일을 막기 위해서다.)
 *  • 웹 푸시(push) 수신 시 알림 표시 → 클릭하면 /?from=daily-push 로 이동.
 *  • 아이콘·매니페스트만 가볍게 캐시해 오프라인에서도 기본 화면이 뜬다.
 *  • 비밀값은 이 파일에 없다. (VAPID는 Supabase Edge Function Secrets에만 둔다.)
 *  • v3: 실제 웹 푸시 서버 연결(VAPID 공개키 반영) 배포에 맞춰 정적 캐시 이름 갱신.
 *  • v4: 큰 글씨 모드(large-text, 홈 2×3 타일) 배포에 맞춰 정적 캐시 이름 갱신.
 *  • v5: 문의 메일 help.bbstudio@gmail.com 변경 배포에 맞춰 정적 캐시 이름 갱신.
 *  • v6: 보안 패치(R5 SDK 버전 핀+SRI · R3 방침 · CSP·referrer 메타 · 보관함 HTML 정제) 배포에 맞춰 갱신.
 *  • v7: 별별 패밀리 3총사 크로스 링크(상단 별별손금 ↗ 탭) 배포에 맞춰 갱신.
 *  • v8: 3개 앱 통일 2줄 헤더(1줄 사주·타로·손금 3탭 / 2줄 가+ 큰 글씨·언어·로그인) 배포에 맞춰 갱신.
 *  • v9: 1줄 3탭 브랜드 아이콘 복원(icons/tab-saju.png·tab-tarot.png·tab-palm.png 로컬 아이콘 20×20) 배포에 맞춰 갱신.
 *  • v10: 큰 글씨 홈 정리(🌶️ 빨간맛 케미 궁합 한 줄·오늘 띠별운세) · 심층 분석 차액 ⭐ 별 1개 문구/차감 · 홈 화면에 추가 버튼 상시 표시 · AI 기반 고지 반영.
 *  • v11: 3개 앱 하단 카드 순서 통일(📚 내 보관함 → 🎁 별 나눠주기 → 🔔 아침 운세 알림 → 📲 홈 화면에 추가) 반영.
 *  • v12: 3개 앱 아침 알림 문구·배지·시간 표시 통일(제목·켜짐/꺼짐·매일 {시간} 문구·⏰ 알림 시간·권한 차단 안내, 4개 국어) 반영.
 *  • v13: 사업자정보 반영(사업자등록번호 882-25-02271 · 사업장 주소 · 상호 별별스튜디오 · 대표 박희경, 약관·개인정보 4개 국어 및 guide 약관·개인정보) 배포에 맞춰 정적 캐시 이름 갱신.
 *  • v14: 고객센터 전화번호 010-8082-9466(EN/JA/ZH +82-10-8082-9466) 반영(약관·개인정보 4개 국어 및 guide 약관·개인정보) 배포에 맞춰 정적 캐시 이름 갱신.
 *  • v15: 📲 '홈 화면에 앱으로 설치' 필 카드·2단계 안내 시트 개편(standalone 자동 숨김 · accepted 숨김+토스트 · dismissed 유지 · 4개 국어 KO·EN·JA·ZH) 배포에 맞춰 정적 캐시 이름 갱신.
 *  • v16: 📊 Google Analytics 4(GA4 · G-R2QB28SVJ1) 설치 — index·guide 6페이지 gtag.js + ga-init.js · CSP에 googletagmanager/google-analytics 최소 허용 · 개인정보처리방침 4개 국어 GA4 고지 반영 · ga-init.js 프리캐시.
 *  • v17: 👵 별별타로 간판 개명(빨간맛 → 사이다 할멈)에 맞춰 별별사주 업셀 교차 링크·약관 4개 국어의 타로 모드 이름 갱신(타로 `#spicy` 딥링크는 유지).
 *  • v18: 🎁 친구초대 '하루 최대 3명' 개편 — 초대 링크로 신규 첫 로그인 완료 기준 · 매일 자정(KST) 초기화 · 누적 제한 없음 · 초대 모달에 오늘 초대 N/3 카운터·조건 안내 · 4개 국어·약관·guide 반영 · auth-client-patch의 claim_referral 표시/오늘 카운트 갱신.
 *  • v19: 📊 익명 방문 카운터(visit-beacon.js) 추가 — 페이지 열림 1회 익명 방문 1건을 별별스튜디오 Supabase record_visit RPC 로 전송(개인정보 없음 · 하루마다 바뀌는 무작위 키 bb_vk_d · 실패해도 조용히 무시) · 프리캐시에 visit-beacon.js 포함.
 *  • v20: 🌐 언어 자동감지·?lang= 우선 적용 — 첫 방문 브라우저 언어(ko/ja/zh→해당 언어 · 그 외→en) · URL ?lang=(ko/en/ja/zh/zh-Hant/zh-TW/zh-HK/zh-MO, zh*→繁體中文) 최우선·localStorage 저장 · 상단 탭 교차 링크에 현재 언어 ?lang= 유지 · visit-beacon p_lang 반영(URL ?lang= 우선) · 프리캐시 visit-beacon.js?v=2.
 *  • v22: 🧱 하단 유틸리티 3카드 + 푸터 3개 앱 통일 (2026-12-30) — 푸터를 3줄(개인정보처리방침 · 이용약관 · 사주 가이드 / 문의 help.bbstudio@gmail.com / © 2026 별별사주 (bbsaju.com))로 정리(마지막 구분점 · 잔여 제거) · 보관함·별 나눠주기·아침 알림 카드 규격을 타로·손금과 동일하게 유지 · sw.js bbsaju-sw-v22.
 *  • v21: 🌍 언어별 공유 버튼·뒤로가기로 모달 닫기·외국어에서 카카오 로그인 숨김(2026-12-30) — 초대 모달 공유 행을 언어마다 다시 그림(ko KakaoTalk·Naver·SMS / en WhatsApp·Telegram·X / ja LINE·X·SMS / zh LINE·WhatsApp·FB + Copy·More, 5개로 More 잘림 해소) · 모달을 열면 history 엔트리를 쌓아 Back 이 앱을 나가지 않고 모달만 닫음 · EN/JA/ZH 로그인에서 카카오 버튼 숨김(Google 우선) · auth-client-patch.js?v=sharelang1 · sw.js bbsaju-sw-v21.
 *  • v23: 🔐 공개 페이지 점검 1·2·3번 수정 (2026-12-30) — 생년월일 기본값(실제 생일) 삭제·미입력 게이트(.birth-gate) · guide FAQ↔개인정보처리방침 문구 일치(Gemini API 전송) · 언어별 동적 meta/og·외국어 푸터 가이드 라벨·약관·충전팩 별 가격 5종 표기 통일.
 *  • v24: 📱 좁은 화면 줄바꿈 보정 + 로그인 안내문 정리 (2026-12-30) — 제목(.card-title)·서브페이지 제목 배지(#subTitleBadge)·배너·칩의 단어/별 단위(⭐ 별 1개 · ⭐ 1 Star · ⭐ 星1個 · ⭐ 1顆星) 줄바꿈 보정(한국어 keep-all · 일본어 auto-phrase · 줄 균형, 360·390px 가로 넘침 0) · 로그인 시트 안내문을 실제 라이브 상태(Google·카카오 로그인·이메일 로그인 링크)에 맞게 4개 국어로 갱신.
 *  • v25: 🎁 별 초대 '하루 최대 5명' 확대 (2026-12-31) — 하루 최대 3명 → 5명 (4개 국어 초대 모달·토스트·약관·guide·README·auth-client-patch 문구 · 오늘 초대 N/5 카운터 · REFERRER_DAILY_CAP 5) · auth-client-patch.js?v=daily5 · sw.js bbsaju-sw-v25.
 *  • v26: 🆓 무료 즉시 체험·로그인 시트 신뢰 정리·해외 출생지 (2026-12-31) — 비로그인 게스트도 생년월일 입력 시트에서 바로 무료 오늘의 운세 체험(타일·게이트 버튼 → 생년월일 시트, 로그인 유도는 결과 하단 저장 배너·헤더·초대에서만) · 로그인 시트 3줄 혜택(하루 최대 5명 유지)·개인정보처리방침/이용약관 링크·안심 문구 · EN StarSaju → ByeolByeol Saju · 출생지 '해외 / 모름' 옵션 + 해외 언어(en·ja·zh) 기본값(진태양시 OFF) · auth-client-patch.js?v=v26 · sw.js bbsaju-sw-v26.
 *  • v27: 📚 영어권 Saju Guide(/guide/en/) 추가 (2026-12-31) — ByeolByeol Saju 영문 사주사전 허브(사주팔자 기초·천간 10·지지 12·오행·일간·2027 Fire Goat Year 丁未·FAQ·Article/FAQPage JSON-LD·og-en.png·hreflang ko↔en) + 영문 Privacy Policy/Terms · 메인 앱 푸터 가이드 링크를 언어별로 연결(ko /guide/ · en·ja·zh /guide/en/, 기준 '(Korean)' 제거·(EN) 표시) · sitemap.xml에 /guide/en/ 추가 · sw.js bbsaju-sw-v27.
 *  • v28: 💵 해외 3개 언어(EN·JA·ZH) 별(⭐) 가격 표기 현지 통화 통일 (2026-12-31) — EN $0.99/$1.99/$2.99/$4.99/$9.99 · JA ¥150/¥300/¥450/¥750/¥1,500 · ZH NT$30/NT$60/NT$90/NT$150/NT$300 (4개 국어 초대 모달 가격 안내·약관·guide/en FAQ·환불 예시·UP_PRICES · ko 원화 가격은 그대로) · 생년월일 입력 시트(profileSheet)에 4개 국어 개인정보 안심 문구 추가(🔒 로그인하지 않으면 생년월일은 서버에 저장되지 않아요 · 내 기기에서만 계산) · sw.js bbsaju-sw-v28.
 *  • v30: ✂️ 출생 지역·진태양시 보정 제거 + 🔗 PC 3열 미니 타일 클릭 연결 (2026-12-31) — 프로필 시트(profileSheet) 4개 국어에서 출생 지역 드롭다운·진태양시 보정 체크박스 제거(생년월일·태어난 시간·성별 + 🔒 안심 문구 + 저장 버튼만) · 계산은 항상 표준시 기준(보정 0분) · 요약 바 "{date} · {gender}" · 예전 localStorage(saju_city·saju_use_tst) 정리 · AI 풀이에 city 미전송 · 좌·우 패널 미니 타일 8개 `<a>` 링크(타로 #daily·#spicy·#love / 손금 #palm·#compat·#2027, 현재 언어 ?lang= 유지 · syncSisterLinks 동기화 · 호버 리프트 효과) · sw.js bbsaju-sw-v30.
 *  • v29: 🖥️ PC 3열 홈 (2026-12-31) — 1120px 이상 + 홈(#panel-home) 활성일 때만 왼쪽 별별타로(라벤더)·가운데 별별사주(기존 홈·헤더·푸터 그대로, 골드 테두리·글로우)·오른쪽 별별손금(민트) 3열 표시 · 리딩·심층분석 진입 시 좌·우 패널 숨김 → 가운데 1열 집중 모드(기존 520px) · ← 홈 복귀 시 3열 · 모바일·태블릿(<1120px)은 기존 1열과 동일(좌·우 display:none) · 4개 국어(KO·EN·JA·ZH, 현지 통화 $0.99/¥150·¥300/NT$30·NT$60) · 좌·우 열기 버튼 현재 언어 ?lang= 유지 · 상태 토글 JS 클래스(html.bb-home-3col) + CSS :has(#panel-home.active) 이중 안전장치 · sw.js bbsaju-sw-v29.
 *  • v31: 🧹 FAQ·개인정보처리방침 출생 지역 옛 문구 정리 (2026-12-31) — guide/index.html·guide/en/index.html FAQ(JSON-LD 포함)·본문에서 출생 지역 선택·진태양시 보정 기능 설명 제거(입력한 표준시 그대로 계산·진태양시 보정은 하지 않음 안내) · guide/saju-basics.html은 진태양시 개념 설명만 남기고 별별사주 UI 언급 삭제 · index.html 개인정보처리방침 모달 4개 국어(KO·EN·JA·ZH)와 guide/privacy.html·guide/en/privacy.html 수집 항목을 생년월일(양력)·태어난 시간·성별로 통일(출생 지역(도시)·Gemini 전송 도시 제거) · guide/five-elements.html·guide/zodiac-2027.html '출생 지역' 문구 제거 · sw.js bbsaju-sw-v31.
 *  • v32: 🛡️ 자동번역 방지·lang 동기화 (2026-12-31) — <meta name="google" content="notranslate"> + <html translate="no" class="notranslate">(index.html·en/index.html) · ?lang= 전환 시 document.documentElement.lang = ko/en/ja/zh-Hant 동기화 확인 · sw.js bbsaju-sw-v32.
 *  • v33: 🎨 PC 3열 홈 상·하단 일직선 정렬 + 📲 별별타로 옆 '바탕화면 바로가기' + 🧾 3개 공통 푸터(AI 기반 표기) (2027-01-01) — ① ≥1120px 홈에서 3열을 같은 너비(1fr×3)·같은 높이로 늘리고 하단 열기 버튼 라인을 픽셀까지 일치 ② 가운데 별별사주: PC 첫화면에서만 탭·가+ 큰 글씨 줄을 숨기고 좌우 카드와 같은 높이의 배지 행 + 타이틀(bbsaju.com) 옆에 언어·로그인 배치, 빨간맛·보관함·별 나눠주기·아침 알림·홈 화면 설치 숨김, 맨 아래 '별별사주 열기 →'(오늘의 운세 진입) ③ 별별타로 타이틀 옆 '📲 바탕화면 바로가기'(4개 국어 · 기존 beforeinstallprompt/설치 안내 시트 연결) · 별별타로 미니 타일 RWS 78장(💰 금전 아이콘)·레노먼드 36장(💖 하트 아이콘) 배지를 '사이다 할멈'과 같은 ⭐ 별 1개 배지로 통일 · 오늘의 1장 부제 '정통타로 78장'(EN Classic RWS 78 · JA 正統タロット78枚 · ZH 正統塔羅78張) · 별별손금 미니 타일 4개를 실제 songeum.bbsaju.com 홈과 동일하게(✨ 오늘의 손금 기운 무료 → ✋ 내 손금 정밀 풀이 ⭐ 별 1개·990원 → 💞 손금 궁합 ⭐ 별 2개·1,900원 → 🐑 2027 정미년 운 흐름 ⭐ 별 1개·990원, 링크 #daily·#palm·#compat·#2027, 해외 $0.99/$1.99·¥150/¥300·NT$30/NT$60) ④ 개인정보처리방침·이용약관·사주 가이드·문의·사업자 정보·AI 기반 표기를 3열 아래 전체 너비 공통 푸터로 이동(모바일·세부 화면은 기존 그대로) ⑤ 다른 별별 앱 링크에 ko 포함 항상 ?lang= 명시(언어 연동 버그 수정).
 *  • v34: 🍪 공통 언어 쿠키 bb_lang(.bbsaju.com) 동기화 + 뒤로가기(bfcache·back_forward) 복귀 시 쿠키 최우선 반영 (2027-01-01) — ① 언어 변경·부팅 확정 시 bb_lang=<ko|en|ja|zh> 쿠키 저장(Domain=.bbsaju.com·Path=/·Max-Age=1년·SameSite=Lax·Secure, 로컬 테스트는 Domain/Secure 생략) ② 새 탭/직접 진입은 ?lang= → bb_lang → localStorage → navigator.language → ko ③ 뒤로가기·pageshow(persisted) 복원 시 bb_lang 최우선으로 UI·교차 앱 링크(href ?lang=) 즉시 갱신 ④ 교차 앱 링크는 ko 도 항상 ?lang=ko 명시 ⑤ sw.js bbsaju-sw-v34.
 *  • v35: 💵 PC 3열 홈 가격 배지 통일 + 별별사주 타일 2×2 정리 (2027-01-01) — ① 별별타로·별별사주 카드 배지를 별별손금과 같은 가격 포함 형식으로 통일(KO ⭐ 별 1개 · 990원 · EN ⭐ 1 Star · $0.99 · JA ⭐ 星1個 · ¥150 · ZH ⭐ 星星 1 顆 · NT$30, PC 3열 홈에서만 가격 접미사 표시·모바일 pill 그대로) ② 별별사주 PC 첫화면 타일을 2×2(오늘의 운세·신년운세·연애·궁합·재물·직장)로 줄이고 나머지 건강운·펫궁합은 좌측 타로 '7덱 전체'처럼 콤팩트 알약 버튼 2개로(클릭 시 해당 탭 진입) ③ sw.js bbsaju-sw-v35.
 *  • v36: 🔒 블러 결제 게이트 스위치 (기본 OFF, 2027-01-01) — ① <head> 중앙 스위치 window.BB_PAYWALL_BLUR_ENABLED = false (결제 열릴 때 true 한 글자로 라이브 ON) · QA 미리보기 ?preview_paywall=1 또는 localStorage.bb_preview_paywall='1' 에서만 강제 ON(기본 방문자는 기존 무료 미리보기와 100% 동일) ② 유료 5개 탭(신년운세·연애·궁합·재물·직장·합격·건강·펫궁합 — today 무료 제외)에서 점수·한 줄 타이틀·첫 요약 2줄까지 선명하게, 그 아래(행운 색·숫자·방향, 상세 풀이, 심층 분석, 공유)는 blur(6px)+user-select/pointer-events none+그라데이션 페이드+🔒 오버레이 카드 ③ 하단 고정 CTA 바(4개 국어 현지 가격 990원·$0.99·¥150·NT$30) 클릭 시 기존 로그인/별 안내 모달 ④ sw.js bbsaju-sw-v36.
 *  • v37: 📜 만세력 엔진 정밀 보강 (2027-01-01) — ① 음력 생일·윤달 입력/양력 변환(profileSheet 4개 국어 양력/음력 토글·윤달 체크·localStorage 저장, KARI 기준 1920~2050 오프라인 테이블 내장, 요약 바·사주 화면에 변환 양력 표시) ② 한국 서머타임(1948~1951·1955~1960·1987~1988 −60분) · 옛 표준시(1954-03-21~1961-08-09 UTC+8:30 +30분) 자동 보정(KO 기본 ON · EN/JA/ZH 기본 OFF · 결과 화면에 보정 배지) ③ 태양 황경 VSOP87+IAU1980 장동+ΔT 정밀 계산으로 절입 시각 오차 ±20초 수준(v36 근사식 ±12분) · 23:00 일주 변경(자시 환일) 기준 명시 ④ 지장간(여기·중기·정기)·대운수(양남음녀 순행/음남양녀 역행 · 절입까지 일수÷3 반올림) 표시 + window.lastChart·AI 데이터 포함 ⑤ sw.js bbsaju-sw-v37.
 *  • v38: ⭐ 별 유효기간 1년 약관·충전 안내 (2027-01-01) — 이용약관 4개 국어(⭐ 별의 충전·사용)에 "⭐ 별의 유효기간은 결제·지급일로부터 1년입니다(유료·무상 동일)"(EN·JA·ZH 동일) 추가 · 별 나눠주기(별 충전) 모달 별 가격 안내에 "유효기간 1년"(EN Valid for 1 year · JA 有効期限 1年 · ZH 有效期限 1年) · guide 약관 KO·EN 반영 · sw.js bbsaju-sw-v38.
 *  • v39: 🌍 외국어(EN·JA·ZH) 로그인 모달에서 카카오·네이버 버튼 숨김 (2027-01-02) — `html:not([lang="ko"]) #loginSheet .sns-kakao, html:not([lang="ko"]) #loginSheet .sns-naver { display:none !important }` 추가로 외국어 로그인은 Google+이메일만 노출(한국어는 기존 그대로: 카카오·Google·이메일) · 언어 전환 시 html lang 변경으로 즉시 반영 · applyLang의 카카오 인라인 숨김 제거(KO 인라인 스타일 미간섭, auth-client-patch 네이버 숨김과 충돌 없음) · sw.js bbsaju-sw-v39.
 *  • v40: 🎁 초대 전환 3가지 개선 (2027-01-02) — ① 결과 화면 모든 .share-row(11개: love·wealth·exam·career·health·pet·spicychem·saju·today·year2027·match)에 컴팩트 파스텔 알약 `🎁 둘 다 ⭐+1`(EN 🎁 +1 Star Each · JA 🎁 二人とも⭐+1 · ZH 🎁 雙方各得⭐+1) 추가 → 클릭 시 refreshTicketUI()+open 으로 #shareTicketSheet 열림 ② PC 3열 홈(html.bb-home-3col)에 `#pcShareInviteBtn`(`🎁 초대하고 ⭐ 받기`, 4개 국어) 알약 노출 — 모바일은 기존 ref-card 그대로 ③ #shareTicketSheet 상단 refConditionNote를 한 줄 카피로(친구 첫 로그인 시 둘 다 ⭐ 1개 · 하루 최대 5명 / 4개 국어), 기술 유의문은 접힌 details의 refPreviewNote·auth-client-patch ticketNoteLive(출시 전 무료 미리보기)에 유지 · auth-client-patch.js?v=v27 · sw.js bbsaju-sw-v40.
 * ========================================================================== */
"use strict";

const SW_VERSION = "bbsaju-sw-v40";
const STATIC_CACHE = SW_VERSION + "-static";

function scopeUrl(path) {
  try { return new URL(path, self.registration.scope).href; } catch (e) { return path; }
}

const PRECACHE = [
  "manifest.webmanifest",
  "icons/icon-192-v2.png",
  "icons/icon-512-v2.png",
  "icons/icon-maskable-512-v2.png",
  "icons/apple-touch-icon-v2.png",
  "icons/tab-saju.png",
  "icons/tab-tarot.png",
  "icons/tab-palm.png",
  "favicon.png",
  "ga-init.js",
  "visit-beacon.js?v=2"
];

const DEFAULT_PUSH = {
  title: "오늘의 운세가 도착했어요 ☀️",
  body: "별별사주에서 오늘의 운세를 확인해 보세요",
  url: "/?from=daily-push",
  tag: "bbsaju-daily-fortune"
};

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => Promise.all(
        PRECACHE.map((p) => cache.add(new Request(scopeUrl(p), { cache: "reload" })).catch(() => {}))
      ))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .catch(() => {})
  );
});

function isHtmlRequest(req, url) {
  if (req.mode === "navigate") return true;
  const accept = req.headers.get("accept") || "";
  if (accept.indexOf("text/html") !== -1) return true;
  if (url.pathname === "/" || url.pathname.endsWith("/")) return true;
  return /\.html?$/i.test(url.pathname);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // CDN · Supabase 등 외부 요청은 그대로 통과

  if (isHtmlRequest(req, url)) {
    // Network-First — 항상 최신 HTML을 먼저 받아 온다.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            const key = new Request(url.origin + url.pathname, { method: "GET" });
            caches.open(STATIC_CACHE).then((cache) => cache.put(key, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true })
            .then((hit) => hit || caches.match(scopeUrl("index.html")) || new Response(
              "<!doctype html><meta charset='utf-8'><title>별별사주</title><p style='font-family:sans-serif;padding:24px'>인터넷 연결을 확인해 주세요. 연결되면 별별사주가 바로 열려요.</p>",
              { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
            ))
        )
    );
    return;
  }

  // 같은 도메인 정적 자산: Network-First + 캐시 폴백 (수정본이 항상 우선)
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match(req, { ignoreSearch: true })))
  );
});

/* ───────────────────────────── 웹 푸시 ───────────────────────────── */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    if (event.data) {
      try { data = event.data.json() || {}; } catch (e) { data = { body: event.data.text() }; }
    }
  } catch (e) { data = {}; }

  const title = (data && typeof data.title === "string" && data.title) || DEFAULT_PUSH.title;
  const body = (data && typeof data.body === "string" && data.body) || DEFAULT_PUSH.body;
  const url = (data && typeof data.url === "string" && data.url) || DEFAULT_PUSH.url;
  const tag = (data && typeof data.tag === "string" && data.tag) || DEFAULT_PUSH.tag;
  const icon = scopeUrl("icons/icon-192-v2.png");

  const options = {
    body: body,
    icon: icon,
    badge: icon,
    tag: tag,
    renotify: true,
    data: { url: url },
    vibrate: [80, 40, 80]
  };
  if (data && Array.isArray(data.actions) && data.actions.length) options.actions = data.actions;

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || DEFAULT_PUSH.url;
  let target;
  try { target = new URL(rawUrl, self.location.origin).href; } catch (e) { target = scopeUrl(DEFAULT_PUSH.url); }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        let sameOrigin = false;
        try { sameOrigin = new URL(client.url).origin === self.location.origin; } catch (e) {}
        if (sameOrigin) {
          try { client.postMessage({ type: "bbsaju-push-click", url: rawUrl }); } catch (e) {}
          return Promise.resolve(client.focus())
            .then(() => { try { return client.navigate(target).catch(() => client); } catch (e) { return client; } })
            .catch(() => client);
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(target) : null;
    })
  );
});

self.addEventListener("message", (event) => {
  const msg = event.data || {};
  if (msg && msg.type === "bbsaju-skip-waiting") {
    try { self.skipWaiting(); } catch (e) {}
  }
});
