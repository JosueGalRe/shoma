### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = Connesso
status-waiting = In attesa
tray-show = Mostra { app-name }
tray-quit = Esci
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = Codice di connessione
qr-title = Scansiona con l’app
qr-label = Codice QR per collegare il telefono
copy-code = Copia codice
copied = Copiato!
copy-failed = Non copiato
retry = Riprova
try-again = Riprova.
close = Chiudi
cancel = Annulla

## Settings. Language names appear in the current interface language.

settings = Impostazioni
language = Lingua
language-en = Inglese
language-es = Spagnolo
language-pt-BR = Portoghese (Brasile)
language-fr = Francese
language-de = Tedesco
language-it = Italiano
language-pl = Polacco
language-tr = Turco
language-ko = Coreano
language-ja = Giapponese
language-zh-TW = Cinese tradizionale
language-ru = Russo
autostart = Avvia Conduit con il sistema
autostart-unreadable = Impossibile leggere questa impostazione.
autostart-failed = Impossibile modificare questa impostazione.
settings-version = Conduit { $version }
project-link = GitHub
check-update = Controlla aggiornamenti
checking-update = Controllo…
up-to-date = Hai già l’ultima versione.
update-available = Versione { $version } disponibile.
update-failed = Impossibile controllare.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = Aggiornamento disponibile
downloading-title = Download dell’aggiornamento
installing-title = Installazione dell’aggiornamento
update-failed-title = Impossibile aggiornare
update-version = Sho’ma Conduit { $version }
released = Rilasciata il { $date }
installed = Hai installato la versione { $version }.
restart-needed = Per aggiornarsi, Conduit dovrà riavviarsi.
restarts-by-itself = Conduit si riavvierà al termine.
release-notes = Novità di questa versione
percent = { $percent }%
later = Più tardi
install-now = Installa ora
update-not-installed = Conduit non è in esecuzione dalla sua app.
update-open-app = Aprilo da Applicazioni.
update-gone = Questa versione non è più disponibile.
update-next = Conduit proporrà la prossima.
install-failed = Impossibile installare.
download-failed = Impossibile scaricare.

## System notifications and the request to authorize a phone

notify-connected = Connesso a League. Fai clic qui per le istruzioni su come controllare il client di League dal telefono.
notify-request-title = Sho'ma - Connessione dispositivo
notify-request = Il dispositivo "{ $device }" ({ $browser }) vuole connettersi.
approval-title = Richiesta di connessione
approval-from = { $browser } su { $device }
unknown-browser = Browser sconosciuto
# Used mid-sentence in approval-from.
approval-unknown-device = dispositivo sconosciuto
approval-grants = Potrà controllare LoL senza chiedere di nuovo.
approval-warning = Autorizza solo se hai avviato tu la connessione.
reject = Rifiuta
authorize = Autorizza

## Linked devices. $tag distinguishes identical names, for example #2.

devices = Dispositivi collegati
devices-note = Possono riconnettersi senza chiedere il permesso.
devices-none = Nessun dispositivo autorizzato.
devices-link = Collegane uno con il codice o il QR.
devices-unreadable = Impossibile leggere i dispositivi.
device-name = { $device } · { $browser }
unknown-device = Dispositivo sconosciuto
unknown-date = Data sconosciuta
authorized = Autorizzato il { $date }, { $time }
authorized-tagged = { $date } · { $tag }
revoke = Revoca
# Accessible labels for the revoke button in a row.
revoke-device = Revoca { $device }
revoke-device-tagged = Revoca { $device } · { $tag }
revoke-title = Revocare l’accesso?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = Tutte le sessioni su questo dispositivo verranno chiuse.
revoke-permission = Avrà bisogno della tua autorizzazione per riconnettersi.
revoke-failed = Impossibile revocare l’accesso.

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $day } { $month } { $year }
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = gen
month-2 = feb
month-3 = mar
month-4 = apr
month-5 = mag
month-6 = giu
month-7 = lug
month-8 = ago
month-9 = set
month-10 = ott
month-11 = nov
month-12 = dic

## Compact connection indicators at the bottom of the window

relay-good = Relay connesso
relay-pending = Connessione relay
relay-off = Relay in pausa
relay-failed = Relay offline
lcu-good = LoL connesso
lcu-pending = Connessione LoL
lcu-off = LoL chiuso
lcu-failed = LoL offline

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = Apri League of Legends
client-closed-detail = Conduit si connetterà appena rileverà il client.
preparing = Preparazione della connessione
preparing-detail = Il codice e il QR appariranno una volta connesso.
reconnecting = Riconnessione al server
reconnecting-detail = Tentativo { $attempt }. I tuoi dispositivi restano collegati.
relay-unreachable = Impossibile raggiungere il server
relay-unreachable-detail = Controlla la connessione. Conduit riproverà.
registration-failed = Impossibile ottenere un codice
registration-failed-detail = Il server ha rifiutato la registrazione. Riprova.
server-error = Qualcosa è andato storto
server-error-detail = Impossibile preparare la connessione. Riprova.
lcu-unavailable = Impossibile connettersi a LoL
lcu-unavailable-detail = Il client è aperto ma non risponde.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = Informazioni su { $name }
menu-services = Servizi
menu-hide = Nascondi { $name }
menu-hide-others = Nascondi altre
menu-quit = Esci da { $name }
menu-file = Archivio
menu-close = Chiudi finestra
menu-edit = Composizione
menu-undo = Annulla
menu-redo = Ripristina
menu-cut = Taglia
menu-copy = Copia
menu-paste = Incolla
menu-select-all = Seleziona tutto
menu-view = Vista
menu-fullscreen = Attiva/disattiva modalità a tutto schermo
menu-window = Finestra
menu-minimize = Contrai
menu-zoom = Ridimensiona
menu-help = Aiuto
