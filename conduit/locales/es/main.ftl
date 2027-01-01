### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = Conectado
status-waiting = Esperando
tray-show = Mostrar { app-name }
tray-quit = Salir
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = Código de conexión
qr-title = Escanea con la app
qr-label = Código QR para conectar tu teléfono
copy-code = Copiar código
copied = ¡Copiado!
copy-failed = No se copió
retry = Reintentar
try-again = Vuelve a intentarlo.
close = Cerrar
cancel = Cancelar

## Settings. Language names appear in the current interface language.

settings = Ajustes
language = Idioma
language-en = Inglés
language-es = Español
language-pt-BR = Portugués (Brasil)
language-fr = Francés
language-de = Alemán
language-it = Italiano
language-pl = Polaco
language-tr = Turco
language-ko = Coreano
language-ja = Japonés
language-zh-TW = Chino tradicional
language-ru = Ruso
autostart = Iniciar Conduit con el sistema
autostart-unreadable = No se pudo leer este ajuste.
autostart-failed = No se pudo cambiar este ajuste.
settings-version = Conduit { $version }
project-link = GitHub
check-update = Buscar actualizaciones
checking-update = Buscando…
up-to-date = Tienes la última versión.
update-available = Versión { $version } disponible.
update-failed = No se pudo buscar.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = Actualización disponible
downloading-title = Descargando la actualización
installing-title = Instalando la actualización
update-failed-title = No se pudo actualizar
update-version = Sho’ma Conduit { $version }
released = Publicada el { $date }
installed = Tienes instalada la versión { $version }.
restart-needed = Para actualizar, Conduit deberá reiniciarse.
restarts-by-itself = Conduit se reiniciará al terminar.
release-notes = Novedades de esta versión
# Keep the non-breaking space before the percent sign.
percent = { $percent } %
later = Más tarde
install-now = Instalar ahora
update-not-installed = Conduit no se abrió desde su app.
update-open-app = Ábrelo desde Aplicaciones.
update-gone = Esta versión ya no está disponible.
update-next = Conduit te avisará de la siguiente.
install-failed = No se pudo instalar.
download-failed = No se pudo descargar.

## System notifications and the request to authorize a phone

notify-connected = Conectado a League. Haz clic aquí para saber cómo controlar el cliente de League desde tu teléfono.
notify-request-title = Sho'ma - Solicitud de conexión
notify-request = El dispositivo «{ $device }» ({ $browser }) quiere conectarse.
approval-title = Solicitud de conexión
approval-from = { $browser } en { $device }
unknown-browser = Navegador desconocido
# Used mid-sentence in approval-from.
approval-unknown-device = dispositivo desconocido
approval-grants = Podrá controlar LoL sin volver a pedir permiso.
approval-warning = Autoriza solo si tú iniciaste la conexión.
reject = Rechazar
authorize = Autorizar

## Linked devices. $tag distinguishes identical names, for example #2.

devices = Dispositivos vinculados
devices-note = Pueden volver a conectarse sin pedir permiso.
devices-none = No hay dispositivos autorizados.
devices-link = Vincula uno con el código o el QR.
devices-unreadable = No se pudieron leer los dispositivos.
device-name = { $device } · { $browser }
unknown-device = Dispositivo desconocido
unknown-date = Fecha desconocida
authorized = Autorizado el { $date }, { $time }
authorized-tagged = { $date } · { $tag }
revoke = Revocar
# Accessible labels for the revoke button in a row.
revoke-device = Revocar { $device }
revoke-device-tagged = Revocar { $device } · { $tag }
revoke-title = ¿Revocar el acceso?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = Se cerrará cualquier sesión de este dispositivo.
revoke-permission = Para volver a conectarse, necesitará tu permiso.
revoke-failed = No se pudo revocar el acceso.

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $day } { $month } { $year }
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = ene
month-2 = feb
month-3 = mar
month-4 = abr
month-5 = may
month-6 = jun
month-7 = jul
month-8 = ago
month-9 = sept
month-10 = oct
month-11 = nov
month-12 = dic

## Compact connection indicators at the bottom of the window

relay-good = Relay conectado
relay-pending = Conectando relay
relay-off = Relay en espera
relay-failed = Relay sin conexión
lcu-good = LoL conectado
lcu-pending = Conectando LoL
lcu-off = LoL cerrado
lcu-failed = LoL sin conexión

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = Abre League of Legends
client-closed-detail = Conduit se conectará cuando detecte el cliente.
preparing = Preparando la conexión
preparing-detail = El código y el QR aparecerán al conectar.
reconnecting = Reconectando al servidor
reconnecting-detail = Intento { $attempt }. Tus dispositivos siguen vinculados.
relay-unreachable = No se pudo contactar con el servidor
relay-unreachable-detail = Revisa tu conexión. Conduit volverá a intentarlo.
registration-failed = No se pudo obtener un código
registration-failed-detail = El servidor rechazó el registro. Vuelve a intentarlo.
server-error = Algo salió mal
server-error-detail = No se pudo preparar la conexión. Vuelve a intentarlo.
lcu-unavailable = No se pudo conectar con LoL
lcu-unavailable-detail = El cliente está abierto, pero no responde.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = Acerca de { $name }
menu-services = Servicios
menu-hide = Ocultar { $name }
menu-hide-others = Ocultar otros
menu-quit = Salir de { $name }
menu-file = Archivo
menu-close = Cerrar ventana
menu-edit = Edición
menu-undo = Deshacer
menu-redo = Rehacer
menu-cut = Cortar
menu-copy = Copiar
menu-paste = Pegar
menu-select-all = Seleccionar todo
menu-view = Visualización
menu-fullscreen = Pantalla completa
menu-window = Ventana
menu-minimize = Minimizar
menu-zoom = Zoom
menu-help = Ayuda
