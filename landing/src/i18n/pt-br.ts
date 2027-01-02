import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const ptBr = {
  architecture: {
    conduit: {
      description: 'Pede sua aprovação para cada novo celular e envia suas ações para a API local do cliente do League.',
      label: 'Desktop · Rust nativo',
    },
    eyebrow: 'Criptografia de ponta a ponta',
    features: [
      {
        description: 'Crie saguões, troque de fila, convide amigos e defina suas rotas antes mesmo de sentar no PC.',
        title: 'Saguão e grupo',
      },
      {
        description:
          'Inicie a busca de partida, acompanhe o tempo de fila ao vivo e aceite a partida com alertas de som e vibração.',
        title: 'Fila e confirmação',
      },
      {
        description: 'Mostre sua intenção de escolha, bana um campeão e confirme o seu nas filas compatíveis com essas ações.',
        title: 'Banimentos e escolha',
      },
      {
        description: 'Troque páginas de runas, ajuste feitiços de invocador e escolha skins antes da tela de carregamento.',
        title: 'Runas, feitiços e skins',
      },
      {
        description: 'Peça troca de ordem de escolha ou de campeão e pegue campeões do banco do ARAM sem correr para a mesa.',
        title: 'Trocas e banco do ARAM',
      },
      {
        description: 'Leia o chat do grupo, aceite convites de saguão e veja quais amigos estão online pelo celular.',
        title: 'Social e chat do grupo',
      },
    ],
    lead: 'Só o seu celular e o seu computador conseguem ler suas escolhas e o chat do grupo. Você não precisa abrir nenhuma porta pública no computador.',
    leyline: {
      description: 'Conecta os dois dispositivos e encaminha as mensagens criptografadas sem ter acesso à chave da sessão.',
      label: 'Relay · WebSocket',
    },
    loom: {
      description: 'Roda no navegador do seu celular e criptografa suas ações antes de enviá-las.',
      label: 'Celular · App web',
    },
    title: 'O tráfego do cliente fica só entre seus dispositivos.',
  },
  conduit: {
    close: 'Fechar',
    code: 'Código de conexão',
    copied: 'Copiado!',
    copy: 'Copiar código',
    devices: 'Dispositivos',
    failed: 'Não copiado',
    language: 'Idioma · Português (BR)',
    league: 'LoL conectado',
    linked: 'Dispositivos vinculados · Nenhum dispositivo autorizado.',
    preview: 'Prévia do Conduit no desktop',
    qr: 'Código QR para conectar seu celular',
    relay: 'Relay conectado',
    scan: 'Escaneie com o app',
    settings: 'Configurações',
  },
  download: {
    eyebrow: 'Pronto em 30 segundos',
    lead: 'Execute o Conduit no computador em que você joga League. Escaneie o código QR com o celular e aprove a conexão.',
    macos: 'Baixar para macOS',
    qr: 'Escaneie para abrir o app Loom no celular',
    securityWarning: 'Alerta de segurança no Windows ou macOS?',
    source: 'Ver código-fonte no GitHub',
    title: 'Instale o Conduit. Escaneie com o Loom.',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 e macOS Apple Silicon`,
    windows: 'Baixar para Windows',
  },
  faq: {
    entries: [
      {
        answer: `O Conduit é um app independente de código aberto, sob a licença MIT. Ainda não assinamos os instaladores com certificados pagos para Windows ou macOS, por isso o sistema não consegue verificar o fornecedor. O Conduit verifica a assinatura Minisign de cada atualização automática. Você pode revisar o código no GitHub ou compilá-lo por conta própria.\n\nSó continue se confiar no arquivo baixado do site oficial.\nWindows (SmartScreen): Mais informações → Executar assim mesmo.\nmacOS 14+ (Gatekeeper): Tente abrir o Conduit na pasta Aplicativos e acesse Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim. Ou execute este comando no Terminal:\n${MACOS_QUARANTINE_COMMAND}`,
        question: 'Por que o Windows ou macOS mostra um alerta de segurança ao instalar o Conduit?',
      },
      {
        answer:
          'O Conduit usa a API local do cliente do League para ações pré-jogo. Ele não lê a memória do jogo nem controla a partida. O Sho’ma é um projeto independente e não tem endosso da Riot Games.',
        question: 'Como o Sho’ma interage com o League of Legends?',
      },
      {
        answer:
          'Você faz login pelo cliente do League no seu computador. O Loom e o Conduit criptografam os dados de ponta a ponta. O Leyline, o relay em Elysia, encaminha as mensagens criptografadas sem receber a chave da sessão.',
        question: 'O servidor relay consegue ver minhas credenciais da Riot ou os dados do jogo?',
      },
      {
        answer:
          'Não. Abra app.shoma.lol no Safari ou no Chrome. Você pode adicionar o Loom à tela inicial para acessar mais rápido. Só o Conduit precisa ser instalado no computador.',
        question: 'Preciso instalar um aplicativo no celular?',
      },
      {
        answer:
          'O Conduit roda em Windows (x64) e macOS (Apple Silicon). É um app nativo em Rust feito com NSH que fica na bandeja do sistema ou na barra de menus.',
        question: 'Quais plataformas o Conduit suporta?',
      },
      {
        answer:
          'Sim. O app web em SolidJS 2, a ponte nativa para desktop e o relay em Elysia estão disponíveis no GitHub sob a licença MIT.',
        question: 'O Sho’ma é código aberto?',
      },
    ],
    eyebrow: 'Dúvidas',
    title: 'Antes de entrar na fila',
  },
  footer: {
    disclaimer:
      'O Sho’ma não é endossado pela Riot Games e não reflete as visões ou opiniões da Riot Games nem de qualquer pessoa oficialmente envolvida na produção ou no gerenciamento das propriedades da Riot Games. League of Legends e Riot Games são marcas comerciais ou marcas registradas da Riot Games, Inc.',
    loom: 'App web Loom',
    releases: 'Versões',
    resources: 'Recursos',
  },
  header: {
    download: 'Baixar',
    faq: 'Perguntas',
    'how-it-works': 'Como funciona',
    language: 'Idioma',
    open: 'Abrir Loom',
    primary: 'Navegação principal',
    security: 'Segurança',
  },
  hero: {
    download: 'Baixar Conduit',
    hints: {
      'champ-select': 'Escolha um campeão e toque em Confirmar.',
      lobby: 'Toque em Encontrar partida para testar outra confirmação.',
      'match-found': 'Toque em Aceitar no celular para ir à Seleção de Campeões.',
      queue: 'Toque em Sair para voltar ao saguão.',
    },
    lead: 'Aceite partidas, escolha e bana campeões, troque runas e converse com seu grupo pelo celular. O Sho’ma conecta você ao cliente do League no seu computador.',
    open: 'Abrir Loom no celular',
    preview: 'Prévia interativa',
    security: 'Criptografia de ponta a ponta · MIT',
    title: 'O cliente do League, sem amarras.',
    version: `Conduit ${CONDUIT_VERSION} · Windows e macOS`,
  },
  locale: 'pt-BR',
  loom: {
    accept: 'Aceitar',
    allies: 'Sua equipe',
    back: 'Voltar ao saguão',
    cancel: 'Cancelar convite',
    champions: 'Campeões',
    chat: ['Pronto para a fila?', 'Pronto!'],
    clear: 'Limpar busca',
    closed: 'Grupo fechado',
    confirmed: 'Campeão confirmado',
    decline: 'Recusar',
    empty: 'Nenhum campeão encontrado',
    enemies: 'Equipe inimiga',
    estimated: 'Estimado 01:30',
    filter: 'Filtrar campeões por posição',
    find: 'Encontrar partida',
    finding: 'Encontrando partida',
    found: 'Partida encontrada',
    hide: 'Ocultar equipes',
    invite: 'Convidar um amigo',
    lanes: {
      All: 'Todas',
      Bot: 'Inferior',
      Bottom: 'Inferior',
      Jungle: 'Selva',
      Mid: 'Meio',
      Support: 'Suporte',
      Top: 'Topo',
    },
    lock: 'Confirmar',
    locked: 'Confirmado',
    map: 'Summoner’s Rift',
    mode: '• S.R • Ranqueada Solo/Duo',
    open: 'Grupo aberto',
    partyChat: 'Chat do grupo',
    pick: 'Escolha seu campeão',
    preview: 'Prévia do Loom no celular',
    primary: 'Rota primária',
    queued: 'Na fila',
    quit: 'Sair',
    ranked: 'Ranqueada Solo/Duo',
    search: 'Buscar',
    searchLabel: 'Buscar campeões',
    secondary: 'Rota secundária',
    show: 'Mostrar equipes',
  },
  meta: {
    description:
      'Aceite partidas, escolha campeões e converse com seu grupo pelo celular. O Sho’ma é gratuito, código aberto e criptografado de ponta a ponta.',
    image: 'Prévia do Conduit para desktop e do app Loom do Sho’ma — O cliente do League, sem amarras.',
    title: 'Sho’ma — Controle o cliente do League of Legends pelo celular',
  },
  walkthrough: {
    chapters: [
      {
        detail: 'Escolha um modo, convide amigos e defina sua rota primária e secundária.',
        kicker: '01 · Saguão',
        title: 'Monte seu grupo direto do sofá',
      },
      {
        detail: 'Inicie a busca pelo celular e acompanhe o tempo de fila ao vivo.',
        kicker: '02 · Fila',
        title: 'Fique livre enquanto a fila roda',
      },
      {
        detail: 'Receba um alerta com som ou vibração no celular assim que a partida estiver pronta.',
        kicker: '03 · Confirmação',
        title: 'Aceite a partida com um toque',
      },
      {
        detail: 'Bana e escolha campeões, troque runas, feitiços e skins ou pegue um campeão do banco do ARAM.',
        kicker: '04 · Seleção de Campeões',
        title: 'Confirme antes de voltar para o PC',
      },
    ],
    eyebrow: 'Cada momento pré-jogo',
    label: 'Etapas do guia',
    title: 'Do convite no saguão à confirmação do campeão.',
  },
} as const satisfies LandingMessages<'pt-BR'>
