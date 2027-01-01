### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = Connecté
status-waiting = En attente
tray-show = Afficher { app-name }
tray-quit = Quitter
tray-tooltip-code = { app-name } - { status-connected } : { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = Code de connexion
qr-title = Scannez avec l’app
qr-label = Code QR pour connecter votre téléphone
copy-code = Copier le code
copied = Copié !
copy-failed = Non copié
retry = Réessayer
try-again = Réessayez.
close = Fermer
cancel = Annuler

## Settings. Language names appear in the current interface language.

settings = Paramètres
language = Langue
language-en = Anglais
language-es = Espagnol
language-pt-BR = Portugais (Brésil)
language-fr = Français
language-de = Allemand
language-it = Italien
language-pl = Polonais
language-tr = Turc
language-ko = Coréen
language-ja = Japonais
language-zh-TW = Chinois traditionnel
language-ru = Russe
autostart = Lancer Conduit au démarrage du système
autostart-unreadable = Impossible de lire ce paramètre.
autostart-failed = Impossible de modifier ce paramètre.
settings-version = Conduit { $version }
project-link = GitHub
check-update = Rechercher des mises à jour
checking-update = Vérification…
up-to-date = Vous êtes à jour.
update-available = Version { $version } disponible.
update-failed = Impossible de vérifier.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = Mise à jour disponible
downloading-title = Téléchargement de la mise à jour
installing-title = Installation de la mise à jour
update-failed-title = Échec de la mise à jour
update-version = Sho’ma Conduit { $version }
released = Publiée le { $date }
installed = Vous avez la version { $version } installée.
restart-needed = Pour mettre à jour, Conduit devra redémarrer.
restarts-by-itself = Conduit redémarrera une fois terminé.
release-notes = Nouveautés de cette version
# Keep the non-breaking space before the percent sign.
percent = { $percent } %
later = Plus tard
install-now = Installer maintenant
update-not-installed = Conduit ne tourne pas depuis son app.
update-open-app = Ouvrez-le depuis Applications.
update-gone = Cette version n’est plus disponible.
update-next = Conduit proposera la suivante.
install-failed = L’installation a échoué.
download-failed = Le téléchargement a échoué.

## System notifications and the request to authorize a phone

notify-connected = Connecté à League. Cliquez ici pour savoir comment contrôler votre client League depuis votre téléphone.
notify-request-title = Sho'ma - Connexion d’un appareil
notify-request = L’appareil « { $device } » ({ $browser }) souhaite se connecter.
approval-title = Demande de connexion
approval-from = { $browser } sur { $device }
unknown-browser = Navigateur inconnu
# Used mid-sentence in approval-from.
approval-unknown-device = appareil inconnu
approval-grants = Il pourra contrôler LoL sans redemander l’autorisation.
approval-warning = Autorisez uniquement si vous avez lancé la connexion.
reject = Refuser
authorize = Autoriser

## Linked devices. $tag distinguishes identical names, for example #2.

devices = Appareils associés
devices-note = Ils peuvent se reconnecter sans demander l’autorisation.
devices-none = Aucun appareil autorisé.
devices-link = Associez-en un avec le code ou le QR.
devices-unreadable = Impossible de lire les appareils.
device-name = { $device } · { $browser }
unknown-device = Appareil inconnu
unknown-date = Date inconnue
authorized = Autorisé le { $date } à { $time }
authorized-tagged = { $date } · { $tag }
revoke = Révoquer
# Accessible labels for the revoke button in a row.
revoke-device = Révoquer { $device }
revoke-device-tagged = Révoquer { $device } · { $tag }
revoke-title = Révoquer l’accès ?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = Toute session sur cet appareil sera fermée.
revoke-permission = Il devra obtenir votre autorisation pour se reconnecter.
revoke-failed = Impossible de révoquer l’accès.

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $day } { $month } { $year }
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = janv.
month-2 = févr.
month-3 = mars
month-4 = avr.
month-5 = mai
month-6 = juin
month-7 = juil.
month-8 = août
month-9 = sept.
month-10 = oct.
month-11 = nov.
month-12 = déc.

## Compact connection indicators at the bottom of the window

relay-good = Relais connecté
relay-pending = Connexion relais
relay-off = Relais en attente
relay-failed = Relais hors ligne
lcu-good = LoL connecté
lcu-pending = Connexion à LoL
lcu-off = LoL fermé
lcu-failed = LoL hors ligne

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = Ouvrez League of Legends
client-closed-detail = Conduit se connectera dès qu’il détectera le client.
preparing = Préparation de la connexion
preparing-detail = Le code et le QR s’afficheront une fois connecté.
reconnecting = Reconnexion au serveur
reconnecting-detail = Tentative { $attempt }. Vos appareils restent associés.
relay-unreachable = Impossible de joindre le serveur
relay-unreachable-detail = Vérifiez votre connexion. Conduit va réessayer.
registration-failed = Impossible d’obtenir un code
registration-failed-detail = Le serveur a refusé l’enregistrement. Réessayez.
server-error = Une erreur est survenue
server-error-detail = Impossible de préparer la connexion. Réessayez.
lcu-unavailable = Impossible de se connecter à LoL
lcu-unavailable-detail = Le client est ouvert mais ne répond pas.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = À propos de { $name }
menu-services = Services
menu-hide = Masquer { $name }
menu-hide-others = Masquer les autres
menu-quit = Quitter { $name }
menu-file = Fichier
menu-close = Fermer la fenêtre
menu-edit = Édition
menu-undo = Annuler
menu-redo = Rétablir
menu-cut = Couper
menu-copy = Copier
menu-paste = Coller
menu-select-all = Tout sélectionner
menu-view = Présentation
menu-fullscreen = Activer le mode plein écran
menu-window = Fenêtre
menu-minimize = Réduire
menu-zoom = Réduire/agrandir
menu-help = Aide
