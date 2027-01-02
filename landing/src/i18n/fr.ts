import { CONDUIT_VERSION, MACOS_QUARANTINE_COMMAND } from '../landing-data'

import type { LandingMessages } from './i18n-types'

export const fr = {
  architecture: {
    conduit: {
      description: 'Vous demande d’approuver chaque nouveau téléphone et transmet vos actions à l’API locale du client League.',
      label: 'Bureau · Rust natif',
    },
    eyebrow: 'Chiffrement de bout en bout',
    features: [
      {
        description: 'Créez des salons, changez de file, invitez vos amis et choisissez vos postes avant de vous installer.',
        title: 'Salon et groupe',
      },
      {
        description:
          'Lancez le matchmaking, suivez le temps d’attente en direct et acceptez la partie avec alertes sonores et vibrations.',
        title: 'File et validation',
      },
      {
        description:
          'Indiquez votre intention de choix, bannissez un champion et verrouillez votre sélection dans les files compatibles.',
        title: 'Bannissements et sélection',
      },
      {
        description:
          'Changez de page de runes, ajustez vos sorts d’invocateur et choisissez vos skins avant l’écran de chargement.',
        title: 'Runes, sorts et skins',
      },
      {
        description:
          'Demandez un échange d’ordre de choix ou de champion et prenez un champion sur le banc ARAM sans courir au bureau.',
        title: 'Échanges et banc ARAM',
      },
      {
        description:
          'Lisez le chat de groupe, acceptez les invitations de salon et voyez quels amis sont en ligne sur téléphone.',
        title: 'Social et chat de groupe',
      },
    ],
    lead: 'Seuls votre téléphone et votre ordinateur peuvent lire vos choix et le chat de groupe. Aucun port public à ouvrir sur votre ordinateur.',
    leyline: {
      description: 'Relie vos deux appareils et achemine les messages chiffrés sans connaître la clé de session.',
      label: 'Relais · WebSocket',
    },
    loom: {
      description: 'Fonctionne dans le navigateur de votre téléphone et chiffre vos actions avant de les envoyer.',
      label: 'Mobile · App web',
    },
    title: 'Les données de votre client restent entre vos appareils.',
  },
  conduit: {
    close: 'Fermer',
    code: 'Code de connexion',
    copied: 'Copié !',
    copy: 'Copier le code',
    devices: 'Appareils',
    failed: 'Non copié',
    language: 'Langue · Français',
    league: 'LoL connecté',
    linked: 'Appareils associés · Aucun appareil autorisé.',
    preview: 'Aperçu de Conduit sur ordinateur',
    qr: 'Code QR pour connecter votre téléphone',
    relay: 'Relais connecté',
    scan: 'Scannez avec l’app',
    settings: 'Paramètres',
  },
  download: {
    eyebrow: 'Prêt en 30 secondes',
    lead: 'Lancez Conduit sur l’ordinateur où tourne League. Scannez son code QR avec votre téléphone et approuvez la connexion.',
    macos: 'Télécharger pour macOS',
    qr: 'Scannez pour ouvrir l’app mobile Loom',
    securityWarning: 'Alerte de sécurité sur Windows ou macOS ?',
    source: 'Voir le code sur GitHub',
    title: 'Installez Conduit. Scannez avec Loom.',
    version: `Conduit ${CONDUIT_VERSION} · Windows 10/11 x64 et macOS Apple Silicon`,
    windows: 'Télécharger pour Windows',
  },
  faq: {
    entries: [
      {
        answer: `Conduit est une application indépendante et open source sous licence MIT. Nous ne signons pas encore les programmes d’installation avec les certificats payants pour Windows ou macOS. Le système ne peut donc pas vérifier l’identité de l’éditeur. Conduit vérifie la signature Minisign de chaque mise à jour automatique. Vous pouvez consulter le code sur GitHub ou le compiler vous-même.\n\nNe continuez que si vous faites confiance au fichier téléchargé depuis le site officiel.\nWindows (SmartScreen) : Informations complémentaires → Exécuter quand même.\nmacOS 14+ (Gatekeeper) : Essayez d’ouvrir Conduit depuis Applications, puis allez dans Réglages Système → Confidentialité et sécurité → Ouvrir quand même. Vous pouvez aussi exécuter cette commande dans Terminal :\n${MACOS_QUARANTINE_COMMAND}`,
        question: 'Pourquoi Windows ou macOS affiche-t-il une alerte de sécurité à l’installation de Conduit ?',
      },
      {
        answer:
          'Conduit utilise l’API locale du client League pour les actions d’avant-partie. Il ne lit pas la mémoire du jeu et ne contrôle pas la partie. Sho’ma est un projet indépendant non approuvé par Riot Games.',
        question: 'Comment Sho’ma interagit-il avec League of Legends ?',
      },
      {
        answer:
          'Vous vous connectez via le client League sur votre ordinateur. Loom et Conduit chiffrent les données de bout en bout. Leyline, le relais Elysia, transmet les messages chiffrés sans recevoir la clé de session.',
        question: 'Le serveur relais peut-il voir mes identifiants Riot ou mes données de jeu ?',
      },
      {
        answer:
          'Non. Ouvrez app.shoma.lol dans Safari ou Chrome. Vous pouvez ajouter Loom à votre écran d’accueil pour un accès plus rapide. Seul Conduit s’installe sur l’ordinateur.',
        question: 'Dois-je installer une application sur mon téléphone ?',
      },
      {
        answer:
          'Conduit fonctionne sur Windows (x64) et macOS (Apple Silicon). C’est une application native en Rust construite avec NSH qui réside dans votre zone de notification ou barre des menus.',
        question: 'Quelles plateformes Conduit prend-il en charge ?',
      },
      {
        answer:
          'Oui. L’application web SolidJS 2, le pont de bureau natif et le relais Elysia sont tous disponibles sur GitHub sous licence MIT.',
        question: 'Sho’ma est-il open source ?',
      },
    ],
    eyebrow: 'Questions fréquentes',
    title: 'Avant de lancer la file',
  },
  footer: {
    disclaimer:
      'Sho’ma n’est pas approuvé par Riot Games et ne reflète pas le point de vue ni les opinions de Riot Games ou de toute personne officiellement impliquée dans la production ou la gestion des propriétés de Riot Games. League of Legends et Riot Games sont des marques commerciales ou des marques déposées de Riot Games, Inc.',
    loom: 'App web Loom',
    releases: 'Versions',
    resources: 'Ressources',
  },
  header: {
    download: 'Télécharger',
    faq: 'FAQ',
    'how-it-works': 'Fonctionnement',
    language: 'Langue',
    open: 'Ouvrir Loom',
    primary: 'Navigation principale',
    security: 'Sécurité',
  },
  hero: {
    download: 'Télécharger Conduit',
    hints: {
      'champ-select': 'Choisissez un champion et appuyez sur « Verrouiller ».',
      lobby: 'Appuyez sur « Trouver une partie » pour refaire un essai.',
      'match-found': 'Appuyez sur « Accepter » sur le téléphone pour passer à la sélection des champions.',
      queue: 'Appuyez sur « Quitter » pour revenir au salon.',
    },
    lead: 'Acceptez les parties trouvées, choisissez et bannissez vos champions, changez de runes et discutez avec votre groupe depuis votre téléphone. Sho’ma vous connecte au client League de votre ordinateur.',
    open: 'Ouvrir Loom sur téléphone',
    preview: 'Aperçu interactif',
    security: 'Chiffrement de bout en bout · MIT',
    title: 'Le client League, sans fil à la patte.',
    version: `Conduit ${CONDUIT_VERSION} · Windows et macOS`,
  },
  locale: 'fr',
  loom: {
    accept: 'Accepter',
    allies: 'Votre équipe',
    back: 'Retour au salon',
    cancel: 'Annuler l’invitation',
    champions: 'Champions',
    chat: ['Prêt à lancer ?', 'Prêt !'],
    clear: 'Effacer la recherche',
    closed: 'Groupe fermé',
    confirmed: 'Champion verrouillé',
    decline: 'Refuser',
    empty: 'Aucun champion trouvé',
    enemies: 'Équipe ennemie',
    estimated: 'Estimé : 01:30',
    filter: 'Filtrer les champions par poste',
    find: 'Trouver une partie',
    finding: 'Recherche de partie',
    found: 'Partie trouvée',
    hide: 'Masquer les équipes',
    invite: 'Inviter un ami',
    lanes: {
      All: 'Tous',
      Bot: 'Bas',
      Bottom: 'Bas',
      Jungle: 'Jungle',
      Mid: 'Milieu',
      Support: 'Support',
      Top: 'Haut',
    },
    lock: 'Verrouiller',
    locked: 'Verrouillé',
    map: 'Faille de l’invocateur',
    mode: '• F.I • Classé Solo/Duo',
    open: 'Groupe ouvert',
    partyChat: 'Chat de groupe',
    pick: 'Choisissez votre champion',
    preview: 'Aperçu mobile de Loom',
    primary: 'Poste principal',
    queued: 'En file',
    quit: 'Quitter',
    ranked: 'Classé Solo/Duo',
    search: 'Rechercher',
    searchLabel: 'Rechercher un champion',
    secondary: 'Poste secondaire',
    show: 'Afficher les équipes',
  },
  meta: {
    description:
      'Acceptez vos parties, choisissez vos champions et discutez avec votre groupe depuis votre téléphone. Sho’ma est gratuit, open source et chiffré de bout en bout.',
    image: 'Aperçu du pont de bureau Sho’ma Conduit et de l’app mobile Loom — Le client League, sans fil à la patte.',
    title: 'Sho’ma — Contrôlez le client League of Legends depuis votre téléphone',
  },
  walkthrough: {
    chapters: [
      {
        detail: 'Choisissez un mode, invitez vos amis et définissez vos postes principal et secondaire.',
        kicker: '01 · Salon',
        title: 'Formez votre groupe depuis le canapé',
      },
      {
        detail: 'Lancez la recherche depuis votre téléphone et suivez le chrono en direct.',
        kicker: '02 · File',
        title: 'Éloignez-vous pendant le matchmaking',
      },
      {
        detail: 'Recevez un son ou une vibration sur votre téléphone dès qu’une partie est prête.',
        kicker: '03 · Validation',
        title: 'Acceptez d’un seul geste',
      },
      {
        detail: 'Bannissez et choisissez des champions, changez vos runes, sorts et skins, ou piochez sur le banc ARAM.',
        kicker: '04 · Sélection des champions',
        title: 'Verrouillez avant de revenir au PC',
      },
    ],
    eyebrow: 'Chaque instant d’avant-partie',
    label: 'Étapes de la visite',
    title: 'De l’invitation en salon jusqu’au verrouillage.',
  },
} as const satisfies LandingMessages<'fr'>
