import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const es = {
  architecture: {
    conduit: {
      description: 'Te pide autorización para cada teléfono nuevo y envía tus acciones a la API local del cliente de League.',
      label: 'Escritorio · Rust nativo',
    },
    eyebrow: 'Cifrado de extremo a extremo',
    features: [
      {
        description: 'Crea salas, cambia de cola, invita a tus amigos y elige tus posiciones antes de sentarte a jugar.',
        title: 'Sala y grupo',
      },
      {
        description: 'Busca partida, consulta el tiempo en cola y acepta cuando tu teléfono suene o vibre.',
        title: 'Cola y confirmación',
      },
      {
        description: 'Indica con quién quieres jugar, bloquea a un campeón y fija el tuyo en las colas que lo permitan.',
        title: 'Bloqueo y selección',
      },
      {
        description:
          'Cambia de página de runas, ajusta tus hechizos de invocador y elige un aspecto antes de la pantalla de carga.',
        title: 'Runas, hechizos y aspectos',
      },
      {
        description:
          'Pide cambiar el turno o el campeón con un aliado y elige campeones de la banca en ARAM sin correr al escritorio.',
        title: 'Intercambios y banca de ARAM',
      },
      {
        description: 'Lee el chat del grupo, acepta invitaciones a la sala y mira quién está en línea desde tu teléfono.',
        title: 'Amigos y chat del grupo',
      },
    ],
    lead: 'Solo tu teléfono y tu computadora pueden leer tus selecciones y el chat del grupo. No necesitas abrir puertos públicos en tu computadora.',
    leyline: {
      description: 'Conecta tus dispositivos y transmite los mensajes cifrados sin recibir la clave de sesión.',
      label: 'Relay · WebSocket',
    },
    loom: {
      description: 'Se abre en el navegador de tu teléfono y cifra tus acciones antes de enviarlas.',
      label: 'Teléfono · App web',
    },
    title: 'Los datos del cliente quedan entre tus dispositivos.',
  },
  conduit: {
    close: 'Cerrar',
    code: 'Código de conexión',
    copied: '¡Copiado!',
    copy: 'Copiar código',
    devices: 'Dispositivos',
    failed: 'No se copió',
    language: 'Idioma · Español',
    league: 'LoL conectado',
    linked: 'Dispositivos vinculados · No hay dispositivos autorizados.',
    preview: 'Vista previa de Conduit en el escritorio',
    qr: 'Código QR para conectar tu teléfono',
    relay: 'Relay conectado',
    scan: 'Escanea con la app',
    settings: 'Ajustes',
  },
  download: {
    eyebrow: 'Todo listo en 30 segundos',
    lead: 'Abre Conduit en la computadora donde juegas League. Escanea el código QR con tu teléfono y autoriza la conexión.',
    macos: 'Descargar para macOS',
    qr: 'Escanea para abrir Loom en tu teléfono',
    securityWarning: '¿Alerta de seguridad en Windows o macOS?',
    source: 'Ver código en GitHub',
    title: 'Instala Conduit. Escanea con Loom.',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 y macOS Apple Silicon`,
    windows: 'Descargar para Windows',
  },
  faq: {
    entries: [
      {
        answer: `Conduit es una app independiente de código abierto (licencia MIT). Aún no firmamos los instaladores con certificados de pago para Windows o macOS, así que el sistema no puede verificar quién los publica. Conduit verifica la firma de Minisign de cada actualización automática. Puedes revisar el código en GitHub o compilarlo por tu cuenta.\n\nContinúa solo si confías en la descarga oficial.\nWindows (SmartScreen): Más información → Ejecutar de todas formas.\nmacOS 14+ (Gatekeeper): Intenta abrir Conduit desde Aplicaciones y ve a Configuración del Sistema → Privacidad y seguridad → Abrir de todos modos. También puedes ejecutar este comando en Terminal:\n${MACOS_QUARANTINE_COMMAND}`,
        question: '¿Por qué aparece una alerta de seguridad al instalar Conduit en Windows o macOS?',
      },
      {
        answer:
          'Conduit usa la API local del cliente de League para las acciones previas a la partida. No lee la memoria del juego ni controla lo que ocurre en la partida. Sho’ma es un proyecto independiente sin el respaldo de Riot Games.',
        question: '¿Cómo funciona Sho’ma con League of Legends?',
      },
      {
        answer:
          'Inicias sesión en el cliente de League de tu computadora. Loom y Conduit cifran los datos de extremo a extremo. Leyline, el relay basado en Elysia, transmite los mensajes cifrados sin recibir la clave de sesión.',
        question: '¿Puede el relay ver mis credenciales de Riot o los datos del juego?',
      },
      {
        answer:
          'No. Abre app.shoma.lol en Safari o Chrome. Puedes añadir Loom a la pantalla de inicio para acceder más rápido. Solo tienes que instalar Conduit en la computadora.',
        question: '¿Tengo que instalar una app en el teléfono?',
      },
      {
        answer:
          'Conduit funciona en Windows (x64) y macOS (Apple Silicon). Es una app nativa escrita en Rust con NSH y se encuentra en la bandeja del sistema o en la barra de menús.',
        question: '¿En qué plataformas funciona Conduit?',
      },
      {
        answer:
          'Sí. La app web en SolidJS 2, la aplicación de escritorio nativa y el relay en Elysia están disponibles en GitHub bajo la licencia MIT.',
        question: '¿Sho’ma es de código abierto?',
      },
    ],
    eyebrow: 'Preguntas frecuentes',
    title: 'Antes de entrar en cola',
  },
  footer: {
    disclaimer:
      'Riot Games no apoya ni patrocina este proyecto. Sho’ma no refleja los puntos de vista ni las opiniones de Riot Games ni de quienes participan oficialmente en la producción o gestión de sus propiedades. League of Legends y Riot Games son marcas comerciales o marcas registradas de Riot Games, Inc.',
    loom: 'App web de Loom',
    releases: 'Versiones',
    resources: 'Recursos',
  },
  header: {
    download: 'Descargar',
    faq: 'Preguntas',
    'how-it-works': 'Cómo funciona',
    language: 'Idioma',
    open: 'Abrir Loom',
    primary: 'Navegación principal',
    security: 'Seguridad',
  },
  hero: {
    download: 'Descargar Conduit',
    hints: {
      'champ-select': 'Elige un campeón y toca «Fijar».',
      lobby: 'Toca «Buscar partida» para volver a probar.',
      'match-found': 'Toca «Aceptar» en el teléfono para pasar a la selección de campeón.',
      queue: 'Toca «Salir» para volver a la sala.',
    },
    lead: 'Acepta partidas, elige y bloquea campeones, cambia tus runas y chatea con tu grupo desde el teléfono. Sho’ma te conecta al cliente de League de tu computadora.',
    open: 'Abrir Loom en el teléfono',
    preview: 'Vista interactiva',
    security: 'Cifrado de extremo a extremo · MIT',
    title: 'El cliente de League en tu bolsillo.',
    version: `Conduit ${CONDUIT_VERSION} · Windows y macOS`,
  },
  locale: 'es',
  loom: {
    accept: 'Aceptar',
    allies: 'Tu equipo',
    back: 'Volver a la sala',
    cancel: 'Cancelar invitación',
    champions: 'Campeones',
    chat: ['¿Buscamos partida?', '¡Vamos!'],
    clear: 'Borrar búsqueda',
    closed: 'Grupo cerrado',
    confirmed: 'Campeón fijado',
    decline: 'Rechazar',
    empty: 'No se encontraron campeones',
    enemies: 'Equipo enemigo',
    estimated: 'Tiempo estimado: 01:30',
    filter: 'Filtrar campeones por posición',
    find: 'Buscar partida',
    finding: 'Buscando partida',
    found: '¡Partida encontrada!',
    hide: 'Ocultar equipos',
    invite: 'Invitar a un amigo',
    lanes: {
      All: 'Todas',
      Bot: 'Inferior',
      Bottom: 'Inferior',
      Jungle: 'Jungla',
      Mid: 'Medio',
      Support: 'Apoyo',
      Top: 'Superior',
    },
    lock: 'Fijar',
    locked: 'Fijado',
    map: 'Grieta del Invocador',
    mode: 'Clasificatoria Solo/Dúo',
    open: 'Grupo abierto',
    partyChat: 'Chat del grupo',
    pick: 'Elige a tu campeón',
    preview: 'Vista previa de Loom en el teléfono',
    primary: 'Posición principal',
    queued: 'En cola',
    quit: 'Salir',
    ranked: 'Clasificatoria Solo/Dúo',
    search: 'Buscar',
    searchLabel: 'Buscar campeones',
    secondary: 'Posición secundaria',
    show: 'Mostrar equipos',
  },
  meta: {
    description:
      'Acepta partidas, elige campeones y chatea con tu grupo desde el teléfono. Sho’ma es gratis, de código abierto y con cifrado de extremo a extremo.',
    image: 'Vista previa de Conduit y Loom de Sho’ma — El cliente de League en tu bolsillo.',
    title: 'Sho’ma — Controla el cliente de League of Legends desde tu teléfono',
  },
  walkthrough: {
    chapters: [
      {
        detail: 'Elige el modo, invita a tus amigos y define tus posiciones principal y secundaria.',
        kicker: '01 · Sala',
        title: 'Arma tu grupo desde el sofá',
      },
      {
        detail: 'Busca partida desde el teléfono y mira cuánto tiempo llevas en cola.',
        kicker: '02 · Cola',
        title: 'Aprovecha la espera',
      },
      {
        detail: 'Tu teléfono suena o vibra en cuanto encuentra partida.',
        kicker: '03 · Confirmación',
        title: 'Acepta con un toque',
      },
      {
        detail: 'Bloquea y elige campeones, cambia runas, hechizos y aspectos o elige un campeón de la banca en ARAM.',
        kicker: '04 · Selección de campeón',
        title: 'Fija tu campeón antes de volver',
      },
    ],
    eyebrow: 'Antes de la partida',
    label: 'Pasos del recorrido',
    title: 'De la invitación a la selección de campeón.',
  },
} as const satisfies LandingMessages<'es'>
