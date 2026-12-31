/* ============================================================================
 * 별별사주 (bbsaju.com) — 🔔 아침 운세 알림 (웹 푸시 + PWA) 클라이언트 패치
 * ----------------------------------------------------------------------------
 *  • PWA manifest 연결·Service Worker(sw.js) 등록
 *  • 홈 '내 보관함' 바로 아래 카드 + '오늘의 운세' 화면 하단 + 계정 메뉴 안 ON/OFF 스위치
 *  • 알림 시간 선택(07·08(기본)·09·10·12·18·20·21시 KST · localStorage + send_hour)
 *  • v1.3.0 (2026-12-28): '📲 홈 화면에 앱으로 설치' 필 카드로 개편 (4개 국어)
 *      - 홈 하단 유틸리티 영역(아침 알림 카드 바로 아래) · standalone 설치 앱에서는 자동 숨김
 *      - beforeinstallprompt 준비됨 → 원탭 설치 팝업 (수락 → 버튼 숨김 + 토스트 / 취소 → 버튼 유지)
 *      - iOS Safari → 2단계(공유 → 홈 화면에 추가) 안내 시트 · Android Chrome·Samsung Internet →
 *        2단계(⋮/≡ 메뉴 → 설치 및 바로가기 만들기/홈 화면에 추가) 안내 시트 · PC → 2단계 안내 시트
 *      - Android 인앱 브라우저(카카오·인스타·네이버·Facebook·WebView 등) → 크롬 intent 링크 시트
 *      - History API: 뒤로가기 1번으로 시트만 닫힘 · X/배경/Esc/확인 닫기 · ?install=1 진입 → 안내 시트 자동 오픈
 *  • 🔔 테스트 알림 미리보기 (Service Worker showNotification)
 *  • 실제 매일 자동 발송: 공개 VAPID 키가 이 파일에 채워지고 Supabase
 *    (push_subscriptions 테이블 + send-daily-push Edge Function + pg_cron)이
 *    연결됐을 때만 pushManager.subscribe + DB 저장을 시도한다.
 *
 *  안전 원칙
 *   - 첫 방문 시 Notification.requestPermission() 자동 팝업 금지(스위치 클릭 때만).
 *   - VAPID "비밀키"는 절대 이 공개 파일에 넣지 않는다. 공개키만 여기에 둔다.
 *   - 서버가 아직 연결되지 않았으면 "저장됨 + 연결 후 자동 도착"으로 정직하게 안내.
 *
 *  LOCALIZATION: ko / en / ja / zh-TW (사이트의 document.documentElement.lang 추적)
 *  • 2026-12-27 (v1.1.1): 3개 앱(사주·타로·손금) 아침 알림 문구 통일 — 제목·켜짐/꺼짐 배지·
 *    매일 {시간} 문구·⏰ 알림 시간 라벨·권한 차단 안내(차단일 때만) · 4개 국어(JA 배지 ON/OFF).
 * ========================================================================== */
