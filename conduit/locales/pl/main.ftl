### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = Połączono
status-waiting = Oczekiwanie
tray-show = Pokaż { app-name }
tray-quit = Zakończ
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = Kod połączenia
qr-title = Zeskanuj w aplikacji
qr-label = Kod QR do połączenia telefonu
copy-code = Kopiuj kod
copied = Skopiowano!
copy-failed = Nie skopiowano
retry = Ponów
try-again = Spróbuj ponownie.
close = Zamknij
cancel = Anuluj

## Settings. Language names appear in the current interface language.

settings = Ustawienia
language = Język
language-en = Angielski
language-es = Hiszpański
language-pt-BR = Portugalski (Brazylia)
language-fr = Francuski
language-de = Niemiecki
language-it = Włoski
language-pl = Polski
language-tr = Turecki
language-ko = Koreański
language-ja = Japoński
language-zh-TW = Chiński tradycyjny
language-ru = Rosyjski
autostart = Uruchamiaj Conduit razem z systemem
autostart-unreadable = Nie udało się odczytać tego ustawienia.
autostart-failed = Nie udało się zmienić tego ustawienia.
settings-version = Conduit { $version }
project-link = GitHub
check-update = Sprawdź aktualizacje
checking-update = Sprawdzanie…
up-to-date = Masz najnowszą wersję.
update-available = Dostępna jest wersja { $version }.
update-failed = Nie udało się sprawdzić.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = Dostępna aktualizacja
downloading-title = Pobieranie aktualizacji
installing-title = Instalowanie aktualizacji
update-failed-title = Nie udało się zaktualizować
update-version = Sho’ma Conduit { $version }
released = Wydano { $date }
installed = Masz zainstalowaną wersję { $version }.
restart-needed = Aktualizacja wymaga restartu Conduit.
restarts-by-itself = Conduit zrestartuje się po zakończeniu.
release-notes = Co nowego w tej wersji
percent = { $percent }%
later = Później
install-now = Zainstaluj teraz
update-not-installed = Conduit nie działa z własnej aplikacji.
update-open-app = Otwórz go z folderu Aplikacje.
update-gone = Ta wersja nie jest już dostępna.
update-next = Conduit zaproponuje kolejną wersję.
install-failed = Nie udało się zainstalować.
download-failed = Nie udało się pobrać.

## System notifications and the request to authorize a phone

notify-connected = Połączono z League. Kliknij tutaj, aby zobaczyć, jak sterować klientem League z telefonu.
notify-request-title = Sho'ma - Połączenie urządzenia
notify-request = Urządzenie „{ $device }” ({ $browser }) chce się połączyć.
approval-title = Prośba o połączenie
approval-from = { $browser } na { $device }
unknown-browser = Nieznana przeglądarka
# Used mid-sentence in approval-from.
approval-unknown-device = nieznanym urządzeniu
approval-grants = Będzie mogło sterować LoL bez ponownego pytania.
approval-warning = Autoryzuj tylko wtedy, gdy to ty rozpocząłeś połączenie.
reject = Odrzuć
authorize = Autoryzuj

## Linked devices. $tag distinguishes identical names, for example #2.

devices = Połączone urządzenia
devices-note = Mogą łączyć się ponownie bez pytania o zgodę.
devices-none = Brak autoryzowanych urządzeń.
devices-link = Połącz urządzenie za pomocą kodu lub kodu QR.
devices-unreadable = Nie udało się odczytać urządzeń.
device-name = { $device } · { $browser }
unknown-device = Nieznane urządzenie
unknown-date = Nieznana data
authorized = Autoryzowano { $date }, { $time }
authorized-tagged = { $date } · { $tag }
revoke = Cofnij
# Accessible labels for the revoke button in a row.
revoke-device = Cofnij dostęp dla { $device }
revoke-device-tagged = Cofnij dostęp dla { $device } · { $tag }
revoke-title = Cofnąć dostęp?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = Każda aktywna sesja na tym urządzeniu zostanie zamknięta.
revoke-permission = Ponowne połączenie będzie wymagać twojej zgody.
revoke-failed = Nie udało się cofnąć dostępu.

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $day } { $month } { $year }
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = sty
month-2 = lut
month-3 = mar
month-4 = kwi
month-5 = maj
month-6 = cze
month-7 = lip
month-8 = sie
month-9 = wrz
month-10 = paź
month-11 = lis
month-12 = gru

## Compact connection indicators at the bottom of the window

relay-good = Relay połączony
relay-pending = Łączenie z relay
relay-off = Relay wstrzymany
relay-failed = Relay offline
lcu-good = LoL połączony
lcu-pending = Łączenie z LoL
lcu-off = LoL zamknięty
lcu-failed = LoL offline

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = Otwórz League of Legends
client-closed-detail = Conduit połączy się po wykryciu klienta.
preparing = Przygotowywanie połączenia
preparing-detail = Kod i kod QR pojawią się po połączeniu.
reconnecting = Ponowne łączenie z serwerem
reconnecting-detail = Próba { $attempt }. Twoje urządzenia nadal są połączone.
relay-unreachable = Nie udało się połączyć z serwerem
relay-unreachable-detail = Sprawdź połączenie. Conduit spróbuje ponownie.
registration-failed = Nie udało się uzyskać kodu
registration-failed-detail = Serwer odrzucił rejestrację. Spróbuj ponownie.
server-error = Coś poszło nie tak
server-error-detail = Nie udało się przygotować połączenia. Spróbuj ponownie.
lcu-unavailable = Nie udało się połączyć z LoL
lcu-unavailable-detail = Klient jest otwarty, ale nie odpowiada.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = { $name } — informacje
menu-services = Usługi
menu-hide = Ukryj { $name }
menu-hide-others = Ukryj pozostałe
menu-quit = Zakończ { $name }
menu-file = Plik
menu-close = Zamknij okno
menu-edit = Edycja
menu-undo = Cofnij
menu-redo = Powtórz
menu-cut = Wytnij
menu-copy = Kopiuj
menu-paste = Wklej
menu-select-all = Zaznacz wszystko
menu-view = Widok
menu-fullscreen = Tryb pełnoekranowy
menu-window = Okno
menu-minimize = Minimalizuj
menu-zoom = Powiększ
menu-help = Pomoc
