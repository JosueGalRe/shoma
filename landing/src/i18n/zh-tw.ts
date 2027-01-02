import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const zhTw = {
  architecture: {
    conduit: {
      description: '每當有新手機連線時會請你核准，並將你的操作傳送至本機的 League 用戶端 API。',
      label: '桌面端 · 原生 Rust',
    },
    eyebrow: '端對端加密',
    features: [
      {
        description: '還沒坐到電腦前，就能先建立大廳、切換列隊、邀請好友並設定路線偏好。',
        title: '大廳與隊伍設定',
      },
      {
        description: '從手機開始配對、追蹤即時列隊計時，並透過音效與震動提醒接受對戰。',
        title: '列隊與配對確認',
      },
      {
        description: '在支援的列隊中預選英雄、禁用敵方英雄，並直接鎖定你的選擇。',
        title: '禁用與英雄選擇',
      },
      {
        description: '在進入載入畫面之前，切換符文頁、調整召喚師技能並挑選造型。',
        title: '符文、技能與造型',
      },
      {
        description: '發起選角順位或英雄交換請求，也能在隨機單中備選區搶先換英雄，不必衝回電腦前。',
        title: '交換與隨機單中備選區',
      },
      {
        description: '在手機上查看隊伍聊天、接受大廳邀請，並隨時掌握哪些好友正在線上。',
        title: '好友與隊伍聊天',
      },
    ],
    lead: '只有你的手機與電腦能讀取選角內容與隊伍聊天，無須在電腦上開放任何公開連接埠。',
    leyline: {
      description: '負責連結兩台裝置並轉發加密訊息，但永遠不會取得工作階段金鑰。',
      label: '中繼 · WebSocket',
    },
    loom: {
      description: '在手機瀏覽器中運作，所有操作都會在傳送前先完成加密。',
      label: '行動端 · 網頁應用程式',
    },
    title: '用戶端傳輸只留在你的裝置之間。',
  },
  conduit: {
    close: '關閉',
    code: '連線代碼',
    copied: '已複製！',
    copy: '複製代碼',
    devices: '裝置',
    failed: '無法複製',
    language: '語言 · 繁體中文',
    league: 'LoL 已連線',
    linked: '已連結裝置 · 尚無已授權裝置。',
    preview: 'Conduit 桌面端預覽',
    qr: '用於連結手機的 QR 碼',
    relay: '中繼已連線',
    scan: '使用應用程式掃描',
    settings: '設定',
  },
  download: {
    eyebrow: '30 秒即可就緒',
    lead: '在遊玩《英雄聯盟》的電腦上執行 Conduit，用手機掃描 QR 碼並核准連線即可。',
    macos: '下載 macOS 版',
    qr: '掃描以開啟 Loom 行動網頁版',
    securityWarning: 'Windows 或 macOS 顯示安全性警告？',
    source: '在 GitHub 檢視原始碼',
    title: '安裝 Conduit，以 Loom 掃描。',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 與 macOS Apple Silicon`,
    windows: '下載 Windows 版',
  },
  faq: {
    entries: [
      {
        answer: `Conduit 是獨立開發的開放原始碼 App，採用 MIT 授權。我們尚未使用 Windows 或 macOS 的付費憑證為安裝程式簽章，因此系統無法驗證發行者身分。Conduit 每次自動更新時都會驗證 Minisign 數位簽章。你可以在 GitHub 上檢視原始碼，也可以自行編譯。\n\n請先確認你信任從官網下載的檔案，再繼續操作。\nWindows（SmartScreen）：選取「其他資訊」→「仍要執行」。\nmacOS 14 以上版本（Gatekeeper）：先嘗試從「應用程式」資料夾打開 Conduit，再前往「系統設定」→「隱私權與安全性」→「強制打開」。你也可以在「終端機」執行以下指令：\n${MACOS_QUARANTINE_COMMAND}`,
        question: '為什麼安裝 Conduit 時，Windows 或 macOS 會顯示安全性警告？',
      },
      {
        answer:
          'Conduit 僅透過本機的 League 用戶端 API 處理對戰前的操作，不會讀取遊戲記憶體，也不會操控對戰過程。Sho’ma 為獨立專案，未獲得 Riot Games 背書。',
        question: 'Sho’ma 如何與《英雄聯盟》互動？',
      },
      {
        answer:
          '你是在電腦上的《英雄聯盟》用戶端登入帳號。Loom 與 Conduit 會對遊戲資料進行端對端加密；以 Elysia 打造的中繼伺服器 Leyline 只負責轉發加密訊息，不會收到工作階段金鑰。',
        question: '中繼伺服器看得到我的 Riot 帳號資訊或遊戲資料嗎？',
      },
      {
        answer:
          '不需要。只要在 Safari 或 Chrome 開啟 app.shoma.lol 即可使用，也能將 Loom 加入主畫面方便快速開啟。只需在電腦安裝 Conduit。',
        question: '手機上需要安裝應用程式嗎？',
      },
      {
        answer:
          'Conduit 支援 Windows（x64）與 macOS（Apple Silicon）。它是以 Rust 搭配 NSH 打造的原生應用程式，常駐於系統匣或選單列。',
        question: 'Conduit 支援哪些平台？',
      },
      {
        answer: '是的。SolidJS 2 網頁應用程式、原生桌面端橋接程式與 Elysia 中繼伺服器皆以 MIT 授權公開於 GitHub。',
        question: 'Sho’ma 是開源專案嗎？',
      },
    ],
    eyebrow: '常見問題',
    title: '開始列隊前先了解',
  },
  footer: {
    disclaimer:
      'Sho’ma 未獲得 Riot Games 背書，亦不代表 Riot Games 或任何正式參與製作或管理 Riot Games 相關作品人士之觀點或意見。《英雄聯盟》與 Riot Games 為 Riot Games, Inc. 之商標或註冊商標。',
    loom: 'Loom 網頁應用程式',
    releases: '版本發行',
    resources: '資源',
  },
  header: {
    download: '下載',
    faq: '常見問題',
    'how-it-works': '運作方式',
    language: '語言',
    open: '開啟 Loom',
    primary: '主導覽',
    security: '安全性',
  },
  hero: {
    download: '下載 Conduit',
    hints: {
      'champ-select': '選擇一位英雄並點擊「鎖定」。',
      lobby: '點擊「尋找對戰」再次體驗配對確認。',
      'match-found': '在手機上點擊「接受」以進入英雄選擇。',
      queue: '點擊「離開」返回大廳。',
    },
    lead: '用手機接受對戰、選擇與禁用英雄、切換符文，並與隊伍聊天。Sho’ma 讓你隨時連上電腦中的《英雄聯盟》用戶端。',
    open: '在手機開啟 Loom',
    preview: '互動預覽',
    security: '端對端加密 · MIT',
    title: '隨時掌控《英雄聯盟》。',
    version: `Conduit ${CONDUIT_VERSION} · Windows 與 macOS`,
  },
  locale: 'zh-TW',
  loom: {
    accept: '接受',
    allies: '我方隊伍',
    back: '返回大廳',
    cancel: '取消邀請',
    champions: '英雄',
    chat: ['準備好列隊了嗎？', '準備好了！'],
    clear: '清除搜尋',
    closed: '私人隊伍',
    confirmed: '已鎖定英雄',
    decline: '拒絕',
    empty: '找不到符合的英雄',
    enemies: '敵方隊伍',
    estimated: '預估時間 01:30',
    filter: '依位置篩選英雄',
    find: '尋找對戰',
    finding: '尋找對戰中',
    found: '找到對戰',
    hide: '隱藏隊伍',
    invite: '邀請好友',
    lanes: { All: '全部', Bot: '下路', Bottom: '下路', Jungle: '打野', Mid: '中路', Support: '輔助', Top: '上路' },
    lock: '鎖定',
    locked: '已鎖定',
    map: '召喚峽谷',
    mode: '• 召喚峽谷 • 單/雙排積分',
    open: '公開隊伍',
    partyChat: '隊伍聊天',
    pick: '選擇你的英雄',
    preview: 'Loom 手機預覽',
    primary: '主要路線',
    queued: '列隊中',
    quit: '離開',
    ranked: '單/雙排積分',
    search: '搜尋',
    searchLabel: '搜尋英雄',
    secondary: '次要路線',
    show: '顯示隊伍',
  },
  meta: {
    description: '在手機上接受對戰、選擇英雄並與隊伍聊天。Sho’ma 免費、開源且採用端對端加密。',
    image: 'Sho’ma Conduit 桌面橋接端與 Loom 行動版預覽 — 擺脫束縛的《英雄聯盟》用戶端。',
    title: 'Sho’ma — 用手機遠端操控《英雄聯盟》用戶端',
  },
  walkthrough: {
    chapters: [
      {
        detail: '挑選模式、邀請好友，並設定你的主要與次要路線。',
        kicker: '01 · 大廳',
        title: '躺在沙發上就能組好隊伍',
      },
      {
        detail: '從手機啟動配對，隨時掌握即時列隊時間。',
        kicker: '02 · 列隊',
        title: '等待配對時也能放心離開座位',
      },
      {
        detail: '找到對戰時，手機會立刻發出音效或震動提醒。',
        kicker: '03 · 配對確認',
        title: '輕點一下立即接受對戰',
      },
      {
        detail: '禁用與選擇英雄、切換符文、技能與造型，或在隨機單中備選區直接換角。',
        kicker: '04 · 英雄選擇',
        title: '回到電腦前就先鎖定好英雄',
      },
    ],
    eyebrow: '掌控每個賽前時刻',
    label: '導覽章節',
    title: '從大廳邀請到鎖定英雄。',
  },
} as const satisfies LandingMessages<'zh-TW'>