(function () {
  "use strict";

  /* ── 1. 설정 ──────────────────────────────────────────────────────────── */
  var CFG = {
    // VAPID "공개" 키만 (예: BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U).
    // 비어 있으면: 알림 설정만 저장 + 테스트 알림 미리보기만 동작 (정직 안내).
    // 비밀키(VAPID_PRIVATE_KEY)는 Supabase Edge Function Secrets에만 둔다.
    VAPID_PUBLIC_KEY: "BMhRVJ7JJ0gEKCFhaeDL1knt8UHNPEoDotfP7DB1diCHWhAMIpOIjuI1hkM45ai0q8vkpVUe5YsKaIFRPh7Dqrw",
    SUPABASE_URL: "https://gawrhizkwnisbppgazfl.supabase.co",
    SUPABASE_ANON_KEY: "sb_publishable_eowr2ruHaJF54mHckcWayw_9CLHZ07c",
    TABLE: "push_subscriptions",
    NOTIFY_HOUR: 8,
    NOTIFY_HOURS: [7, 8, 9, 10, 12, 18, 20, 21],
    SW_URL: "sw.js",
    ICON_URL: "icons/icon-192-v2.png",
    PUSH_URL: "/?from=daily-push",
    TEST_TAG: "bbsaju-daily-preview",
    // 크롬으로 바로 이동하는 안드로이드 intent 링크 (크롬 없으면 브라우저로 폴백)
    INSTALL_URL: "https://bbsaju.com/?install=1",
    INTENT_URL: "intent://bbsaju.com/?install=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fbbsaju.com%2F%3Finstall%3D1;end"
  };

  var LS_PREF = "bbsaju_daily_push";     // "on" | "off"
  var LS_HOUR = "bbsaju_daily_push_hour"; // "7" | "8" | ... (KST 시, 기본 8)
  var LS_INSTALL_HINT = "bbsaju_pwa_install_hint";

  /* ── 2. 4개 언어 문구 ─────────────────────────────────────────────────── */
  var PUSH_I18N = {
    ko: {
      brand: "별별사주",
      cardTitle: "아침 운세 알림",
      pillOn: "켜짐",
      pillOff: "꺼짐",
      subOn: "매일 {time}에 도착해요 · 원치 않으면 언제든 OFF",
      subOnPending: "매일 {time} 예약됨 · 발송 서버 연결 후 자동 도착",
      subOff: "매일 {time} · 오늘의 운세를 무료로 보내 드려요",
      homeSubDenied: "알림이 차단되어 있어요 · 눌러서 허용 방법 보기",
      switchOnAria: "아침 운세 알림 끄기",
      switchOffAria: "아침 운세 알림 켜기",
      testBtn: "🔔 테스트 알림 미리보기",
      guideBtn: "📲 홈 화면·설정 안내",
      notePending: "알림 설정이 저장되었어요. 매일 발송 서버 연결 후 선택한 시간에 자동으로 도착해요! 지금은 ‘테스트 알림 미리보기’로 알림창을 바로 볼 수 있어요.",
      noteDenied: "브라우저 설정에서 알림을 ‘허용’으로 바꾸면 다시 켤 수 있어요.",
      noteIos: "아이폰은 Safari 공유 버튼 → 홈 화면에 추가 후 알림을 켤 수 있어요.",
      noteUnsupported: "이 브라우저에서는 알림을 지원하지 않아요.",
      toastOnPending: "🔔 아침 운세 알림이 켜졌어요! (발송 서버 연결 후 매일 도착해요)",
      toastOnReady: "🔔 아침 운세 알림이 켜졌어요! 매일 {time}에 도착해요",
      toastOff: "아침 운세 알림을 껐어요",
      toastDenied: "알림 권한이 꺼져 있어요. 브라우저 설정에서 허용으로 바꿔 주세요",
      toastPermissionDismissed: "알림을 켜려면 권한 요청에서 ‘허용’을 눌러 주세요",
      toastTestSent: "🔔 테스트 알림을 보냈어요! 알림창을 확인해 보세요",
      toastTestFail: "테스트 알림을 보여 주지 못했어요. 잠시 후 다시 시도해 주세요",
      toastIosInstall: "아이폰은 홈 화면에 추가한 뒤 알림을 켤 수 있어요",
      toastUnsupported: "이 브라우저는 알림을 지원하지 않아요",
      toastInstallUnavailable: "지금은 홈 화면 추가 버튼을 바로 띄울 수 없어요. 브라우저 메뉴에서 ‘홈 화면에 추가’를 선택해 주세요",
      toastSubscribeFail: "알림 구독을 만들지 못했어요. 잠시 후 다시 시도해 주세요",
      sheetTitle: "🔔 아침 운세 알림 설정",
      sheetDesc: "매일 {time}(한국 시간)에 오늘의 운세를 무료로 알려 드려요. 원치 않으면 이 스위치를 언제든 끌 수 있어요.",
      statusOn: "알림이 켜져 있어요",
      statusPending: "알림 설정이 저장됐어요 (발송 서버 연결 대기 중)",
      statusOff: "알림이 꺼져 있어요",
      statusDenied: "브라우저에서 알림이 차단되어 있어요",
      statusUnsupported: "이 브라우저는 알림을 지원하지 않아요",
      statusIos: "홈 화면에 추가한 뒤 알림을 켤 수 있어요",
      statusTime: "매일 {time} (KST) · 오늘의 운세 무료",
      iosTitle: "아이폰에서 알림 켜는 방법",
      ios1: "Safari 하단의 공유 버튼(□↑)을 눌러요",
      ios2: "‘홈 화면에 추가’를 선택해요",
      ios3: "홈 화면의 별별사주 아이콘으로 열어 알림을 켜요",
      installTitle: "홈 화면에 앱으로 설치",
      installSub: "메뉴 찾을 필요 없이 한 번에 바로 열기",
      installBtn: "📲 홈 화면에 앱으로 설치",
      installNote: "홈 화면에 추가하면 앱처럼 한 번에 열리고, 아이폰에서도 알림을 받을 수 있어요.",
      installSheetTitle: "📲 홈 화면에 앱으로 설치",
      installSheetDesc: "메뉴 찾을 필요 없이 한 번에 바로 열기",
      installNowBtn: "📲 지금 바로 설치하기",
      installPreparing: "설치 버튼을 준비하고 있어요… 잠시 후 아래 버튼이 켜져요.",
      installReadyNote: "아래 버튼을 누르면 설치 창이 바로 떠요.",
      installAlreadyNote: "이미 홈 화면에 앱으로 설치해서 사용 중이에요 ✨",
      guideIosTitle: "아이폰(Safari)에서 설치하기",
      guideIos1: "하단 ‘공유’ 버튼 탭",
      guideIos2: "‘홈 화면에 추가’ 탭",
      guideIosNote: "오른쪽 위 ‘추가’를 누르면 홈 화면에 생겨요.",
      guideIosInApp: "카카오톡·인스타 등 앱 안이라면 먼저 ‘Safari로 열기’를 눌러 주세요.",
      guideAndroidTitle: "안드로이드에서 설치하기",
      guideAndroid1: "오른쪽 위 ‘⋮’ 또는 아래 ‘≡’ 메뉴",
      guideAndroid2: "‘설치 및 바로가기 만들기’ 또는 ‘홈 화면에 추가’",
      guideAndroidNote: "메뉴 이름은 브라우저마다 조금 다를 수 있어요.",
      guideDesktopTitle: "PC 브라우저에서 설치하기",
      guideDesktop1: "주소창 오른쪽 설치 아이콘 또는 ‘⋮’ 메뉴",
      guideDesktop2: "‘앱 설치’ 선택",
      guideDesktopNote: "설치하면 앱처럼 열 수 있어요.",
      installInAppTitle: "앱 안에서는 바로 설치할 수 없어요",
      installInAppDesc: "지금 보시는 앱(카카오톡·인스타 등)에서는 홈 화면 추가가 막혀 있어요. 크롬으로 열면 한 번에 설치할 수 있어요.",
      installOpenChrome: "크롬으로 바로 열기 →",
      installInAppTip: "버튼을 눌러도 크롬이 안 열리면 오른쪽 위 ‘⋮’ → ‘다른 브라우저로 열기’ → Chrome을 선택해 주세요.",
      confirmBtn: "확인",
      toastInstalled: "✅ 홈 화면에 앱으로 설치했어요!",
      deniedTitle: "알림 다시 켜기",
      deniedGuide: "브라우저 설정에서 알림을 ‘허용’으로 바꾼 뒤 다시 시도해 주세요.",
      testTitle: "오늘의 운세가 도착했어요 ☀️",
      testBody: "별별사주에서 오늘의 운세를 확인해 보세요 (테스트 알림)",
      closeLabel: "닫기",
      acctLabel: "아침 운세 알림",
      timeLabel: "알림 시간",
      timeSelectAria: "알림 받을 시간 선택 (한국 시간 기준)",
      timeChangeToast: "⏰ 알림 시간을 {time}로 설정했어요",
      hours: { 7: "오전 7:00", 8: "오전 8:00", 9: "오전 9:00", 10: "오전 10:00", 12: "낮 12:00", 18: "오후 6:00", 20: "오후 8:00", 21: "오후 9:00" }
    },
    en: {
      brand: "ByeolByeol Saju",
      cardTitle: "Morning Fortune Alert",
      pillOn: "ON",
      pillOff: "OFF",
      subOn: "Arrives daily at {time} · Turn OFF anytime",
      subOnPending: "Scheduled for {time} · Auto-delivery once the server is connected",
      subOff: "Daily at {time} · Free today's fortune delivered to you",
      homeSubDenied: "Notifications are blocked · Tap to see how to allow",
      switchOnAria: "Turn off morning fortune alerts",
      switchOffAria: "Turn on morning fortune alerts",
      testBtn: "🔔 Preview test notification",
      guideBtn: "📲 Home screen & settings",
      notePending: "Your alert setting is saved. It will arrive automatically at your chosen time once the daily sending server is connected! For now, tap 'Preview test notification' to see how it looks.",
      noteDenied: "Switch notifications to 'Allow' in your browser settings to turn this back on.",
      noteIos: "On iPhone, tap Share → Add to Home Screen first, then turn alerts on.",
      noteUnsupported: "This browser doesn't support notifications.",
      toastOnPending: "🔔 Morning fortune alerts are on! (They'll arrive daily once the sending server is connected)",
      toastOnReady: "🔔 Morning fortune alerts are on! Arriving daily at {time}",
      toastOff: "Morning fortune alerts turned off",
      toastDenied: "Notifications are blocked. Please allow them in your browser settings",
      toastPermissionDismissed: "Please tap 'Allow' on the permission prompt to turn alerts on",
      toastTestSent: "🔔 Test notification sent! Check your notification shade",
      toastTestFail: "Couldn't show the test notification. Please try again in a moment",
      toastIosInstall: "On iPhone, add to Home Screen first to enable alerts",
      toastUnsupported: "This browser doesn't support notifications",
      toastInstallUnavailable: "The install button isn't available right now. Choose 'Add to Home Screen' from your browser menu.",
      toastSubscribeFail: "Couldn't create the notification subscription. Please try again in a moment",
      sheetTitle: "🔔 Morning Fortune Alert Settings",
      sheetDesc: "Get your free daily fortune at {time} (KST). Turn the switch off anytime if you don't want it.",
      statusOn: "Alerts are ON",
      statusPending: "Setting saved (waiting for the sending server)",
      statusOff: "Alerts are OFF",
      statusDenied: "Notifications are blocked in your browser",
      statusUnsupported: "This browser doesn't support notifications",
      statusIos: "Add to Home Screen first, then turn alerts on",
      statusTime: "Daily {time} (KST) · Today's fortune, free",
      iosTitle: "How to turn on alerts on iPhone",
      ios1: "Tap the Share button (□↑) at the bottom of Safari",
      ios2: "Choose 'Add to Home Screen'",
      ios3: "Open ByeolByeol Saju from your Home Screen and turn alerts on",
      installTitle: "Install App on Home Screen",
      installSub: "Open in one tap — no app store needed",
      installBtn: "📲 Install App on Home Screen",
      installNote: "Add it to your Home Screen to open in one tap — and get alerts on iPhone too.",
      installSheetTitle: "📲 Install App on Home Screen",
      installSheetDesc: "Open in one tap — no app store needed",
      installNowBtn: "📲 Install now",
      installPreparing: "Getting the install button ready… It turns on in a moment.",
      installReadyNote: "Tap the button below and the install prompt appears right away.",
      installAlreadyNote: "You're already using the app installed on your Home Screen ✨",
      guideIosTitle: "Install on iPhone (Safari)",
      guideIos1: "Tap the Share button at the bottom",
      guideIos2: "Tap Add to Home Screen",
      guideIosNote: "Tap Add at the top right and it appears on your Home Screen.",
      guideIosInApp: "If you're inside KakaoTalk or Instagram, first tap Share → Open in Safari.",
      guideAndroidTitle: "Install on Android",
      guideAndroid1: "Top-right ⋮ or bottom ≡ menu",
      guideAndroid2: "Install and create shortcut, or Add to Home screen",
      guideAndroidNote: "Menu names may vary slightly between browsers.",
      guideDesktopTitle: "Install on your computer",
      guideDesktop1: "Install icon at the right of the address bar, or the ⋮ menu",
      guideDesktop2: "Choose Install app",
      guideDesktopNote: "It opens like an app from your desktop or app list.",
      installInAppTitle: "You can't install from inside this app",
      installInAppDesc: "In-app browsers (KakaoTalk, Instagram, etc.) block adding to the Home Screen. Open in Chrome and you can install in one tap.",
      installOpenChrome: "Open in Chrome →",
      installInAppTip: "If Chrome doesn't open, tap ⋮ at the top right → Open in browser → Chrome.",
      confirmBtn: "OK",
      toastInstalled: "✅ Installed on your Home Screen!",
      deniedTitle: "Turn alerts back on",
      deniedGuide: "Set notifications to 'Allow' in your browser settings, then try again.",
      testTitle: "Your daily fortune has arrived ☀️",
      testBody: "Check today's fortune on ByeolByeol Saju (test notification)",
      closeLabel: "Close",
      acctLabel: "Morning fortune alert",
      timeLabel: "Alert time",
      timeSelectAria: "Choose alert time (KST)",
      timeChangeToast: "⏰ Alert time set to {time}",
      hours: { 7: "7:00 AM", 8: "8:00 AM", 9: "9:00 AM", 10: "10:00 AM", 12: "12:00 PM", 18: "6:00 PM", 20: "8:00 PM", 21: "9:00 PM" }
    },
    ja: {
      brand: "星々四柱",
      cardTitle: "朝の運勢アラート",
      pillOn: "ON",
      pillOff: "OFF",
      subOn: "毎日{time}に届きます · いつでもOFFにできます",
      subOnPending: "毎日{time}に予約済み · 送信サーバー接続後に自動で届きます",
      subOff: "毎日{time} · 今日の運勢を無料でお届けします",
      homeSubDenied: "通知がブロックされています · タップで許可方法",
      switchOnAria: "朝の運勢アラートをオフにする",
      switchOffAria: "朝の運勢アラートをオンにする",
      testBtn: "🔔 テスト通知をプレビュー",
      guideBtn: "📲 ホーム画面・設定ガイド",
      notePending: "通知設定を保存しました。正式な毎日配信サーバーに接続すると、選んだ時間に自動で届きます！今は「テスト通知をプレビュー」で通知の見た目をすぐ確認できます。",
      noteDenied: "ブラウザの設定で通知を「許可」にすると、もう一度オンにできます。",
      noteIos: "iPhoneはSafariの共有ボタン →「ホーム画面に追加」の後、通知をオンにできます。",
      noteUnsupported: "このブラウザは通知に対応していません。",
      toastOnPending: "🔔 朝の運勢アラートをオンにしました！(送信サーバー接続後、毎日届きます)",
      toastOnReady: "🔔 朝の運勢アラートをオンにしました！毎日{time}に届きます",
      toastOff: "朝の運勢アラートをオフにしました",
      toastDenied: "通知がブロックされています。ブラウザの設定で許可にしてください",
      toastPermissionDismissed: "通知をオンにするには、権限の確認で「許可」を押してください",
      toastTestSent: "🔔 テスト通知を送信しました！通知を確認してください",
      toastTestFail: "テスト通知を表示できませんでした。少し後でもう一度お試しください",
      toastIosInstall: "iPhoneはホーム画面に追加してから通知をオンにできます",
      toastUnsupported: "このブラウザは通知に対応していません",
      toastInstallUnavailable: "今はインストールボタンを表示できません。ブラウザのメニューから「ホーム画面に追加」を選んでください。",
      toastSubscribeFail: "通知の購読を作成できませんでした。少し後でもう一度お試しください",
      sheetTitle: "🔔 朝の運勢アラート設定",
      sheetDesc: "毎日{time}(韓国時間)に今日の運勢を無料でお知らせします。不要なときはいつでもスイッチをオフにできます。",
      statusOn: "通知はオンです",
      statusPending: "設定を保存しました(送信サーバー接続待ち)",
      statusOff: "通知はオフです",
      statusDenied: "ブラウザで通知がブロックされています",
      statusUnsupported: "このブラウザは通知に対応していません",
      statusIos: "ホーム画面に追加してから通知をオンにできます",
      statusTime: "毎日{time} (KST) · 今日の運勢を無料で",
      iosTitle: "iPhoneで通知をオンにする方法",
      ios1: "Safari下部の共有ボタン(□↑)をタップします",
      ios2: "「ホーム画面に追加」を選びます",
      ios3: "ホーム画面の星々四柱アイコンから開いて通知をオンにします",
      installTitle: "ホーム画面にアプリを追加",
      installSub: "ストア不要・ワンタップですぐ開けます",
      installBtn: "📲 ホーム画面にアプリを追加",
      installNote: "ホーム画面に追加するとアプリのようにワンタップで開け、iPhoneでも通知を受け取れます。",
      installSheetTitle: "📲 ホーム画面にアプリを追加",
      installSheetDesc: "ストア不要・ワンタップですぐ開けます",
      installNowBtn: "📲 今すぐ追加する",
      installPreparing: "インストールボタンを準備しています… まもなく下のボタンが有効になります。",
      installReadyNote: "下のボタンを押すと、インストール画面がすぐに表示されます。",
      installAlreadyNote: "すでにホーム画面のアプリから開いています ✨",
      guideIosTitle: "iPhone（Safari）で追加する方法",
      guideIos1: "下の「共有」ボタンをタップ",
      guideIos2: "「ホーム画面に追加」をタップ",
      guideIosNote: "右上の「追加」を押すとホーム画面に追加されます。",
      guideIosInApp: "カカオトーク・Instagramなどのアプリ内の場合は、先に共有 →「Safariで開く」を押してください。",
      guideAndroidTitle: "Androidで追加する方法",
      guideAndroid1: "右上の「⋮」または下の「≡」メニュー",
      guideAndroid2: "「インストールとショートカットの作成」または「ホーム画面に追加」",
      guideAndroidNote: "メニュー名はブラウザによって少し異なる場合があります。",
      guideDesktopTitle: "パソコンのブラウザで追加する方法",
      guideDesktop1: "アドレスバー右のインストールアイコン、または「⋮」メニュー",
      guideDesktop2: "「アプリをインストール」を選択",
      guideDesktopNote: "デスクトップからアプリのように開けます。",
      installInAppTitle: "アプリ内からはインストールできません",
      installInAppDesc: "今見ているアプリ（カカオトーク・Instagramなど）ではホーム画面への追加ができません。Chromeで開くとワンタップで追加できます。",
      installOpenChrome: "Chromeで開く →",
      installInAppTip: "ボタンを押してもChromeが開かない場合は、右上の「⋮」→「他のブラウザで開く」→ Chrome を選んでください。",
      confirmBtn: "確認",
      toastInstalled: "✅ ホーム画面に追加しました！",
      deniedTitle: "通知を再びオンにする",
      deniedGuide: "ブラウザの設定で通知を「許可」に変更してから、もう一度お試しください。",
      testTitle: "今日の運勢が届きました ☀️",
      testBody: "星々四柱で今日の運勢をチェックしましょう（テスト通知）",
      closeLabel: "閉じる",
      acctLabel: "朝の運勢アラート",
      timeLabel: "通知時間",
      timeSelectAria: "通知を受け取る時間を選択（韓国時間）",
      timeChangeToast: "⏰ 通知時間を{time}に設定しました",
      hours: { 7: "午前7:00", 8: "午前8:00", 9: "午前9:00", 10: "午前10:00", 12: "昼12:00", 18: "午後6:00", 20: "午後8:00", 21: "午後9:00" }
    },
    zh: {
      brand: "星辰八字",
      cardTitle: "晨間運勢提醒",
      pillOn: "開啟",
      pillOff: "關閉",
      subOn: "每天 {time} 送達 · 隨時可關閉",
      subOnPending: "已預約每天 {time} · 發送伺服器連線後自動送達",
      subOff: "每天 {time} · 免費送上今日運勢",
      homeSubDenied: "通知已被封鎖 · 點此看允許方法",
      switchOnAria: "關閉晨間運勢提醒",
      switchOffAria: "開啟晨間運勢提醒",
      testBtn: "🔔 預覽測試通知",
      guideBtn: "📲 主畫面·設定說明",
      notePending: "已儲存提醒設定。正式每日發送伺服器連線後，會在您選擇的時間自動送達！現在可用「預覽測試通知」立即查看通知樣式。",
      noteDenied: "請在瀏覽器設定中將通知改為「允許」，即可重新開啟。",
      noteIos: "iPhone 請先點 Safari 分享按鈕 →「加入主畫面」，再開啟提醒。",
      noteUnsupported: "此瀏覽器不支援通知。",
      toastOnPending: "🔔 已開啟晨間運勢提醒！（發送伺服器連線後，每天自動送達）",
      toastOnReady: "🔔 已開啟晨間運勢提醒！每天 {time} 送達",
      toastOff: "已關閉晨間運勢提醒",
      toastDenied: "通知已被封鎖。請在瀏覽器設定中改為允許",
      toastPermissionDismissed: "請在權限提示中按「允許」以開啟提醒",
      toastTestSent: "🔔 已送出測試通知！請查看通知欄",
      toastTestFail: "無法顯示測試通知，請稍後再試一次",
      toastIosInstall: "iPhone 需先加入主畫面才能開啟提醒",
      toastUnsupported: "此瀏覽器不支援通知",
      toastInstallUnavailable: "目前無法顯示安裝按鈕，請從瀏覽器選單選擇「加入主畫面」。",
      toastSubscribeFail: "無法建立通知訂閱，請稍後再試一次",
      sheetTitle: "🔔 晨間運勢提醒設定",
      sheetDesc: "每天 {time}（韓國時間）免費通知今日運勢。不想收到時，隨時可關閉開關。",
      statusOn: "提醒已開啟",
      statusPending: "已儲存設定（等待發送伺服器連線）",
      statusOff: "提醒已關閉",
      statusDenied: "瀏覽器已封鎖通知",
      statusUnsupported: "此瀏覽器不支援通知",
      statusIos: "加入主畫面後即可開啟提醒",
      statusTime: "每天 {time} (KST) · 免費今日運勢",
      iosTitle: "iPhone 開啟提醒的方法",
      ios1: "點 Safari 底部的分享按鈕（□↑）",
      ios2: "選擇「加入主畫面」",
      ios3: "從主畫面的星辰八字圖示開啟後開啟提醒",
      installTitle: "安裝到手機主畫面",
      installSub: "免下載商店，一點就能直接打開",
      installBtn: "📲 安裝到手機主畫面",
      installNote: "加入主畫面後，一點就能像 App 一樣開啟，iPhone 也能收到提醒。",
      installSheetTitle: "📲 安裝到手機主畫面",
      installSheetDesc: "免下載商店，一點就能直接打開",
      installNowBtn: "📲 立即安裝",
      installPreparing: "正在準備安裝按鈕… 稍後下方按鈕就會啟用。",
      installReadyNote: "按下下方按鈕，就會立刻跳出安裝視窗。",
      installAlreadyNote: "您已經從主畫面的 App 開啟 ✨",
      guideIosTitle: "在 iPhone（Safari）安裝",
      guideIos1: "點下方「分享」按鈕",
      guideIos2: "點「加入主畫面」",
      guideIosNote: "再按右上角「新增」就會出現在主畫面。",
      guideIosInApp: "若在 KakaoTalk、Instagram 等 App 內，請先點分享 →「在 Safari 中開啟」。",
      guideAndroidTitle: "在 Android 安裝",
      guideAndroid1: "點右上角「⋮」或下方「≡」選單",
      guideAndroid2: "選「安裝並建立捷徑」或「加入主畫面」",
      guideAndroidNote: "選單名稱可能因瀏覽器而略有不同。",
      guideDesktopTitle: "在電腦瀏覽器安裝",
      guideDesktop1: "點網址列右側的安裝圖示或「⋮」選單",
      guideDesktop2: "選擇「安裝應用程式」",
      guideDesktopNote: "之後就能像 App 一樣從桌面開啟。",
      installInAppTitle: "在 App 內無法直接安裝",
      installInAppDesc: "目前所在的 App（KakaoTalk、Instagram 等內建瀏覽器）不允許加入主畫面。用 Chrome 開啟就能一鍵安裝。",
      installOpenChrome: "用 Chrome 開啟 →",
      installInAppTip: "按下按鈕仍沒開啟 Chrome 時，請點右上角「⋮」→「以其他瀏覽器開啟」→ 選擇 Chrome。",
      confirmBtn: "確認",
      toastInstalled: "✅ 已安裝到主畫面！",
      deniedTitle: "重新開啟提醒",
      deniedGuide: "請在瀏覽器設定中將通知改為「允許」後再試一次。",
      testTitle: "今日運勢已送達 ☀️",
      testBody: "到星辰八字查看今日運勢（測試通知）",
      closeLabel: "關閉",
      acctLabel: "晨間運勢提醒",
      timeLabel: "提醒時間",
      timeSelectAria: "選擇提醒接收時間（韓國時間）",
      timeChangeToast: "⏰ 已將提醒時間設為 {time}",
      hours: { 7: "上午 7:00", 8: "上午 8:00", 9: "上午 9:00", 10: "上午 10:00", 12: "中午 12:00", 18: "下午 6:00", 20: "下午 8:00", 21: "下午 9:00" }
    }
  };

  /* ── 3. 상태 ──────────────────────────────────────────────────────────── */
  var installPrompt = null;
  var installSheetMode = "";   // "ios" | "android" | "desktop" | "intent"
  var installEntry = false;     // ?install=1 로 진입했는지 (안내 시트 자동 오픈)
  var installAccepted = false;  // 방금 설치를 수락(accepted · appinstalled) → 버튼 자동 숨김
  var installCloseTimer = 0;
  var swReg = null;
  var swRegistering = null;
  var toastTimer = 0;
  var sheetFocusIos = false;

  // beforeinstallprompt 는 페이지 로드 직후에 올 수 있으므로 스크립트 시작 시 바로 잡는다.
  if (typeof window !== "undefined") {
    window.addEventListener("beforeinstallprompt", function (e) {
      try { e.preventDefault(); } catch (err) {}
      installPrompt = e;
      try { renderPushUI(); } catch (err2) {}
    });
    window.addEventListener("appinstalled", function () {
      installPrompt = null;
      installAccepted = true;
      try { localStorage.setItem(LS_INSTALL_HINT, "installed"); } catch (err) {}
      try { closeInstallSheetNow(); } catch (err3) {}
      try { renderPushUI(); } catch (err2) {}
      try { showToast(tb().toastInstalled); } catch (err4) {}
    });
    // 뒤로가기(popstate)로 설치 안내 시트가 닫히면 내부 상태도 정리한다.
    // (이 리스너는 index.html의 onHistoryPop 보다 나중에 등록되므로, 앱의 closeOpenOverlays()가
    //  먼저 .sheet-backdrop.open 을 닫아 현재 화면·스크롤을 그대로 유지해 준다.)
    window.addEventListener("popstate", function () {
      try {
        if (installCloseTimer) { clearTimeout(installCloseTimer); installCloseTimer = 0; }
        var sh = document.getElementById("bbsInstallSheet");
        if (sh && sh.classList.contains("open")) hideInstallSheet();
        else if (installSheetMode) installSheetMode = "";
      } catch (err) {}
    });
  }

  function curLangCode() {
    var l = "";
    try { l = (document.documentElement.lang || "").toLowerCase(); } catch (e) {}
    if (!l) { try { l = (localStorage.getItem("saju_lang") || "ko").toLowerCase(); } catch (e2) {} }
    if (l.indexOf("zh") === 0) return "zh";
    if (l.indexOf("ja") === 0) return "ja";
    if (l.indexOf("en") === 0) return "en";
    return "ko";
  }
  function tb() { return PUSH_I18N[curLangCode()] || PUSH_I18N.ko; }

  function isValidHour(h) {
    return typeof h === "number" && isFinite(h) && h === Math.floor(h) && CFG.NOTIFY_HOURS.indexOf(h) !== -1;
  }
  function getHour() {
    var h = NaN;
    try { h = parseInt(localStorage.getItem(LS_HOUR) || "", 10); } catch (e) {}
    return isValidHour(h) ? h : CFG.NOTIFY_HOUR;
  }
  function setHour(h) {
    if (!isValidHour(h)) return false;
    try { localStorage.setItem(LS_HOUR, String(h)); } catch (e) {}
    return true;
  }
  function hourLabel(h, lang) {
    var t = PUSH_I18N[lang || curLangCode()] || PUSH_I18N.ko;
    if (t.hours && t.hours[h]) return t.hours[h];
    return (h < 10 ? "0" : "") + h + ":00";
  }
  function fmtTime(str, lang) {
    return String(str || "").replace(/\{time\}/g, hourLabel(getHour(), lang));
  }

  function isIOSDevice() {
    var ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  }
  function isStandaloneMode() {
    try {
      if (window.matchMedia && (window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: fullscreen)").matches)) return true;
    } catch (e) {}
    return navigator.standalone === true;
  }
  function isAndroidDevice() {
    var ua = navigator.userAgent || "";
    return /Android/i.test(ua) && !isIOSDevice();
  }
  function isInAppBrowser() {
    var ua = navigator.userAgent || "";
    return /KAKAOTALK|Instagram|FBAN|FBAV|FB_IAB|NAVER|Line\/|Daum|MicroMessenger|Snapchat|TikTok|musical_ly|; wv\)|WebView|Pinterest|Twitter|GSA\//i.test(ua);
  }
  function isChromeLike() {
    var ua = navigator.userAgent || "";
    return /Chrome\/|CriOS|Edg\/|OPR\//i.test(ua) && !isInAppBrowser() && !isIOSDevice();
  }
  function isInIframe() {
    try { return window.self !== window.top; } catch (e) { return true; }
  }
  function isPushSupported() {
    return typeof window !== "undefined" && typeof window.Notification !== "undefined" && !!window.Notification && ("serviceWorker" in navigator);
  }
  function getPref() {
    try { return localStorage.getItem(LS_PREF) === "on"; } catch (e) { return false; }
  }
  function setPref(on) {
    try { localStorage.setItem(LS_PREF, on ? "on" : "off"); } catch (e) {}
  }
  function getPermission() {
    if (!isPushSupported()) return "unsupported";
    try { return Notification.permission; } catch (e) { return "unsupported"; }
  }
  function hasVapid() {
    return typeof CFG.VAPID_PUBLIC_KEY === "string" && CFG.VAPID_PUBLIC_KEY.length > 20 && !/your|placeholder|xxxx/i.test(CFG.VAPID_PUBLIC_KEY);
  }
  function viewState() {
    var iosNeedsInstall = isIOSDevice() && !isStandaloneMode();
    var pref = getPref();
    if (iosNeedsInstall) return "ios"; // 홈 화면 추가 전에는 알림을 켤 수 없음 → 3단계 안내
    if (!isPushSupported()) return "unsupported";
    var perm = getPermission();
    if (perm === "denied") return "denied"; // 권한 거부 → 브라우저 설정 안내 1줄 표시
    if (pref && perm === "granted") return hasVapid() ? "on" : "pending";
    return "off";
  }
  function isEffectivelyOn() {
    var s = viewState();
    return s === "on" || s === "pending";
  }

  function showToast(msg) {
    var el = document.getElementById("toast");
    if (!el || !msg) return;
    el.textContent = msg;
    el.classList.add("show");
    try { clearTimeout(toastTimer); } catch (e) {}
    toastTimer = setTimeout(function () { try { el.classList.remove("show"); } catch (e) {} }, 2800);
  }

  /* ── 4. 스타일 ────────────────────────────────────────────────────────── */
  function injectStyles() {
    if (document.getElementById("bbsPushStyles")) return;
    var css = [
      ".bbs-push-card{position:relative;margin-top:14px;padding:14px 15px 13px;border-radius:22px;border:1.5px solid rgba(224,150,120,.34);background:linear-gradient(135deg,#FFF8DC 0%,#FFE6F0 54%,#FFF0DC 100%);box-shadow:0 8px 20px rgba(214,140,120,.16);overflow:hidden;text-align:left;font-family:inherit;}",
      ".bbs-push-card::after{content:'☀';position:absolute;right:12px;top:-18px;font-size:66px;color:rgba(255,190,120,.22);pointer-events:none;}",
      ".bbs-push-head{display:flex;align-items:center;gap:11px;position:relative;z-index:1;}",
      ".bbs-push-ico{width:42px;height:42px;flex:0 0 42px;border-radius:14px;background:#FFFFFF;display:inline-flex;align-items:center;justify-content:center;font-size:22px;line-height:1;box-shadow:0 3px 10px rgba(206,120,110,.16);}",
      ".bbs-push-copy{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;}",
      ".bbs-push-title-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}",
      ".bbs-push-title{font-family:Jua,Pretendard,sans-serif;font-size:16.5px;font-weight:700;color:#5E2B3E;line-height:1.2;}",
      ".bbs-push-pill{font-size:10.5px;font-weight:800;padding:2px 8px;border-radius:999px;background:#FFFFFF;color:#9A7B6B;white-space:nowrap;box-shadow:0 2px 6px rgba(190,110,120,.12);}",
      ".bbs-push-pill.on{background:#E7F7EE;color:#1F7A4C;}",
      ".bbs-push-sub{font-size:12px;font-weight:600;color:#7A5248;line-height:1.4;word-break:keep-all;overflow-wrap:anywhere;}",
      ".bbs-push-home-card{margin-top:12px;}",
      ".bbs-push-time-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;padding:7px 9px 7px 11px;border-radius:14px;background:rgba(255,255,255,.78);border:1px solid rgba(224,150,120,.28);position:relative;z-index:1;}",
      ".bbs-push-time-label{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:800;color:#6B3A3F;white-space:nowrap;}",
      ".bbs-push-time-ico{font-size:13px;line-height:1;}",
      ".bbs-push-hour{min-height:36px;max-width:64%;padding:5px 8px;border-radius:999px;border:1.5px solid rgba(224,140,120,.42);background:#FFFDF8;color:#5A2618;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;}",
      ".bbs-push-hour:focus-visible{outline:2.5px solid rgba(224,120,150,.85);outline-offset:2px;}",
      ".bbs-push-hour-sm{min-height:32px;font-size:12px;}",
      ".bbs-push-switch{position:relative;flex:0 0 auto;width:52px;height:30px;min-height:30px;border-radius:999px;border:1.5px solid rgba(200,120,120,.28);background:#EFE1DA;cursor:pointer;padding:0;transition:background .18s ease,border-color .18s ease;-webkit-appearance:none;appearance:none;}",
      ".bbs-push-switch .bbs-push-knob{position:absolute;top:2px;left:2px;width:23px;height:23px;border-radius:50%;background:#FFFFFF;box-shadow:0 2px 6px rgba(140,70,60,.25);transition:transform .18s ease;pointer-events:none;}",
      ".bbs-push-switch[aria-checked='true']{background:linear-gradient(135deg,#FFC45B,#FF9BC0);border-color:rgba(230,130,110,.45);}",
      ".bbs-push-switch[aria-checked='true'] .bbs-push-knob{transform:translateX(22px);}",
      ".bbs-push-switch:focus-visible{outline:2.5px solid rgba(224,120,150,.85);outline-offset:2px;}",
      ".bbs-push-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:11px;position:relative;z-index:1;}",
      ".bbs-push-install-row{margin-top:12px;display:flex;}",
      ".bbs-push-install-row[hidden]{display:none;}",
      ".bbs-install-pill{flex:1 1 auto;display:flex;align-items:center;gap:11px;width:100%;min-height:58px;padding:9px 12px 9px 11px;border-radius:20px;border:1.5px solid rgba(224,150,120,.34);background:linear-gradient(135deg,rgba(255,251,241,.97) 0%,rgba(255,239,245,.97) 100%);color:#5A2618;font-family:inherit;text-align:left;cursor:pointer;box-shadow:0 6px 16px rgba(214,140,120,.12);transition:transform .12s ease;}",
      ".bbs-install-pill:active{transform:scale(.985);}",
      ".bbs-install-pill:focus-visible{outline:2.5px solid rgba(224,120,150,.85);outline-offset:2px;}",
      ".bbs-install-pill-ico{flex:0 0 40px;width:40px;height:40px;border-radius:14px;background:#FFFFFF;display:inline-flex;align-items:center;justify-content:center;font-size:20px;line-height:1;box-shadow:0 3px 9px rgba(206,120,110,.16);}",
      ".bbs-install-pill-copy{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;}",
      ".bbs-install-pill-title{font-family:Jua,Pretendard,sans-serif;font-size:14.5px;font-weight:700;color:#5E2B3E;line-height:1.25;word-break:keep-all;overflow-wrap:anywhere;}",
      ".bbs-install-pill-sub{font-size:11.5px;font-weight:600;color:#8A5E4E;line-height:1.35;word-break:keep-all;overflow-wrap:anywhere;}",
      ".bbs-install-pill-go{flex:0 0 auto;font-size:22px;line-height:1;color:#C58B7A;padding-right:2px;}",
      "html.large-text .bbs-install-pill{min-height:66px;padding:10px 13px 10px 12px;gap:12px;}",
      "html.large-text .bbs-install-pill-ico{flex-basis:46px;width:46px;height:46px;font-size:23px;}",
      "html.large-text .bbs-install-pill-title{font-size:17px;}",
      "html.large-text .bbs-install-pill-sub{font-size:13.5px;line-height:1.4;}",
      ".bbs-install-guide{margin:0 0 4px;}",
      ".bbs-install-guide[hidden]{display:none;}",
      ".bbs-install-guide-head{display:flex;align-items:center;gap:8px;margin:0 0 9px;}",
      ".bbs-install-guide-ico{flex:0 0 30px;width:30px;height:30px;border-radius:10px;background:linear-gradient(135deg,#FFF1C9,#FFDCE8);display:inline-flex;align-items:center;justify-content:center;font-size:16px;line-height:1;}",
      ".bbs-install-guide-label{margin:0;font-family:Jua,Pretendard,sans-serif;font-size:15px;color:#5E2B3E;line-height:1.3;word-break:keep-all;}",
      ".bbs-install-actions{margin-top:14px;}",
      ".bbs-install-confirm-btn{display:block;width:100%;min-height:48px;padding:10px 14px;border-radius:16px;border:none;background:linear-gradient(135deg,#FFD36E,#FFB0CC);color:#5A2618;font-family:Jua,Pretendard,sans-serif;font-size:16px;font-weight:800;cursor:pointer;box-shadow:0 6px 16px rgba(214,140,120,.22);word-break:keep-all;}",
      ".bbs-install-confirm-btn:active{transform:scale(.985);}",
      ".bbs-install-confirm-btn:focus-visible{outline:2.5px solid rgba(224,120,150,.85);outline-offset:2px;}",
      "html.large-text .bbs-install-guide-label{font-size:18px;}",
      "html.large-text .bbs-install-confirm-btn{font-size:19px;min-height:54px;}",
      ".bbs-push-mini-btn{min-height:38px;padding:6px 12px;border-radius:999px;border:1.5px solid rgba(200,140,110,.28);background:rgba(255,255,255,.92);color:#5E3A34;font-family:inherit;font-size:12px;font-weight:800;line-height:1.25;cursor:pointer;white-space:normal;word-break:keep-all;}",
      ".bbs-push-mini-btn:active{transform:scale(.97);}",
      ".bbs-push-mini-btn.primary{background:linear-gradient(135deg,#FFD36E,#FFB0CC);border-color:transparent;color:#5A2618;}",
      ".bbs-push-mini-btn[hidden]{display:none;}",
      ".bbs-push-note{margin-top:10px;padding:9px 11px;border-radius:13px;background:rgba(255,255,255,.8);border:1px dashed rgba(200,130,110,.36);font-size:11.5px;font-weight:600;color:#7A4438;line-height:1.45;position:relative;z-index:1;word-break:keep-all;overflow-wrap:anywhere;}",
      ".bbs-push-note[hidden]{display:none;}",

      /* 시트 */
      "#dailyPushSheet .sheet,#bbsInstallSheet .sheet{background:#FFFCF7 !important;border:1px solid rgba(145,110,82,.16) !important;border-radius:22px;padding:18px 16px calc(20px + env(safe-area-inset-bottom));}",
      "#dailyPushSheet .bbs-push-sheet-head,#bbsInstallSheet .bbs-push-sheet-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;}",
      "#dailyPushSheet .bbs-push-sheet-head h2,#bbsInstallSheet .bbs-push-sheet-head h2{margin:0;font-family:Jua,Pretendard,sans-serif;font-size:19px;color:#3E261C;line-height:1.25;}",
      "#dailyPushSheet .bbs-push-close,#bbsInstallSheet .bbs-push-close{width:40px;height:40px;min-height:40px;border-radius:12px;border:1.5px solid rgba(145,110,82,.18);background:#FFF6EB;color:#5E3A34;font-size:19px;line-height:1;cursor:pointer;flex:0 0 auto;}",
      "#dailyPushSheet .bbs-push-sheet-desc,#bbsInstallSheet .bbs-push-sheet-desc{margin:0 0 12px;font-size:13px;font-weight:600;color:#6B5148;line-height:1.5;word-break:keep-all;}",
      ".bbs-install-prompt{margin:0 0 12px;}",
      ".bbs-install-prompt[hidden]{display:none;}",
      ".bbs-install-now-btn{display:block;width:100%;min-height:50px;padding:10px 14px;border-radius:16px;border:none;background:linear-gradient(135deg,#FFD36E,#FFB0CC);color:#5A2618;font-family:Jua,Pretendard,sans-serif;font-size:16.5px;font-weight:800;cursor:pointer;box-shadow:0 6px 16px rgba(214,140,120,.24);word-break:keep-all;}",
      ".bbs-install-now-btn:active{transform:scale(.985);}",
      ".bbs-install-now-btn:disabled{opacity:.5;cursor:default;box-shadow:none;}",
      ".bbs-install-now-btn:focus-visible{outline:2.5px solid rgba(224,120,150,.85);outline-offset:2px;}",
      ".bbs-install-desc{margin:0 0 4px;font-size:13px;font-weight:600;color:#5A3A34;line-height:1.5;word-break:keep-all;overflow-wrap:anywhere;}",
      ".bbs-install-chrome-btn{display:flex;align-items:center;justify-content:center;min-height:50px;margin-top:11px;padding:10px 14px;border-radius:16px;background:linear-gradient(135deg,#FFD36E,#FFB0CC);color:#5A2618;font-family:Jua,Pretendard,sans-serif;font-size:16px;font-weight:800;text-decoration:none;box-shadow:0 6px 16px rgba(214,140,120,.22);word-break:keep-all;}",
      ".bbs-install-chrome-btn:active{transform:scale(.985);}",
      ".bbs-install-chrome-btn:focus-visible{outline:2.5px solid rgba(224,120,150,.85);outline-offset:2px;}",
      ".bbs-install-hint{display:flex;align-items:center;justify-content:center;gap:8px;margin:0 0 10px;padding:10px 12px;border-radius:14px;background:linear-gradient(135deg,#FFF8E0,#FFE9F2);border:1px solid rgba(224,150,120,.3);font-size:13px;font-weight:800;color:#5E3A34;word-break:keep-all;}",
      ".bbs-install-hint-menu{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:#FFFFFF;font-size:17px;line-height:1;box-shadow:0 2px 6px rgba(190,110,120,.16);flex:0 0 auto;}",
      ".bbs-install-hint-arrow{color:#B07A6A;flex:0 0 auto;}",
      ".bbs-install-hint-pill{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;background:#FFFFFF;border:1.5px solid rgba(224,140,120,.42);box-shadow:0 2px 6px rgba(190,110,120,.12);}",
      ".bbs-push-state{display:flex;align-items:center;gap:11px;padding:12px 13px;border-radius:16px;border:1px solid rgba(224,150,120,.3);background:linear-gradient(135deg,#FFF8E0,#FFE9F2);margin-bottom:12px;}",
      ".bbs-push-state-ico{width:38px;height:38px;flex:0 0 38px;border-radius:50%;background:#FFFFFF;display:inline-flex;align-items:center;justify-content:center;font-size:19px;box-shadow:0 3px 9px rgba(200,120,110,.15);}",
      ".bbs-push-state-copy{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;}",
      ".bbs-push-state-title{font-size:13.5px;font-weight:800;color:#4A2B2A;line-height:1.3;word-break:keep-all;}",
      ".bbs-push-state-time{font-size:11.5px;font-weight:700;color:#8A5E4E;line-height:1.35;word-break:keep-all;}",
      ".bbs-push-section{margin-top:12px;}",
      ".bbs-push-section[hidden]{display:none;}",
      ".bbs-push-section-title{margin:0 0 7px;font-family:Jua,Pretendard,sans-serif;font-size:14.5px;color:#5E2B3E;}",
      ".bbs-push-steps{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:7px;}",
      ".bbs-push-steps li{display:flex;gap:9px;align-items:flex-start;padding:10px 12px;border-radius:14px;background:#FFF7F1;border:1px solid rgba(224,150,120,.24);font-size:13px;font-weight:700;color:#4A2E2A;line-height:1.4;word-break:keep-all;overflow-wrap:anywhere;}",
      ".bbs-push-step-num{flex:0 0 22px;width:22px;height:22px;border-radius:50%;background:#FFD36E;color:#5A2618;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;line-height:1;}",
      ".bbs-push-denied-box{padding:11px 12px;border-radius:14px;background:#FFF3F1;border:1px solid rgba(220,120,110,.3);font-size:12.5px;font-weight:700;color:#7A3A34;line-height:1.45;word-break:keep-all;}",
      ".bbs-push-install-note{margin:6px 0 0;font-size:11.5px;font-weight:600;color:#8A6A5C;line-height:1.4;word-break:keep-all;}",
      ".bbs-push-sheet-actions{display:flex;flex-direction:column;gap:8px;margin-top:14px;}",
      ".bbs-push-sheet-actions .bbs-push-mini-btn{min-height:44px;font-size:13.5px;padding:8px 14px;}",
      ".bbs-push-foot{margin:12px 0 0;font-size:11.5px;font-weight:600;color:#8A6A5C;line-height:1.45;word-break:keep-all;}",

      /* 계정 메뉴 안 */
      ".bbs-push-acct{display:flex;flex-direction:column;align-items:stretch;gap:7px;margin-top:10px;padding:9px 10px;border-radius:12px;background:#FFF7F1;border:1px solid rgba(224,150,120,.26);}",
      ".bbs-push-acct-top{display:flex;align-items:center;gap:8px;}",
      ".bbs-push-acct .bbs-push-time-row{margin-top:0;padding:5px 6px 5px 9px;border-radius:10px;background:rgba(255,255,255,.88);}",
      ".bbs-push-acct-ico{font-size:15px;line-height:1;flex:0 0 auto;}",
      ".bbs-push-acct-label{flex:1 1 auto;min-width:0;font-size:12.5px;font-weight:800;color:#5E3A34;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".bbs-push-switch.bbs-push-switch-sm{width:44px;height:26px;min-height:26px;}",
      ".bbs-push-switch.bbs-push-switch-sm .bbs-push-knob{width:19px;height:19px;top:2px;left:2px;}",
      ".bbs-push-switch.bbs-push-switch-sm[aria-checked='true'] .bbs-push-knob{transform:translateX(18px);}",
      ".bbs-push-acct-install{display:block;width:100%;margin-top:8px;min-height:38px;border-radius:12px;border:1.5px solid rgba(200,140,110,.3);background:linear-gradient(135deg,#FFE59A,#FFC7DA);color:#5A2618;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;}",
      ".bbs-push-acct-install[hidden]{display:none;}"
    ].join("");
    var style = document.createElement("style");
    style.id = "bbsPushStyles";
    style.textContent = css;
    document.head.appendChild(style);
  }

  /* ── 5. DOM 만들기 ────────────────────────────────────────────────────── */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function buildCard() {
    if (document.getElementById("bbsPushCard")) return;
    var panel = document.getElementById("panel-today");
    if (!panel) return;
    var card = el("div", "bbs-push-card");
    card.id = "bbsPushCard";
    card.setAttribute("role", "region");
    card.setAttribute("data-push-card", "1");

    var head = el("div", "bbs-push-head");
    head.appendChild(el("span", "bbs-push-ico", "🔔"));
    var copy = el("div", "bbs-push-copy");
    var titleRow = el("div", "bbs-push-title-row");
    var title = el("span", "bbs-push-title");
    title.id = "bbsPushTitle";
    var pill = el("span", "bbs-push-pill");
    pill.id = "bbsPushPill";
    titleRow.appendChild(title);
    titleRow.appendChild(pill);
    var sub = el("span", "bbs-push-sub");
    sub.id = "bbsPushSub";
    sub.addEventListener("click", function (e) {
      if (getPermission() !== "denied") return;
      e.preventDefault();
      e.stopPropagation();
      openSheet(false);
    });
    copy.appendChild(titleRow);
    copy.appendChild(sub);

    var sw = el("button", "bbs-push-switch");
    sw.id = "bbsPushSwitch";
    sw.type = "button";
    sw.setAttribute("role", "switch");
    sw.appendChild(el("span", "bbs-push-knob"));
    sw.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      onSwitchClick();
    });

    head.appendChild(copy);
    head.appendChild(sw);

    var actions = el("div", "bbs-push-actions");
    var testBtn = el("button", "bbs-push-mini-btn primary");
    testBtn.id = "bbsPushTestBtn";
    testBtn.type = "button";
    testBtn.addEventListener("click", function (e) { e.preventDefault(); previewPush(); });
    var guideBtn = el("button", "bbs-push-mini-btn");
    guideBtn.id = "bbsPushGuideBtn";
    guideBtn.type = "button";
    guideBtn.addEventListener("click", function (e) { e.preventDefault(); openSheet(false); });
    actions.appendChild(testBtn);
    actions.appendChild(guideBtn);

    var note = el("div", "bbs-push-note");
    note.id = "bbsPushNote";
    note.hidden = true;

    card.appendChild(head);
    card.appendChild(buildTimeRow("bbsPushTimeLabel", "bbsPushHour", ""));
    card.appendChild(actions);
    card.appendChild(note);

    // '오늘의 운세' 화면 하단: 공유 버튼 줄 바로 아래
    var shareRow = panel.querySelector(".share-row");
    if (shareRow && shareRow.parentNode === panel) {
      panel.insertBefore(card, shareRow.nextSibling);
    } else {
      panel.appendChild(card);
    }
  }

  function buildTimeRow(labelSpanId, selectId, extraClass) {
    var row = el("div", "bbs-push-time-row");
    var lab = el("label", "bbs-push-time-label");
    lab.setAttribute("for", selectId);
    lab.appendChild(el("span", "bbs-push-time-ico", "⏰"));
    var labText = el("span");
    labText.id = labelSpanId;
    lab.appendChild(labText);
    var sel = el("select", "bbs-push-hour" + (extraClass ? " " + extraClass : ""));
    sel.id = selectId;
    sel.setAttribute("data-push-hour", "1");
    sel.addEventListener("change", function () { onHourSelectChange(sel); });
    row.appendChild(lab);
    row.appendChild(sel);
    return row;
  }

  function onHourSelectChange(sel) {
    var h = parseInt(sel && sel.value, 10);
    if (!setHour(h)) { renderPushUI(); return; }
    renderPushUI();
    resyncCurrentSubscription();
    showToast(fmtTime(tb().timeChangeToast));
  }

  function buildHomeCard() {
    if (document.getElementById("bbsPushHomeCard")) return;
    var vaultBtn = document.getElementById("openVaultBtn");
    if (!vaultBtn || !vaultBtn.parentNode) return;
    var card = el("div", "bbs-push-card bbs-push-home-card");
    card.id = "bbsPushHomeCard";
    card.setAttribute("role", "region");
    card.setAttribute("data-push-card", "home");

    var head = el("div", "bbs-push-head");
    head.appendChild(el("span", "bbs-push-ico", "🔔"));
    var copy = el("div", "bbs-push-copy");
    var titleRow = el("div", "bbs-push-title-row");
    var title = el("span", "bbs-push-title");
    title.id = "bbsPushHomeTitle";
    var pill = el("span", "bbs-push-pill");
    pill.id = "bbsPushHomePill";
    titleRow.appendChild(title);
    titleRow.appendChild(pill);
    var sub = el("span", "bbs-push-sub");
    sub.id = "bbsPushHomeSub";
    sub.addEventListener("click", function (e) {
      if (getPermission() !== "denied") return;
      e.preventDefault();
      e.stopPropagation();
      openSheet(false);
    });
    copy.appendChild(titleRow);
    copy.appendChild(sub);

    var sw = el("button", "bbs-push-switch");
    sw.id = "bbsPushHomeSwitch";
    sw.type = "button";
    sw.setAttribute("role", "switch");
    sw.appendChild(el("span", "bbs-push-knob"));
    sw.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      onSwitchClick();
    });

    head.appendChild(copy);
    head.appendChild(sw);

    card.appendChild(head);
    card.appendChild(buildTimeRow("bbsPushHomeTimeLabel", "bbsPushHomeHour", ""));

    // 홈 하단 유틸리티 영역의 '📲 홈 화면에 앱으로 설치' 필 카드 — 알림 카드 바로 아래
    // (이미 앱으로 설치한 standalone 모드·방금 설치를 수락한 경우 자동 숨김: renderPushUI 참고)
    var installRow = el("div", "bbs-push-install-row");
    installRow.id = "bbsPushHomeInstallRow";
    var installBtn = el("button", "bbs-install-pill");
    installBtn.id = "bbsPushHomeInstallBtn";
    installBtn.type = "button";
    installBtn.appendChild(el("span", "bbs-install-pill-ico", "📲")).setAttribute("aria-hidden", "true");
    var installCopy = el("span", "bbs-install-pill-copy");
    var installTitle = el("span", "bbs-install-pill-title");
    installTitle.id = "bbsPushHomeInstallTitle";
    var installSub = el("span", "bbs-install-pill-sub");
    installSub.id = "bbsPushHomeInstallSub";
    installCopy.appendChild(installTitle);
    installCopy.appendChild(installSub);
    installBtn.appendChild(installCopy);
    installBtn.appendChild(el("span", "bbs-install-pill-go", "›")).setAttribute("aria-hidden", "true");
    installBtn.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); onInstallClick(); });
    installRow.appendChild(installBtn);

    // 홈 하단 카드 순서 통일(3개 앱 · 2026-12-27): 📚 내 보관함 → 🎁 별 나눠주기 → 🔔 아침 운세 알림 → 📲 홈 화면에 추가 (그리고 내 사주팔자 / 오늘의 띠별 운세)
    var refBtn = document.getElementById("openShareTicketBtn");
    var anchor = (refBtn && refBtn.parentNode) ? refBtn : vaultBtn;
    anchor.parentNode.insertBefore(card, anchor.nextSibling);
    anchor.parentNode.insertBefore(installRow, card.nextSibling);
  }

  function buildInstallSheet() {
    if (document.getElementById("bbsInstallSheet")) return;
    var back = el("div", "sheet-backdrop");
    back.id = "bbsInstallSheet";
    back.setAttribute("role", "dialog");
    back.setAttribute("aria-modal", "true");
    back.setAttribute("aria-labelledby", "bbsInstallSheetTitle");
    back.addEventListener("click", function (e) { if (e.target === back) closeInstallSheet(); });

    var sheet = el("div", "sheet bbs-install-sheet");
    var head = el("div", "bbs-push-sheet-head");
    var h2 = el("h2");
    h2.id = "bbsInstallSheetTitle";
    var closeBtn = el("button", "bbs-push-close", "×");
    closeBtn.type = "button";
    closeBtn.id = "bbsInstallCloseBtn";
    closeBtn.addEventListener("click", closeInstallSheet);
    head.appendChild(h2);
    head.appendChild(closeBtn);
    sheet.appendChild(head);

    var desc = el("p", "bbs-push-sheet-desc");
    desc.id = "bbsInstallSheetDesc";
    sheet.appendChild(desc);

    // beforeinstallprompt 준비됨(?install=1 진입 등) → '📲 지금 바로 설치하기'
    var promptSec = el("div", "bbs-install-prompt");
    promptSec.id = "bbsInstallPromptSec";
    promptSec.hidden = true;
    var nowBtn = el("button", "bbs-install-now-btn");
    nowBtn.id = "bbsInstallNowBtn";
    nowBtn.type = "button";
    nowBtn.addEventListener("click", function (e) { e.preventDefault(); if (installPrompt) doInstall(); });
    var promptNote = el("p", "bbs-push-install-note");
    promptNote.id = "bbsInstallPromptNote";
    promptSec.appendChild(nowBtn);
    promptSec.appendChild(promptNote);
    sheet.appendChild(promptSec);

    // 플랫폼별 2단계 설치 안내 (iOS Safari / Android Chrome·Samsung Internet / PC)
    var guideSec = el("div", "bbs-install-guide");
    guideSec.id = "bbsInstallGuideSec";
    var guideHead = el("div", "bbs-install-guide-head");
    var guideIco = el("span", "bbs-install-guide-ico", "📲");
    guideIco.setAttribute("aria-hidden", "true");
    var guideLabel = el("p", "bbs-install-guide-label");
    guideLabel.id = "bbsInstallGuideLabel";
    guideHead.appendChild(guideIco);
    guideHead.appendChild(guideLabel);
    guideSec.appendChild(guideHead);
    var steps = el("ol", "bbs-push-steps");
    for (var si = 1; si <= 2; si++) {
      var li = el("li");
      li.appendChild(el("span", "bbs-push-step-num", String(si)));
      var span = el("span");
      span.id = "bbsInstallGuideStep" + si;
      li.appendChild(span);
      steps.appendChild(li);
    }
    guideSec.appendChild(steps);
    var guideNote = el("p", "bbs-push-install-note");
    guideNote.id = "bbsInstallGuideNote";
    guideSec.appendChild(guideNote);
    sheet.appendChild(guideSec);

    // Android 인앱 브라우저(카카오톡·인스타·네이버·Facebook 등) → 크롬으로 바로 열기
    var intentSec = el("div", "bbs-push-section");
    intentSec.id = "bbsInstallIntentSec";
    intentSec.hidden = true;
    var inAppTitle = el("p", "bbs-push-section-title");
    inAppTitle.id = "bbsInstallInAppTitle";
    var inAppDesc = el("p", "bbs-install-desc");
    inAppDesc.id = "bbsInstallInAppDesc";
    var chromeLink = el("a", "bbs-install-chrome-btn");
    chromeLink.id = "bbsInstallIntentLink";
    chromeLink.setAttribute("href", CFG.INTENT_URL);
    chromeLink.setAttribute("rel", "noopener");
    var inAppTip = el("p", "bbs-push-install-note");
    inAppTip.id = "bbsInstallInAppTip";
    intentSec.appendChild(inAppTitle);
    intentSec.appendChild(inAppDesc);
    intentSec.appendChild(chromeLink);
    intentSec.appendChild(inAppTip);
    sheet.appendChild(intentSec);

    var actions = el("div", "bbs-install-actions");
    var confirmBtn = el("button", "bbs-install-confirm-btn");
    confirmBtn.id = "bbsInstallConfirmBtn";
    confirmBtn.type = "button";
    confirmBtn.addEventListener("click", closeInstallSheet);
    actions.appendChild(confirmBtn);
    sheet.appendChild(actions);

    back.appendChild(sheet);
    document.body.appendChild(back);
  }

  function buildSheet() {
    if (document.getElementById("dailyPushSheet")) return;
    var back = el("div", "sheet-backdrop");
    back.id = "dailyPushSheet";
    back.setAttribute("role", "dialog");
    back.setAttribute("aria-modal", "true");
    back.setAttribute("aria-labelledby", "bbsPushSheetTitle");
    back.addEventListener("click", function (e) { if (e.target === back) closeSheet(); });

    var sheet = el("div", "sheet");
    var head = el("div", "bbs-push-sheet-head");
    var h2 = el("h2");
    h2.id = "bbsPushSheetTitle";
    var closeBtn = el("button", "bbs-push-close", "×");
    closeBtn.type = "button";
    closeBtn.id = "bbsPushCloseBtn";
    closeBtn.addEventListener("click", closeSheet);
    head.appendChild(h2);
    head.appendChild(closeBtn);
    sheet.appendChild(head);

    var desc = el("p", "bbs-push-sheet-desc");
    desc.id = "bbsPushSheetDesc";
    sheet.appendChild(desc);

    var state = el("div", "bbs-push-state");
    var stateIco = el("span", "bbs-push-state-ico", "🔔");
    var stateCopy = el("div", "bbs-push-state-copy");
    var stateTitle = el("span", "bbs-push-state-title");
    stateTitle.id = "bbsPushStateTitle";
    var stateTime = el("span", "bbs-push-state-time");
    stateTime.id = "bbsPushStateTime";
    stateCopy.appendChild(stateTitle);
    stateCopy.appendChild(stateTime);
    var sheetSw = el("button", "bbs-push-switch");
    sheetSw.id = "bbsPushSheetSwitch";
    sheetSw.type = "button";
    sheetSw.setAttribute("role", "switch");
    sheetSw.appendChild(el("span", "bbs-push-knob"));
    sheetSw.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); onSwitchClick(); });
    state.appendChild(stateIco);
    state.appendChild(stateCopy);
    state.appendChild(sheetSw);
    sheet.appendChild(state);
    sheet.appendChild(buildTimeRow("bbsPushSheetTimeLabel", "bbsPushSheetHour", ""));

    // iOS 3단계 안내
    var iosSec = el("div", "bbs-push-section");
    iosSec.id = "bbsPushIosSection";
    var iosTitle = el("p", "bbs-push-section-title");
    iosTitle.id = "bbsPushIosTitle";
    var steps = el("ol", "bbs-push-steps");
    for (var i = 1; i <= 3; i++) {
      var li = el("li");
      li.appendChild(el("span", "bbs-push-step-num", String(i)));
      var span = el("span");
      span.id = "bbsPushIosStep" + i;
      li.appendChild(span);
      steps.appendChild(li);
    }
    iosSec.appendChild(iosTitle);
    iosSec.appendChild(steps);
    sheet.appendChild(iosSec);

    // 권한 거부 안내
    var deniedSec = el("div", "bbs-push-section");
    deniedSec.id = "bbsPushDeniedSection";
    var deniedTitle = el("p", "bbs-push-section-title");
    deniedTitle.id = "bbsPushDeniedTitle";
    var deniedBox = el("div", "bbs-push-denied-box");
    deniedBox.id = "bbsPushDeniedGuide";
    deniedSec.appendChild(deniedTitle);
    deniedSec.appendChild(deniedBox);
    sheet.appendChild(deniedSec);

    // 홈 화면에 추가 (선택형 — beforeinstallprompt 잡혔을 때만 표시)
    var installSec = el("div", "bbs-push-section");
    installSec.id = "bbsPushInstallSection";
    var installBtn = el("button", "bbs-push-mini-btn primary");
    installBtn.id = "bbsPushInstallBtn";
    installBtn.type = "button";
    installBtn.addEventListener("click", function (e) { e.preventDefault(); onInstallClick(); });
    var installNote = el("p", "bbs-push-install-note");
    installNote.id = "bbsPushInstallNote";
    installSec.appendChild(installBtn);
    installSec.appendChild(installNote);
    sheet.appendChild(installSec);

    var actions = el("div", "bbs-push-sheet-actions");
    var testBtn = el("button", "bbs-push-mini-btn primary");
    testBtn.id = "bbsPushSheetTestBtn";
    testBtn.type = "button";
    testBtn.addEventListener("click", function (e) { e.preventDefault(); previewPush(); });
    actions.appendChild(testBtn);
    sheet.appendChild(actions);

    back.appendChild(sheet);
    document.body.appendChild(back);
  }

  function buildAccountRow() {
    var menu = document.getElementById("bbsAccountMenu");
    if (!menu || document.getElementById("bbsPushAcct")) return;
    if (!menu.querySelector("#bbsSignOutBtn")) return; // 계정 메뉴가 완성되기 전이면 다음 기회에

    var row = el("div", "bbs-push-acct");
    row.id = "bbsPushAcct";
    var rowTop = el("div", "bbs-push-acct-top");
    rowTop.appendChild(el("span", "bbs-push-acct-ico", "🔔"));
    var label = el("span", "bbs-push-acct-label");
    label.id = "bbsPushAcctLabel";
    rowTop.appendChild(label);
    var sw = el("button", "bbs-push-switch bbs-push-switch-sm");
    sw.id = "bbsPushAcctSwitch";
    sw.type = "button";
    sw.setAttribute("role", "switch");
    sw.appendChild(el("span", "bbs-push-knob"));
    rowTop.appendChild(sw);
    row.appendChild(rowTop);
    row.appendChild(buildTimeRow("bbsPushAcctTimeLabel", "bbsPushAcctHour", "bbs-push-hour-sm"));

    var installBtn = el("button", "bbs-push-acct-install");
    installBtn.id = "bbsPushAcctInstall";
    installBtn.type = "button";

    var signOutBtn = document.getElementById("bbsSignOutBtn");
    menu.insertBefore(row, signOutBtn || null);
    menu.insertBefore(installBtn, signOutBtn || null);
    renderPushUI();
  }

  function watchAccountMenu() {
    buildAccountRow();
    try {
      var topUtil = document.querySelector(".top-util");
      if (topUtil && typeof MutationObserver === "function") {
        var mo = new MutationObserver(function () { buildAccountRow(); });
        mo.observe(topUtil, { childList: true, subtree: false });
      }
      if (typeof MutationObserver === "function") {
        var menu = document.getElementById("bbsAccountMenu");
        if (menu) new MutationObserver(function () { buildAccountRow(); }).observe(menu, { childList: true });
      }
    } catch (e) {}
  }

  /* ── 6. 렌더 ──────────────────────────────────────────────────────────── */
  function setText(id, text) {
    var n = document.getElementById(id);
    if (n) n.textContent = text;
  }

  function populateHourSelect(sel, curHour) {
    var sig = curLangCode() + "|" + CFG.NOTIFY_HOURS.join(",");
    if (sel.getAttribute("data-hour-sig") !== sig) {
      while (sel.firstChild) sel.removeChild(sel.firstChild);
      for (var i = 0; i < CFG.NOTIFY_HOURS.length; i++) {
        var h = CFG.NOTIFY_HOURS[i];
        var o = document.createElement("option");
        o.value = String(h);
        o.textContent = hourLabel(h);
        sel.appendChild(o);
      }
      sel.setAttribute("data-hour-sig", sig);
    }
    sel.value = String(curHour);
  }

  function renderPushUI() {
    var t = tb();
    var st = viewState();
    var on = isEffectivelyOn();
    var perm = getPermission();

    // 오늘의 운세 카드
    setText("bbsPushTitle", t.cardTitle);
    var pill = document.getElementById("bbsPushPill");
    if (pill) {
      pill.textContent = on ? t.pillOn : t.pillOff;
      pill.classList.toggle("on", on);
    }
    var sub = document.getElementById("bbsPushSub");
    if (sub) {
      if (perm === "denied") sub.textContent = t.homeSubDenied;
      else if (st === "on") sub.textContent = fmtTime(t.subOn);
      else if (st === "pending") sub.textContent = fmtTime(t.subOnPending);
      else sub.textContent = fmtTime(t.subOff);
      sub.style.cursor = perm === "denied" ? "pointer" : "";
    }
    // 홈 카드 (내 보관함 바로 아래)
    setText("bbsPushHomeTitle", t.cardTitle);
    var homePill = document.getElementById("bbsPushHomePill");
    if (homePill) {
      homePill.textContent = on ? t.pillOn : t.pillOff;
      homePill.classList.toggle("on", on);
    }
    var homeSub = document.getElementById("bbsPushHomeSub");
    if (homeSub) {
      if (perm === "denied") homeSub.textContent = t.homeSubDenied;
      else if (st === "on") homeSub.textContent = fmtTime(t.subOn);
      else if (st === "pending") homeSub.textContent = fmtTime(t.subOnPending);
      else homeSub.textContent = fmtTime(t.subOff);
      homeSub.style.cursor = perm === "denied" ? "pointer" : "";
    }
    var homeSw = document.getElementById("bbsPushHomeSwitch");
    if (homeSw) {
      homeSw.setAttribute("aria-checked", on ? "true" : "false");
      homeSw.setAttribute("aria-label", on ? t.switchOnAria : t.switchOffAria);
      homeSw.setAttribute("title", on ? t.switchOnAria : t.switchOffAria);
      homeSw.disabled = (st === "unsupported");
    }
    // 알림 시간 선택 (홈 카드 · 오늘의 운세 카드 · 시트 · 계정 메뉴)
    var hourSelIds = ["bbsPushHomeHour", "bbsPushHour", "bbsPushSheetHour", "bbsPushAcctHour"];
    var curHour = getHour();
    for (var hi = 0; hi < hourSelIds.length; hi++) {
      var sel = document.getElementById(hourSelIds[hi]);
      if (!sel) continue;
      populateHourSelect(sel, curHour);
      sel.setAttribute("aria-label", t.timeSelectAria);
    }
    setText("bbsPushTimeLabel", t.timeLabel);
    setText("bbsPushHomeTimeLabel", t.timeLabel);
    setText("bbsPushSheetTimeLabel", t.timeLabel);
    setText("bbsPushAcctTimeLabel", t.timeLabel);
    var sw = document.getElementById("bbsPushSwitch");
    if (sw) {
      sw.setAttribute("aria-checked", on ? "true" : "false");
      sw.setAttribute("aria-label", on ? t.switchOnAria : t.switchOffAria);
      sw.setAttribute("title", on ? t.switchOnAria : t.switchOffAria);
    }
    setText("bbsPushTestBtn", t.testBtn);
    setText("bbsPushGuideBtn", t.guideBtn);

    var note = document.getElementById("bbsPushNote");
    if (note) {
      var noteText = "";
      if (st === "pending") noteText = t.notePending;
      else if (st === "denied") noteText = t.noteDenied;
      else if (st === "ios") noteText = t.noteIos;
      else if (st === "unsupported") noteText = t.noteUnsupported;
      note.hidden = !noteText;
      note.textContent = noteText;
    }
    if (sw) sw.disabled = (st === "unsupported");

    // 시트
    setText("bbsPushSheetTitle", t.sheetTitle);
    setText("bbsPushSheetDesc", fmtTime(t.sheetDesc));
    setText("bbsPushCloseBtn", "×");
    var closeBtn = document.getElementById("bbsPushCloseBtn");
    if (closeBtn) closeBtn.setAttribute("aria-label", t.closeLabel);

    var stateTitle = document.getElementById("bbsPushStateTitle");
    if (stateTitle) {
      var stateText = t.statusOff;
      if (st === "on") stateText = t.statusOn;
      else if (st === "pending") stateText = t.statusPending;
      else if (st === "denied") stateText = t.statusDenied;
      else if (st === "unsupported") stateText = t.statusUnsupported;
      else if (st === "ios") stateText = t.statusIos;
      stateTitle.textContent = stateText;
    }
    setText("bbsPushStateTime", fmtTime(t.statusTime));
    var sheetSw = document.getElementById("bbsPushSheetSwitch");
    if (sheetSw) {
      sheetSw.setAttribute("aria-checked", on ? "true" : "false");
      sheetSw.setAttribute("aria-label", on ? t.switchOnAria : t.switchOffAria);
      sheetSw.disabled = (st === "unsupported");
    }

    var iosNeeded = isIOSDevice() && !isStandaloneMode();
    var iosSec = document.getElementById("bbsPushIosSection");
    if (iosSec) iosSec.hidden = !iosNeeded;
    if (iosNeeded) {
      setText("bbsPushIosTitle", t.iosTitle);
      setText("bbsPushIosStep1", t.ios1);
      setText("bbsPushIosStep2", t.ios2);
      setText("bbsPushIosStep3", t.ios3);
    }

    var deniedSec = document.getElementById("bbsPushDeniedSection");
    if (deniedSec) deniedSec.hidden = (perm !== "denied");
    setText("bbsPushDeniedTitle", t.deniedTitle);
    setText("bbsPushDeniedGuide", t.deniedGuide);

    var standalone = isStandaloneMode();
    var installHiddenNow = standalone || installAccepted;
    var installSec = document.getElementById("bbsPushInstallSection");
    if (installSec) installSec.hidden = installHiddenNow;
    setText("bbsPushInstallBtn", t.installBtn);
    setText("bbsPushInstallNote", installHiddenNow ? "" : t.installNote);
    setText("bbsPushSheetTestBtn", t.testBtn);

    // 홈 하단 유틸리티 영역의 '📲 홈 화면에 앱으로 설치' 필 카드
    // — 이미 앱으로 설치(standalone)했거나 방금 설치를 수락(appinstalled)했으면 자동으로 숨긴다.
    var homeInstallRow = document.getElementById("bbsPushHomeInstallRow");
    if (homeInstallRow) homeInstallRow.hidden = installHiddenNow;
    setText("bbsPushHomeInstallTitle", t.installTitle);
    setText("bbsPushHomeInstallSub", t.installSub);
    var homeInstallBtn = document.getElementById("bbsPushHomeInstallBtn");
    if (homeInstallBtn) homeInstallBtn.setAttribute("aria-label", t.installBtn);

    // 계정 메뉴 행
    var acctLabel = document.getElementById("bbsPushAcctLabel");
    if (acctLabel) acctLabel.textContent = t.acctLabel;
    var acctSw = document.getElementById("bbsPushAcctSwitch");
    if (acctSw) {
      acctSw.setAttribute("aria-checked", on ? "true" : "false");
      acctSw.setAttribute("aria-label", on ? t.switchOnAria : t.switchOffAria);
    }
    var acctInstall = document.getElementById("bbsPushAcctInstall");
    if (acctInstall) {
      acctInstall.hidden = installHiddenNow;
      acctInstall.textContent = t.installBtn;
    }

    // 홈 화면에 앱으로 설치 안내 시트
    renderInstallSheet(t, installHiddenNow);
  }

  function renderInstallSheet(t, hiddenNow) {
    var sheet = document.getElementById("bbsInstallSheet");
    if (!sheet) return;
    var mode = installSheetMode || installDevicePlatform();
    var inApp = isInAppBrowser();

    setText("bbsInstallSheetTitle", t.installSheetTitle);
    setText("bbsInstallSheetDesc", t.installSheetDesc);
    var closeBtn = document.getElementById("bbsInstallCloseBtn");
    if (closeBtn) closeBtn.setAttribute("aria-label", t.closeLabel);
    setText("bbsInstallConfirmBtn", t.confirmBtn);

    // beforeinstallprompt 준비됨(?install=1 진입 등) → '📲 지금 바로 설치하기'
    var promptSec = document.getElementById("bbsInstallPromptSec");
    var showPrompt = !hiddenNow && mode !== "intent" && !!installPrompt;
    if (promptSec) promptSec.hidden = !showPrompt;
    var nowBtn = document.getElementById("bbsInstallNowBtn");
    if (nowBtn) {
      nowBtn.disabled = !installPrompt;
      nowBtn.textContent = t.installNowBtn;
      nowBtn.setAttribute("aria-disabled", installPrompt ? "false" : "true");
    }
    setText("bbsInstallPromptNote", installPrompt ? t.installReadyNote : t.installPreparing);

    // Android 인앱 브라우저 → 크롬 intent 링크
    var intentSec = document.getElementById("bbsInstallIntentSec");
    if (intentSec) intentSec.hidden = !(mode === "intent");
    if (mode === "intent") {
      setText("bbsInstallInAppTitle", t.installInAppTitle);
      setText("bbsInstallInAppDesc", t.installInAppDesc);
      setText("bbsInstallInAppTip", t.installInAppTip);
      var chromeLink = document.getElementById("bbsInstallIntentLink");
      if (chromeLink) {
        chromeLink.textContent = t.installOpenChrome;
        chromeLink.setAttribute("href", CFG.INTENT_URL);
      }
    }

    // 플랫폼별 2단계 설치 안내 (iOS Safari / Android Chrome·Samsung Internet / PC)
    var guideSec = document.getElementById("bbsInstallGuideSec");
    if (guideSec) guideSec.hidden = (mode === "intent");
    if (mode !== "intent") {
      if (mode === "ios") {
        setText("bbsInstallGuideLabel", t.guideIosTitle);
        setText("bbsInstallGuideStep1", t.guideIos1);
        setText("bbsInstallGuideStep2", t.guideIos2);
        setText("bbsInstallGuideNote", inApp ? t.guideIosInApp : t.guideIosNote);
      } else if (mode === "desktop") {
        setText("bbsInstallGuideLabel", t.guideDesktopTitle);
        setText("bbsInstallGuideStep1", t.guideDesktop1);
        setText("bbsInstallGuideStep2", t.guideDesktop2);
        setText("bbsInstallGuideNote", t.guideDesktopNote);
      } else {
        setText("bbsInstallGuideLabel", t.guideAndroidTitle);
        setText("bbsInstallGuideStep1", t.guideAndroid1);
        setText("bbsInstallGuideStep2", t.guideAndroid2);
        setText("bbsInstallGuideNote", t.guideAndroidNote);
      }
    }
  }

  /* ── 7. Service Worker · 구독 ─────────────────────────────────────────── */
  function swAllowed() {
    try {
      var h = location.hostname;
      return location.protocol === "https:" || h === "localhost" || h === "127.0.0.1" || h === "::1";
    } catch (e) { return false; }
  }

  function ensureSW() {
    if (!("serviceWorker" in navigator)) return Promise.resolve(null);
    if (!swAllowed()) return Promise.resolve(null);
    if (swReg) return Promise.resolve(swReg);
    if (swRegistering) return swRegistering;
    swRegistering = navigator.serviceWorker.register(CFG.SW_URL, { scope: "./" })
      .then(function (reg) {
        swReg = reg;
        swRegistering = null;
        return reg;
      })
      .catch(function () {
        swRegistering = null;
        return null;
      });
    return swRegistering;
  }

  function urlBase64ToUint8Array(base64String) {
    var padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    var raw = atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function getAuthClient() {
    try {
      var a = window.BBSajuAuth;
      if (a && a.client && a.client.auth) return a.client;
    } catch (e) {}
    return null;
  }

  function getSessionPromise(client) {
    if (!client) return Promise.resolve(null);
    try {
      return client.auth.getSession().then(function (r) {
        return (r && r.data && r.data.session) || null;
      }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  function getTimezone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul"; } catch (e) { return "Asia/Seoul"; }
  }

  function syncSubscriptionToDb(sub) {
    var client = getAuthClient();
    if (!client || !sub) return Promise.resolve(false);
    var json;
    try { json = sub.toJSON(); } catch (e) { return false; }
    var keys = (json && json.keys) || {};
    if (!json || !json.endpoint || !keys.p256dh || !keys.auth) return false;
    try {
      // 별별타로와 공용 RPC(register_push_subscription · service='saju')로 구독 저장.
      // 로그인 전(anon)에도 저장되고, 로그인 상태면 user_id 가 함께 기록된다.
      return Promise.resolve(client.rpc("register_push_subscription", {
        p_service: "saju",
        p_endpoint: String(json.endpoint),
        p_p256dh: String(keys.p256dh),
        p_auth: String(keys.auth),
        p_timezone: getTimezone(),
        p_send_hour: getHour(),
        p_lang: curLangCode()
      })).then(function (res) {
        if (res && res.error) return false;
        var d = res ? res.data : null;
        return !!(d && (d.ok === true || d.ok === undefined));
      }).catch(function () { return false; });
    } catch (e) { return false; }
  }

  function removeSubscriptionFromDb(endpoint) {
    if (!endpoint) return Promise.resolve(false);
    var client = getAuthClient();
    if (!client) return Promise.resolve(false);
    try {
      return Promise.resolve(client.rpc("unregister_push_subscription", {
        p_service: "saju",
        p_endpoint: String(endpoint)
      })).then(function (r) {
        return !(r && r.error);
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  function resyncCurrentSubscription() {
    if (!hasVapid()) return;
    var reg = swReg;
    if (!reg || !reg.pushManager) return;
    try {
      reg.pushManager.getSubscription().then(function (sub) {
        if (sub) {
          if (getPref()) syncSubscriptionToDb(sub);
          return null;
        }
        // 구독이 아직 없고 알림을 켜 둔 상태(권한 허용)라면 새로 구독한다.
        if (!getPref() || getPermission() !== "granted") return null;
        return reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(CFG.VAPID_PUBLIC_KEY)
        }).then(function (created) {
          if (created) return syncSubscriptionToDb(created);
          return null;
        });
      }).catch(function () {});
    } catch (e) {}
  }

  /* ── 8. 동작 ──────────────────────────────────────────────────────────── */
  async function onSwitchClick() {
    if (isEffectivelyOn()) {
      await disablePush();
    } else {
      await enablePush();
    }
  }

  async function enablePush() {
    var t = tb();
    if (isIOSDevice() && !isStandaloneMode()) {
      // iOS Safari 탭: 권한 요청을 시도하지 않고 3단계 홈 화면 추가 안내를 띄운다.
      openSheet(true);
      showToast(t.toastIosInstall);
      return;
    }
    if (!isPushSupported()) {
      setPref(false);
      renderPushUI();
      showToast(t.toastUnsupported);
      return;
    }
    var perm = getPermission();
    if (perm === "default") {
      try {
        perm = await Notification.requestPermission();
      } catch (e) {
        perm = getPermission();
      }
    }
    if (perm !== "granted") {
      setPref(false);
      renderPushUI();
      showToast(perm === "denied" ? t.toastDenied : t.toastPermissionDismissed);
      return;
    }

    var reg = await ensureSW();
    if (hasVapid() && reg && reg.pushManager) {
      var sub = null;
      try {
        sub = await reg.pushManager.getSubscription();
        if (!sub) {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(CFG.VAPID_PUBLIC_KEY)
          });
        }
      } catch (e) {
        sub = null;
      }
      if (!sub) {
        setPref(false);
        renderPushUI();
        showToast(t.toastSubscribeFail);
        return;
      }
      await syncSubscriptionToDb(sub);
      setPref(true);
      renderPushUI();
      showToast(fmtTime(t.toastOnReady));
      return;
    }

    // VAPID 공개키가 아직 구성되지 않은 상태 — 설정만 저장하고 정직하게 안내한다.
    setPref(true);
    renderPushUI();
    showToast(t.toastOnPending);
  }

  async function disablePush() {
    var t = tb();
    setPref(false);
    try {
      var reg = await ensureSW();
      if (reg && reg.pushManager) {
        var sub = await reg.pushManager.getSubscription();
        if (sub) {
          var endpoint = sub.endpoint;
          try { await sub.unsubscribe(); } catch (e) {}
          await removeSubscriptionFromDb(endpoint);
        }
      }
    } catch (e) {}
    renderPushUI();
    showToast(t.toastOff);
  }

  async function previewPush() {
    var t = tb();
    if (isIOSDevice() && !isStandaloneMode()) {
      openSheet(true);
      return;
    }
    if (!isPushSupported()) {
      showToast(t.toastUnsupported);
      return;
    }
    var perm = getPermission();
    if (perm === "default") {
      try { perm = await Notification.requestPermission(); } catch (e) { perm = getPermission(); }
    }
    if (perm !== "granted") {
      showToast(perm === "denied" ? t.toastDenied : t.toastPermissionDismissed);
      renderPushUI();
      return;
    }
    var reg = await ensureSW();
    var icon;
    try { icon = new URL(CFG.ICON_URL, location.href).href; } catch (e) { icon = CFG.ICON_URL; }
    var opts = {
      body: t.testBody,
      icon: icon,
      badge: icon,
      tag: CFG.TEST_TAG,
      renotify: true,
      data: { url: CFG.PUSH_URL }
    };
    var shown = false;
    if (reg && typeof reg.showNotification === "function") {
      try {
        await reg.showNotification(t.testTitle, opts);
        shown = true;
      } catch (e) {}
    }
    if (!shown) {
      try {
        // 데스크톱 브라우저 폴백 (모바일은 Service Worker 알림만 허용)
        var n = new Notification(t.testTitle, opts);
        try { n.onclick = function () { try { window.focus(); } catch (e) {} }; } catch (e2) {}
        shown = true;
      } catch (e3) {}
    }
    showToast(shown ? t.toastTestSent : t.toastTestFail);
  }

  async function doInstall() {
    if (isStandaloneMode() || installAccepted) return;
    if (!installPrompt) {
      // beforeinstallprompt 없음 → 플랫폼별 2단계 안내 시트로 분기
      openInstallSheet(installDevicePlatform());
      return;
    }
    var p = installPrompt;
    installPrompt = null;
    var outcome = "";
    try {
      p.prompt();
      if (p.userChoice && typeof p.userChoice.then === "function") {
        var choice = await p.userChoice;
        outcome = (choice && choice.outcome) ? choice.outcome : "";
      }
    } catch (e) { outcome = ""; }
    if (outcome === "accepted") {
      // 수락 → 버튼을 자동으로 숨기고 짧은 토스트
      installAccepted = true;
      closeInstallSheetNow();
      renderPushUI();
      try { showToast(tb().toastInstalled); } catch (e2) {}
      return;
    }
    // dismissed → 설치 버튼은 그대로 유지(다음 탭에서 다시 시도하거나 안내 시트로 이동)
    renderPushUI();
  }

  function installDevicePlatform() {
    if (isIOSDevice()) return "ios";
    if (isAndroidDevice()) return isInAppBrowser() ? "intent" : "android";
    return "desktop";
  }

  // '📲 홈 화면에 앱으로 설치' 공통 분기
  //  1) beforeinstallprompt 준비됨 → 즉시 원탭 설치 팝업 (accepted → 숨김 / dismissed → 유지)
  //  2) iOS Safari → 2단계 안내 시트
  //  3) Android Chrome·Samsung Internet → 2단계 안내 시트
  //  4) Android 인앱 브라우저 → 크롬으로 열기 안내 시트
  //  5) PC 브라우저 → 2단계 안내 시트
  function onInstallClick() {
    if (isStandaloneMode() || installAccepted) return;
    if (installPrompt) { doInstall(); return; }
    openInstallSheet(installDevicePlatform());
  }

  function openInstallSheet(mode) {
    installSheetMode = mode || installDevicePlatform();
    var sheet = document.getElementById("bbsInstallSheet");
    if (!sheet) return;
    renderPushUI();
    sheet.classList.add("open");
    // History API: 뒤로가기 1번으로 시트만 닫히도록 엔트리를 하나 쌓는다.
    try {
      if (!(history.state && history.state.__bbsInstallSheet)) {
        var st = {};
        try { if (history.state && typeof history.state === "object") { for (var k in history.state) st[k] = history.state[k]; } } catch (e0) {}
        st.__bbsInstallSheet = true;
        history.pushState(st, "", location.href);
      }
    } catch (e1) {}
    try {
      var closeBtn = document.getElementById("bbsInstallCloseBtn");
      if (closeBtn && closeBtn.focus) closeBtn.focus({ preventScroll: true });
    } catch (e) {}
  }
  function hideInstallSheet() {
    var sheet = document.getElementById("bbsInstallSheet");
    if (sheet) sheet.classList.remove("open");
    installSheetMode = "";
    if (installCloseTimer) { try { clearTimeout(installCloseTimer); } catch (e) {} installCloseTimer = 0; }
  }
  function closeInstallSheetNow() {
    hideInstallSheet();
    // 수락·appinstalled로 닫을 때: 남아 있는 history 마커만 조용히 지운다(점프 없음).
    try {
      if (history.state && history.state.__bbsInstallSheet) {
        var st2 = {};
        for (var k2 in history.state) if (k2 !== "__bbsInstallSheet") st2[k2] = history.state[k2];
        history.replaceState(st2, "", location.href);
      }
    } catch (e4) {}
  }
  // X · 확인 · 배경 탭 · Esc → 시트를 닫는다. 우리가 쌓은 history 엔트리가 있으면
  // history.back()으로 되돌린다 → popstate에서 index.html의 onHistoryPop → closeOpenOverlays()가
  // .sheet-backdrop.open 을 제거하고 현재 화면을 그대로 유지하므로 스크롤·화면 점프가 없다.
  function closeInstallSheet() {
    var sheet = document.getElementById("bbsInstallSheet");
    if (!sheet || !sheet.classList.contains("open")) return;
    var hasOurEntry = false;
    try { hasOurEntry = !!(history.state && history.state.__bbsInstallSheet); } catch (e) {}
    if (hasOurEntry) {
      try { history.back(); } catch (e2) { hideInstallSheet(); return; }
      if (installCloseTimer) { try { clearTimeout(installCloseTimer); } catch (e3) {} }
      installCloseTimer = setTimeout(function () {
        installCloseTimer = 0;
        var sh = document.getElementById("bbsInstallSheet");
        if (sh && sh.classList.contains("open")) hideInstallSheet();
      }, 450);
      return;
    }
    hideInstallSheet();
  }
  function isInstallEntryUrl() {
    try {
      var q = new URLSearchParams(location.search);
      return q.get("install") === "1";
    } catch (e) { return false; }
  }

  function openSheet(focusIos) {
    sheetFocusIos = !!focusIos;
    var sheet = document.getElementById("dailyPushSheet");
    if (!sheet) return;
    renderPushUI();
    sheet.classList.add("open");
    try {
      var closeBtn = document.getElementById("bbsPushCloseBtn");
      if (closeBtn && closeBtn.focus) closeBtn.focus({ preventScroll: true });
    } catch (e) {}
  }
  function closeSheet() {
    var sheet = document.getElementById("dailyPushSheet");
    if (sheet) sheet.classList.remove("open");
  }

  /* ── 9. 초기화 ────────────────────────────────────────────────────────── */
  function openTodayIfFromPush() {
    try {
      var q = "";
      try { q = new URLSearchParams(location.search); } catch (e) {}
      var from = q ? q.get("from") : "";
      if (from !== "daily-push") return;
      var todayCard = document.querySelector('.menu-card[data-go="today"]');
      var active = document.querySelector(".panel.active");
      if (todayCard && (!active || active.id === "panel-home")) {
        setTimeout(function () { try { todayCard.click(); } catch (e) {} }, 60);
      }
    } catch (e) {}
  }

  function init() {
    injectStyles();
    installEntry = isInstallEntryUrl();
    buildCard();
    buildHomeCard();
    buildSheet();
    buildInstallSheet();
    watchAccountMenu();

    // 계정 메뉴(#bbsAccountMenu) 안의 클릭은 auth-client-patch.js 가 document 캡처 단계에서
    // 전파를 막으므로, 그보다 먼저 도는 window 캡처 단계에서 우리 버튼만 처리한다.
    try {
      window.addEventListener("click", function (e) {
        var target = e.target;
        if (!target || !target.closest) return;
        if (target.closest("#bbsPushAcctSwitch")) {
          e.preventDefault();
          e.stopPropagation();
          onSwitchClick();
        } else if (target.closest("#bbsPushAcctInstall")) {
          e.preventDefault();
          e.stopPropagation();
          onInstallClick();
        }
      }, true);
    } catch (e) {}

    // Service Worker 등록은 조용히(권한 요청 금지) 미리 해 둔다.
    ensureSW();
    // 이미 알림을 켜 둔 상태(권한 허용)라면 앱을 열 때 서버 구독을 다시 확인·동기화한다.
    try {
      if (hasVapid() && getPref() && getPermission() === "granted") {
        ensureSW().then(function () { setTimeout(resyncCurrentSubscription, 0); }).catch(function () {});
      }
    } catch (e) {}

    // 언어 변경 추적
    try {
      if (typeof MutationObserver === "function") {
        new MutationObserver(function () { renderPushUI(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
      }
    } catch (e) {}

    // 로그인 상태 변경 시: 로그인했으면 현재 구독을 계정에 저장, 로그아웃하면 계정 메뉴 행 제거됨
    try {
      document.addEventListener("bbsaju:authchange", function () {
        resyncCurrentSubscription();
        setTimeout(function () { buildAccountRow(); renderPushUI(); }, 80);
      });
    } catch (e) {}

    // 다른 탭에서 설정이 바뀌면 동기화
    try {
      window.addEventListener("storage", function (e) {
        if (e && (e.key === LS_PREF || e.key === LS_HOUR)) renderPushUI();
      });
    } catch (e) {}

    // 푸시 클릭으로 이미 열린 창에 메시지가 오면 오늘의 운세로 이동
    try {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.addEventListener("message", function (ev) {
          var d = ev && ev.data;
          if (d && d.type === "bbsaju-push-click") openTodayIfFromPush();
        });
      }
    } catch (e) {}
    try {
      window.addEventListener("popstate", function () { setTimeout(function () { openTodayIfFromPush(); }, 30); });
    } catch (e) {}

    // 설치 안내 시트: Esc로 닫기 (X · 배경 탭과 동일하게 history 엔트리까지 정리)
    try {
      document.addEventListener("keydown", function (e) {
        if (!e || (e.key !== "Escape" && e.keyCode !== 27)) return;
        var sh = document.getElementById("bbsInstallSheet");
        if (sh && sh.classList.contains("open")) closeInstallSheet();
      }, true);
    } catch (e) {}

    renderPushUI();
    openTodayIfFromPush();

    // ?install=1 로 진입하면 크롬 안에서 홈 화면 추가 안내/설치 시트를 바로 띄운다.
    // (beforeinstallprompt가 도착하면 시트 안의 '📲 지금 바로 추가하기' 버튼이 자동으로 활성화된다 — 자동 권한 팝업 0건)
    if (installEntry) {
      setTimeout(function () {
        try { if (!isStandaloneMode()) openInstallSheet(installDevicePlatform()); } catch (e) {}
      }, 260);
    }

    // Public debug/tests handle (does not expose secrets)
    try {
      window.BBSajuPush = {
        version: "1.3.0",
        hasVapidKey: hasVapid,
        state: viewState,
        getHour: getHour,
        setHour: function (h) { var okk = setHour(h); if (okk) { renderPushUI(); resyncCurrentSubscription(); } return okk; },
        hours: CFG.NOTIFY_HOURS.slice(),
        openSheet: openSheet,
        closeSheet: closeSheet,
        openInstallSheet: openInstallSheet,
        closeInstallSheet: closeInstallSheet,
        installClick: onInstallClick,
        installMode: function () { return installSheetMode; },
        installAccepted: function () { return installAccepted; },
        isInAppBrowser: isInAppBrowser,
        hasInstallPrompt: function () { return !!installPrompt; },
        isStandalone: isStandaloneMode,
        preview: previewPush,
        render: renderPushUI,
        _cfg: CFG
      };
    } catch (e) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
