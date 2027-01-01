### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = Verbunden
status-waiting = Warten
tray-show = { app-name } anzeigen
tray-quit = Beenden
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = Verbindungscode
qr-title = Mit der App scannen
qr-label = QR-Code zum Verbinden deines Smartphones
copy-code = Code kopieren
copied = Kopiert!
copy-failed = Nicht kopiert
retry = Erneut versuchen
try-again = Versuche es erneut.
close = Schließen
cancel = Abbrechen

## Settings. Language names appear in the current interface language.

settings = Einstellungen
language = Sprache
language-en = Englisch
language-es = Spanisch
language-pt-BR = Portugiesisch (Brasilien)
language-fr = Französisch
language-de = Deutsch
language-it = Italienisch
language-pl = Polnisch
language-tr = Türkisch
language-ko = Koreanisch
language-ja = Japanisch
language-zh-TW = Chinesisch (Traditionell)
language-ru = Russisch
autostart = Conduit beim Systemstart ausführen
autostart-unreadable = Diese Einstellung konnte nicht gelesen werden.
autostart-failed = Diese Einstellung konnte nicht geändert werden.
settings-version = Conduit { $version }
project-link = GitHub
check-update = Nach Updates suchen
checking-update = Wird gesucht…
up-to-date = Du bist auf dem neuesten Stand.
update-available = Version { $version } verfügbar.
update-failed = Suche fehlgeschlagen.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = Update verfügbar
downloading-title = Update wird heruntergeladen
installing-title = Update wird installiert
update-failed-title = Update fehlgeschlagen
update-version = Sho’ma Conduit { $version }
released = Veröffentlicht am { $date }
installed = Du hast Version { $version } installiert.
restart-needed = Zum Aktualisieren startet Conduit neu.
restarts-by-itself = Conduit startet danach automatisch neu.
release-notes = Neu in dieser Version
# Keep the non-breaking space before the percent sign.
percent = { $percent } %
later = Später
install-now = Jetzt installieren
update-not-installed = Conduit läuft nicht aus seiner App.
update-open-app = Öffne es aus dem Ordner „Programme“.
update-gone = Diese Version ist nicht mehr verfügbar.
update-next = Conduit bietet die nächste Version an.
install-failed = Die Installation ist fehlgeschlagen.
download-failed = Der Download ist fehlgeschlagen.

## System notifications and the request to authorize a phone

notify-connected = Mit League verbunden. Klicke hier, um zu erfahren, wie du deinen League-Client vom Smartphone aus steuerst.
notify-request-title = Sho'ma - Geräteverbindung
notify-request = Das Gerät „{ $device }“ ({ $browser }) möchte eine Verbindung herstellen.
approval-title = Verbindungsanfrage
approval-from = { $browser } auf { $device }
unknown-browser = Unbekannter Browser
# Used mid-sentence in approval-from.
approval-unknown-device = unbekanntem Gerät
approval-grants = Es kann LoL steuern, ohne erneut zu fragen.
approval-warning = Autorisiere nur, wenn du die Verbindung selbst gestartet hast.
reject = Ablehnen
authorize = Autorisieren

## Linked devices. $tag distinguishes identical names, for example #2.

devices = Verknüpfte Geräte
devices-note = Sie können sich ohne erneute Erlaubnis wieder verbinden.
devices-none = Keine autorisierten Geräte.
devices-link = Verknüpfe eins per Code oder QR-Code.
devices-unreadable = Die Geräte konnten nicht gelesen werden.
device-name = { $device } · { $browser }
unknown-device = Unbekanntes Gerät
unknown-date = Unbekanntes Datum
authorized = Autorisiert am { $date }, { $time }
authorized-tagged = { $date } · { $tag }
revoke = Entziehen
# Accessible labels for the revoke button in a row.
revoke-device = Zugriff für { $device } entziehen
revoke-device-tagged = Zugriff für { $device } · { $tag } entziehen
revoke-title = Zugriff entziehen?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = Jede Sitzung auf diesem Gerät wird beendet.
revoke-permission = Zum erneuten Verbinden ist deine Erlaubnis erforderlich.
revoke-failed = Zugriff konnte nicht entzogen werden.

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $day }. { $month } { $year }
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = Jan.
month-2 = Feb.
month-3 = März
month-4 = Apr.
month-5 = Mai
month-6 = Juni
month-7 = Juli
month-8 = Aug.
month-9 = Sept.
month-10 = Okt.
month-11 = Nov.
month-12 = Dez.

## Compact connection indicators at the bottom of the window

relay-good = Relay verbunden
relay-pending = Relay verbindet
relay-off = Relay pausiert
relay-failed = Relay offline
lcu-good = LoL verbunden
lcu-pending = LoL verbindet
lcu-off = LoL geschlossen
lcu-failed = LoL offline

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = League of Legends öffnen
client-closed-detail = Conduit verbindet sich, sobald der Client erkannt wird.
preparing = Verbindung wird vorbereitet
preparing-detail = Code und QR-Code erscheinen nach dem Verbinden.
reconnecting = Verbindung zum Server wird wiederhergestellt
reconnecting-detail = Versuch { $attempt }. Deine Geräte bleiben verknüpft.
relay-unreachable = Server nicht erreichbar
relay-unreachable-detail = Prüfe deine Verbindung. Conduit versucht es erneut.
registration-failed = Code konnte nicht abgerufen werden
registration-failed-detail = Der Server hat die Registrierung abgelehnt. Versuche es erneut.
server-error = Etwas ist schiefgelaufen
server-error-detail = Die Verbindung konnte nicht vorbereitet werden. Versuche es erneut.
lcu-unavailable = Verbindung zu LoL fehlgeschlagen
lcu-unavailable-detail = Der Client ist geöffnet, antwortet aber nicht.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = Über { $name }
menu-services = Dienste
menu-hide = { $name } ausblenden
menu-hide-others = Andere ausblenden
menu-quit = { $name } beenden
menu-file = Ablage
menu-close = Fenster schließen
menu-edit = Bearbeiten
menu-undo = Widerrufen
menu-redo = Wiederholen
menu-cut = Ausschneiden
menu-copy = Kopieren
menu-paste = Einsetzen
menu-select-all = Alles auswählen
menu-view = Darstellung
menu-fullscreen = Vollbild ein/aus
menu-window = Fenster
menu-minimize = Im Dock ablegen
menu-zoom = Zoomen
menu-help = Hilfe
