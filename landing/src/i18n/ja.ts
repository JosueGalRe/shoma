import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const ja = {
  architecture: {
    conduit: {
      description: '新しいスマートフォンの接続を承認したうえで、操作をローカルのLeagueクライアントAPIへ送信します。',
      label: 'デスクトップ · ネイティブRust',
    },
    eyebrow: 'エンドツーエンド暗号化',
    features: [
      {
        description: '席に着く前にロビーを作成し、キューを切り替え、フレンドを招待して希望ロールを設定できます。',
        title: 'ロビーとパーティー編成',
      },
      {
        description: '対戦検索を開始して待機時間をリアルタイムに確認し、音とバイブ通知でレディチェックを承諾できます。',
        title: 'キューと対戦承諾',
      },
      {
        description: '対応キューではピック希望の表示、チャンピオンのバン、そしてロックインまで行えます。',
        title: 'バン＆チャンピオン選択',
      },
      {
        description: 'ロード画面が始まる前にルーンページやサモナースペルを調整し、スキンを選べます。',
        title: 'ルーン・スペル・スキン',
      },
      {
        description: 'デスクへ走らなくてもピック順やチャンピオン交換をリクエストし、ランダムミッドのベンチから選べます。',
        title: '交換＆ランダムミッドのベンチ',
      },
      {
        description: 'スマートフォンからパーティーチャットを読み、ロビー招待を承諾し、オンラインのフレンドを確認できます。',
        title: 'ソーシャル＆パーティーチャット',
      },
    ],
    lead: 'ピックやパーティーチャットを読めるのは、あなたのスマートフォンとPCだけです。PCのポートを開放する必要はありません。',
    leyline: {
      description: '2台の端末をつなぎ、セッション鍵を受け取らずに暗号化メッセージだけを中継します。',
      label: 'リレー · WebSocket',
    },
    loom: {
      description: 'スマートフォンのブラウザで動作し、送信前にすべての操作を暗号化します。',
      label: 'モバイル · Webアプリ',
    },
    title: 'クライアント通信はあなたの端末間にとどまります。',
  },
  conduit: {
    close: '閉じる',
    code: '接続コード',
    copied: 'コピーしました！',
    copy: 'コードをコピー',
    devices: '端末',
    failed: 'コピーできませんでした',
    language: '言語 · 日本語',
    league: 'LoL接続済み',
    linked: '連携済みの端末 · 承認済みの端末はありません。',
    preview: 'Conduit デスクトッププレビュー',
    qr: 'スマートフォン接続用QRコード',
    relay: 'リレー接続済み',
    scan: 'アプリでスキャン',
    settings: '設定',
  },
  download: {
    eyebrow: '30秒で準備完了',
    lead: 'LeagueをインストールしたPCでConduitを起動します。スマートフォンでQRコードをスキャンして接続を承認するだけです。',
    macos: 'macOS版をダウンロード',
    qr: 'スキャンしてLoomモバイルアプリを開く',
    securityWarning: 'WindowsやmacOSでセキュリティ警告が出たら？',
    source: 'GitHubでソースを見る',
    title: 'Conduitを入れて、Loomでスキャン。',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 & macOS Apple Silicon`,
    windows: 'Windows版をダウンロード',
  },
  faq: {
    entries: [
      {
        answer: `Conduitは独立したオープンソースアプリ（MITライセンス）です。インストーラにはまだWindowsやmacOS向けの有料証明書で署名していないため、OSが開発元を確認できません。自動更新のたびにConduitがMinisignの署名を検証します。GitHubでソースコードを確認したり、自分でビルドしたりできます。\n\n公式サイトからダウンロードしたファイルを信頼できる場合のみ、次に進んでください。\nWindows（SmartScreen）：「詳細情報」→「実行」。\nmacOS 14以降（Gatekeeper）：「アプリケーション」からConduitを開いて警告が出たら、「システム設定」→「プライバシーとセキュリティ」→「このまま開く」を選びます。または「ターミナル」で次のコマンドを実行します。\n${MACOS_QUARANTINE_COMMAND}`,
        question: 'Conduitのインストール時にWindowsやmacOSでセキュリティ警告が出るのはなぜですか？',
      },
      {
        answer:
          'Conduitは試合前の操作にローカルのLeagueクライアントAPIのみを使用します。ゲームメモリを読み取ったり試合中の操作を行ったりすることはありません。Sho’maは独立したプロジェクトであり、Riot Gamesの公認ではありません。',
        question: 'Sho’maはリーグ・オブ・レジェンドとどのように連携しますか？',
      },
      {
        answer:
          'サインインはPC上のLeagueクライアントで行います。LoomとConduitはゲームデータをエンドツーエンド暗号化し、Elysia製リレーのLeylineはセッション鍵を持たずに暗号化メッセージのみを中継します。',
        question: 'リレーサーバーからRiotアカウント情報やゲームデータは見えますか？',
      },
      {
        answer:
          'いいえ。SafariやChromeでapp.shoma.lolを開くだけです。ホーム画面に追加すればさらに素早く起動できます。インストールが必要なのはPC版のConduitだけです。',
        question: 'スマートフォンにアプリをインストールする必要がありますか？',
      },
      {
        answer:
          'ConduitはWindows（x64）とmacOS（Apple Silicon）に対応しています。NSHで構築されたネイティブRustアプリで、システムトレイやメニューバーに常駐します。',
        question: 'Conduitの対応プラットフォームは？',
      },
      {
        answer:
          'はい。SolidJS 2のWebアプリ、ネイティブデスクトップブリッジ、ElysiaリレーのすべてをMITライセンスでGitHubに公開しています。',
        question: 'Sho’maはオープンソースですか？',
      },
    ],
    eyebrow: 'よくある質問',
    title: 'キューに入れる前に',
  },
  footer: {
    disclaimer:
      'Sho’maはRiot Gamesの公認ではなく、Riot Gamesまたはリーグ・オブ・レジェンドの制作・管理に公式に関与するいかなる人物の見解・意見も反映するものではありません。League of LegendsおよびRiot Gamesは、Riot Games, Inc.の商標または登録商標です。',
    loom: 'Loom Webアプリ',
    releases: 'リリース',
    resources: 'リソース',
  },
  header: {
    download: 'ダウンロード',
    faq: 'FAQ',
    'how-it-works': '仕組み',
    language: '言語',
    open: 'Loomを開く',
    primary: 'メインナビゲーション',
    security: 'セキュリティ',
  },
  hero: {
    download: 'Conduitをダウンロード',
    hints: {
      'champ-select': 'チャンピオンを選んでロックインしてみましょう。',
      lobby: '「対戦を検索」を押してレディチェックをもう一度試せます。',
      'match-found': 'スマホ画面で「承諾」を押すとチャンピオン選択へ進みます。',
      queue: '「キャンセル」を押すとロビーに戻ります。',
    },
    lead: 'スマートフォンから対戦を承諾し、チャンピオンのバン＆ピック、ルーン変更、パーティーチャットまで。Sho’maがPCのLeagueクライアントとつなぎます。',
    open: 'スマホでLoomを開く',
    preview: 'インタラクティブプレビュー',
    security: 'エンドツーエンド暗号化 · MIT',
    title: 'LoLを、手のひらに。',
    version: `Conduit ${CONDUIT_VERSION} · Windows & macOS`,
  },
  locale: 'ja',
  loom: {
    accept: '承諾',
    allies: '味方チーム',
    back: 'ロビーに戻る',
    cancel: '招待をキャンセル',
    champions: 'チャンピオン',
    chat: ['キュー入れる？', '準備OK！'],
    clear: '検索をクリア',
    closed: 'クローズドパーティー',
    confirmed: 'ロックイン完了',
    decline: '辞退',
    empty: '該当するチャンピオンが見つかりません',
    enemies: '敵チーム',
    estimated: '予想時間 01:30',
    filter: 'ロールでチャンピオンを絞り込む',
    find: '対戦を検索',
    finding: '対戦を検索中',
    found: '対戦が見つかりました',
    hide: 'チームを隠す',
    invite: 'フレンドを招待',
    lanes: {
      All: 'すべて',
      Bot: 'ボット',
      Bottom: 'ボット',
      Jungle: 'ジャングル',
      Mid: 'ミッド',
      Support: 'サポート',
      Top: 'トップ',
    },
    lock: 'ロックイン',
    locked: '確定済み',
    map: 'サモナーズリフト',
    mode: '• SR • ランクソロ/デュオ',
    open: 'オープンパーティー',
    partyChat: 'パーティーチャット',
    pick: 'チャンピオンを選択',
    preview: 'Loom スマートフォンプレビュー',
    primary: '第一希望',
    queued: 'キュー中',
    quit: '終了',
    ranked: 'ランクソロ/デュオ',
    search: '検索',
    searchLabel: 'チャンピオンを検索',
    secondary: '第二希望',
    show: 'チームを表示',
  },
  meta: {
    description:
      'スマートフォンから対戦承諾、チャンピオン選択、パーティーチャットまで。Sho’maは無料・オープンソースでエンドツーエンド暗号化に対応しています。',
    image: 'Sho’ma Conduit デスクトップブリッジ＆Loom モバイルアプリのプレビュー — Leagueクライアントを、手のひらに。',
    title: 'Sho’ma — スマホからリーグ・オブ・レジェンドのクライアントを操作',
  },
  walkthrough: {
    chapters: [
      {
        detail: 'モードを選び、フレンドを招待し、第一希望と第二希望のロールを設定できます。',
        kicker: '01 · ロビー',
        title: 'ソファからパーティーを編成',
      },
      {
        detail: 'スマートフォンから対戦検索を開始し、待機時間をリアルタイムで確認できます。',
        kicker: '02 · キュー',
        title: 'マッチング中も自由に離席',
      },
      {
        detail: '対戦が見つかると、スマートフォンの音やバイブでお知らせします。',
        kicker: '03 · レディチェック',
        title: 'ワンタップで対戦を承諾',
      },
      {
        detail: 'バンやピック、ルーン・スペル・スキンの変更、ランダムミッドのベンチ選択まで対応しています。',
        kicker: '04 · チャンピオン選択',
        title: '席に戻る前にロックイン',
      },
    ],
    eyebrow: '試合前のあらゆる場面に',
    label: 'ウォークスルーの章',
    title: 'ロビー招待からロックインまで。',
  },
} as const satisfies LandingMessages<'ja'>
