import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const ko = {
  architecture: {
    conduit: {
      description: '새 휴대폰 연결을 승인받은 뒤, 사용자의 동작을 로컬 League 클라이언트 API로 전달합니다.',
      label: '데스크톱 · 네이티브 Rust',
    },
    eyebrow: '종단간 암호화',
    features: [
      {
        description: '자리에 앉기 전에 로비를 만들고, 게임 모드를 바꾸고, 친구를 초대해 포지션까지 설정하세요.',
        title: '로비 및 파티 구성',
      },
      {
        description: '게임을 찾고, 실시간 대기 시간을 확인하고, 소리와 진동 알림으로 대전 수락을 누르세요.',
        title: '대기열 및 대전 수락',
      },
      {
        description: '선호 챔피언을 표시하고, 금지할 챔피언을 고른 뒤, 원하는 챔피언을 선택 완료하세요.',
        title: '금지 및 챔피언 선택',
      },
      {
        description: '로딩 화면이 시작되기 전에 룬 페이지를 바꾸고, 소환사 주문과 스킨을 고르세요.',
        title: '룬, 주문 및 스킨',
      },
      {
        description: '책상으로 달려가지 않고도 픽 순서·챔피언 교환을 요청하고 무작위 총력전 대기석 챔피언을 가져오세요.',
        title: '교환 및 총력전 대기석',
      },
      {
        description: '휴대폰에서 파티 채팅을 읽고, 들어온 로비 초대를 수락하고, 접속 중인 친구를 확인하세요.',
        title: '소셜 및 파티 채팅',
      },
    ],
    lead: '챔피언 선택과 파티 채팅은 내 휴대폰과 PC에서만 읽을 수 있습니다. PC에 외부 포트를 열 필요도 없습니다.',
    leyline: {
      description: '두 기기를 연결하고, 세션 키 없이 암호화된 메시지만 중계합니다.',
      label: '릴레이 · WebSocket',
    },
    loom: {
      description: '휴대폰 브라우저에서 실행되며, 모든 동작을 전송 전에 암호화합니다.',
      label: '모바일 · 웹 앱',
    },
    title: '클라이언트 통신은 두 기기 사이에만 머뭅니다.',
  },
  conduit: {
    close: '닫기',
    code: '연결 코드',
    copied: '복사됨!',
    copy: '코드 복사',
    devices: '기기',
    failed: '복사 실패',
    language: '언어 · 한국어',
    league: 'LoL 연결됨',
    linked: '연결된 기기 · 승인된 기기가 없습니다.',
    preview: 'Conduit 데스크톱 미리보기',
    qr: '휴대폰 연결용 QR 코드',
    relay: '릴레이 연결됨',
    scan: '앱으로 스캔하세요',
    settings: '설정',
  },
  download: {
    eyebrow: '30초면 준비 완료',
    lead: '리그 오브 레전드가 설치된 PC에서 Conduit을 실행하세요. 휴대폰으로 QR 코드를 스캔하고 연결을 승인하면 끝입니다.',
    macos: 'macOS용 다운로드',
    qr: '스캔하여 Loom 모바일 앱 열기',
    securityWarning: 'Windows 또는 macOS에서 보안 경고가 뜨나요?',
    source: 'GitHub에서 소스 보기',
    title: 'Conduit 설치 후 Loom으로 스캔하세요.',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 및 macOS Apple Silicon`,
    windows: 'Windows용 다운로드',
  },
  faq: {
    entries: [
      {
        answer: `Conduit은 MIT 라이선스로 공개된 독립 오픈 소스 앱입니다. 아직 Windows나 macOS용 유료 인증서로 설치 파일에 서명하지 않아 운영 체제가 게시자를 확인할 수 없습니다. Conduit은 자동 업데이트마다 Minisign 서명을 검증합니다. GitHub에서 소스 코드를 검토하거나 직접 빌드할 수 있습니다.\n\n공식 사이트에서 받은 파일을 신뢰할 수 있을 때만 진행하세요.\nWindows(SmartScreen): 추가 정보 → 실행을 선택하세요.\nmacOS 14 이상(Gatekeeper): 응용 프로그램 폴더에서 Conduit을 열어 본 다음 시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기를 선택하세요. 또는 터미널에서 다음 명령을 실행하세요.\n${MACOS_QUARANTINE_COMMAND}`,
        question: 'Conduit을 설치할 때 Windows나 macOS에서 보안 경고가 뜨는 이유는 무엇인가요?',
      },
      {
        answer:
          'Conduit은 게임 시작 전 동작에만 로컬 League 클라이언트 API를 사용합니다. 게임 메모리를 읽거나 인게임 플레이를 조작하지 않습니다. Sho’ma는 독립 프로젝트이며 Riot Games의 공식 승인을 받은 제품이 아닙니다.',
        question: 'Sho’ma는 리그 오브 레전드와 어떻게 연동되나요?',
      },
      {
        answer:
          '로그인은 PC의 리그 오브 레전드 클라이언트에서 직접 진행합니다. Loom과 Conduit은 게임 데이터를 종단간 암호화하며, Elysia 기반 릴레이인 Leyline은 세션 키 없이 암호화된 메시지만 전달합니다.',
        question: '릴레이 서버가 제 Riot 계정 정보나 게임 데이터를 볼 수 있나요?',
      },
      {
        answer:
          '아니요. Safari나 Chrome에서 app.shoma.lol을 열기만 하면 됩니다. 홈 화면에 Loom을 추가하면 더 빠르게 열 수 있습니다. 설치가 필요한 것은 PC용 Conduit뿐입니다.',
        question: '휴대폰에 별도 앱을 설치해야 하나요?',
      },
      {
        answer:
          'Conduit은 Windows(x64)와 macOS(Apple Silicon)를 지원합니다. NSH로 제작된 네이티브 Rust 앱으로, 시스템 트레이나 메뉴 막대에서 실행됩니다.',
        question: 'Conduit은 어떤 플랫폼을 지원하나요?',
      },
      {
        answer: '네. SolidJS 2 웹 앱, 네이티브 데스크톱 브리지, Elysia 릴레이 모두 MIT 라이선스로 GitHub에 공개되어 있습니다.',
        question: 'Sho’ma는 오픈소스인가요?',
      },
    ],
    eyebrow: '자주 묻는 질문',
    title: '대기열에 들어가기 전에',
  },
  footer: {
    disclaimer:
      'Sho’ma는 Riot Games의 공식 승인을 받지 않았으며, Riot Games 또는 리그 오브 레전드의 제작·관리에 공식적으로 관여하는 어느 누구의 견해나 의견도 반영하지 않습니다. League of Legends 및 Riot Games는 Riot Games, Inc.의 상표 또는 등록 상표입니다.',
    loom: 'Loom 웹 앱',
    releases: '릴리스',
    resources: '리소스',
  },
  header: {
    download: '다운로드',
    faq: 'FAQ',
    'how-it-works': '작동 방식',
    language: '언어',
    open: 'Loom 열기',
    primary: '주요 메뉴',
    security: '보안',
  },
  hero: {
    download: 'Conduit 다운로드',
    hints: {
      'champ-select': '챔피언을 고르고 선택 완료를 눌러 보세요.',
      lobby: '게임 찾기를 눌러 대전 수락을 다시 체험해 보세요.',
      'match-found': '휴대폰 화면에서 수락을 눌러 챔피언 선택으로 이동하세요.',
      queue: '취소를 눌러 로비로 돌아가세요.',
    },
    lead: '휴대폰에서 대전을 수락하고, 챔피언을 금지·선택하고, 룬을 바꾸고, 파티원과 채팅하세요. Sho’ma가 PC의 리그 오브 레전드 클라이언트와 연결해 드립니다.',
    open: '휴대폰에서 Loom 열기',
    preview: '인터랙티브 미리보기',
    security: '종단간 암호화 · MIT',
    title: '자유로워진 LoL 클라이언트.',
    version: `Conduit ${CONDUIT_VERSION} · Windows & macOS`,
  },
  locale: 'ko',
  loom: {
    accept: '수락',
    allies: '아군 팀',
    back: '로비로 돌아가기',
    cancel: '초대 취소',
    champions: '챔피언',
    chat: ['게임 돌릴까?', '준비 완료!'],
    clear: '검색 지우기',
    closed: '비공개 파티',
    confirmed: '챔피언 선택 완료',
    decline: '거절',
    empty: '일치하는 챔피언이 없습니다',
    enemies: '적 팀',
    estimated: '예상 시간 01:30',
    filter: '포지션별 챔피언 필터',
    find: '게임 찾기',
    finding: '대전 검색 중',
    found: '대전 검색 완료',
    hide: '팀 숨기기',
    invite: '친구 초대',
    lanes: { All: '전체', Bot: '바텀', Bottom: '바텀', Jungle: '정글', Mid: '미드', Support: '서포터', Top: '탑' },
    lock: '선택 완료',
    locked: '선택 완료',
    map: '소환사의 협곡',
    mode: '• 협곡 • 개인/2인 랭크',
    open: '공개 파티',
    partyChat: '파티 채팅',
    pick: '챔피언을 선택하세요',
    preview: 'Loom 모바일 미리보기',
    primary: '주 포지션',
    queued: '대기 중',
    quit: '나가기',
    ranked: '개인/2인 랭크',
    search: '검색',
    searchLabel: '챔피언 검색',
    secondary: '부 포지션',
    show: '팀 보기',
  },
  meta: {
    description:
      '휴대폰에서 대전 수락, 챔피언 선택, 파티 채팅까지 한 번에. Sho’ma는 무료 오픈소스이며 종단간 암호화를 지원합니다.',
    image: 'Sho’ma Conduit 데스크톱 브리지 및 Loom 모바일 앱 미리보기 — 자유로워진 LoL 클라이언트.',
    title: 'Sho’ma — 휴대폰으로 리그 오브 레전드 클라이언트 제어',
  },
  walkthrough: {
    chapters: [
      {
        detail: '게임 모드를 고르고, 친구를 초대한 뒤, 주 포지션과 부 포지션을 설정하세요.',
        kicker: '01 · 로비',
        title: '소파에 앉아 파티 꾸리기',
      },
      {
        detail: '휴대폰으로 게임을 찾고 실시간 대기 시간을 지켜보세요.',
        kicker: '02 · 대기열',
        title: '매칭되는 동안 편하게 자리 비우기',
      },
      {
        detail: '대전이 잡히면 휴대폰으로 소리나 진동 알림이 울립니다.',
        kicker: '03 · 대전 수락',
        title: '탭 한 번으로 바로 수락',
      },
      {
        detail: '챔피언 금지·선택부터 룬, 소환사 주문, 스킨 변경, 무작위 총력전 대기석 선택까지 모두 가능합니다.',
        kicker: '04 · 챔피언 선택',
        title: '자리로 돌아오기 전에 선택 완료',
      },
    ],
    eyebrow: '게임 시작 전의 모든 순간',
    label: '단계별 둘러보기',
    title: '로비 초대부터 챔피언 선택 완료까지.',
  },
} as const satisfies LandingMessages<'ko'>
