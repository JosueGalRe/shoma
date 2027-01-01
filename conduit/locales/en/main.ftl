### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = Connected
status-waiting = Waiting
tray-show = Show { app-name }
tray-quit = Quit
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = Connection code
qr-title = Scan with the app
qr-label = QR code to connect your phone
copy-code = Copy code
copied = Copied!
copy-failed = Not copied
retry = Retry
try-again = Try again.
close = Close
cancel = Cancel

## Settings. Language names appear in the current interface language.

settings = Settings
language = Language
language-en = English
language-es = Spanish
language-pt-BR = Portuguese (Brazil)
language-fr = French
language-de = German
language-it = Italian
language-pl = Polish
language-tr = Turkish
language-ko = Korean
language-ja = Japanese
language-zh-TW = Chinese (Traditional)
language-ru = Russian
autostart = Start Conduit with the system
autostart-unreadable = Couldn’t read this setting.
autostart-failed = Couldn’t change this setting.
settings-version = Conduit { $version }
project-link = GitHub
check-update = Check for updates
checking-update = Checking…
up-to-date = You’re up to date.
update-available = Version { $version } available.
update-failed = Couldn’t check.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = Update available
downloading-title = Downloading the update
installing-title = Installing the update
update-failed-title = Couldn’t update
update-version = Sho’ma Conduit { $version }
released = Released on { $date }
installed = You have version { $version } installed.
restart-needed = To update, Conduit will have to restart.
restarts-by-itself = Conduit will restart when it’s done.
release-notes = What’s new in this version
percent = { $percent }%
later = Later
install-now = Install now
update-not-installed = Conduit isn’t running from its app.
update-open-app = Open it from Applications.
update-gone = This version is no longer available.
update-next = Conduit will offer the next one.
install-failed = It couldn’t be installed.
download-failed = It couldn’t be downloaded.

## System notifications and the request to authorize a phone

notify-connected = Connected to League. Click here for instructions on how to control your League client from your phone.
notify-request-title = Sho'ma - Device Connection
notify-request = Device '{ $device }' ({ $browser }) wants to connect.
approval-title = Connection request
approval-from = { $browser } on { $device }
unknown-browser = Unknown browser
# Used mid-sentence in approval-from.
approval-unknown-device = unknown device
approval-grants = It can control LoL without asking again.
approval-warning = Authorize only if you started the connection.
reject = Reject
authorize = Authorize

## Linked devices. $tag distinguishes identical names, for example #2.

devices = Linked devices
devices-note = They can reconnect without asking for permission.
devices-none = No authorized devices.
devices-link = Link one with the code or the QR.
devices-unreadable = Couldn’t read the devices.
device-name = { $device } · { $browser }
unknown-device = Unknown device
unknown-date = Unknown date
authorized = Authorized on { $date }, { $time }
authorized-tagged = { $date } · { $tag }
revoke = Revoke
# Accessible labels for the revoke button in a row.
revoke-device = Revoke { $device }
revoke-device-tagged = Revoke { $device } · { $tag }
revoke-title = Revoke access?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = Any session on this device will close.
revoke-permission = It will need your permission to reconnect.
revoke-failed = Couldn’t revoke access.

## Short local dates for releases and device authorizations. Hours use a 12-hour clock.

date = { $month } { $day }, { $year }
time-am = { $hour }:{ $minute } AM
time-pm = { $hour }:{ $minute } PM
month-1 = Jan
month-2 = Feb
month-3 = Mar
month-4 = Apr
month-5 = May
month-6 = Jun
month-7 = Jul
month-8 = Aug
month-9 = Sep
month-10 = Oct
month-11 = Nov
month-12 = Dec

## Compact connection indicators at the bottom of the window

relay-good = Relay connected
relay-pending = Connecting relay
relay-off = Relay on hold
relay-failed = Relay offline
lcu-good = LoL connected
lcu-pending = Connecting LoL
lcu-off = LoL closed
lcu-failed = LoL offline

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = Open League of Legends
client-closed-detail = Conduit will connect once it detects the client.
preparing = Preparing the connection
preparing-detail = The code and the QR will show once connected.
reconnecting = Reconnecting to the server
reconnecting-detail = Attempt { $attempt }. Your devices are still linked.
relay-unreachable = Couldn’t reach the server
relay-unreachable-detail = Check your connection. Conduit will try again.
registration-failed = Couldn’t get a code
registration-failed-detail = The server rejected the registration. Try again.
server-error = Something went wrong
server-error-detail = The connection couldn’t be prepared. Try again.
lcu-unavailable = Couldn’t connect to LoL
lcu-unavailable-detail = The client is open but isn’t responding.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = About { $name }
menu-services = Services
menu-hide = Hide { $name }
menu-hide-others = Hide Others
menu-quit = Quit { $name }
menu-file = File
menu-close = Close Window
menu-edit = Edit
menu-undo = Undo
menu-redo = Redo
menu-cut = Cut
menu-copy = Copy
menu-paste = Paste
menu-select-all = Select All
menu-view = View
menu-fullscreen = Toggle Full Screen
menu-window = Window
menu-minimize = Minimize
menu-zoom = Zoom
menu-help = Help
