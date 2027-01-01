### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = Подключено
status-waiting = Ожидание
tray-show = Показать { app-name }
tray-quit = Выйти
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = Код подключения
qr-title = Сканируйте QR
qr-label = QR-код для подключения телефона
copy-code = Копировать код
copied = Скопировано!
copy-failed = Не скопировано
retry = Повторить
try-again = Попробуйте снова.
close = Закрыть
cancel = Отмена

## Settings. Language names appear in the current interface language.

settings = Настройки
language = Язык
language-en = Английский
language-es = Испанский
language-pt-BR = Португальский (Бразилия)
language-fr = Французский
language-de = Немецкий
language-it = Итальянский
language-pl = Польский
language-tr = Турецкий
language-ko = Корейский
language-ja = Японский
language-zh-TW = Традиционный китайский
language-ru = Русский
autostart = Запускать Conduit с системой
autostart-unreadable = Не удалось прочитать.
autostart-failed = Не удалось изменить.
settings-version = Conduit { $version }
project-link = GitHub
check-update = Проверить обновления
checking-update = Проверка…
up-to-date = У вас последняя версия.
update-available = Доступна версия { $version }.
update-failed = Не удалось проверить.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = Доступно обновление
downloading-title = Загрузка обновления
installing-title = Установка обновления
update-failed-title = Не удалось обновить
update-version = Sho’ma Conduit { $version }
released = Вышла { $date }
installed = Установлена версия { $version }.
restart-needed = Для обновления нужен перезапуск.
restarts-by-itself = Conduit перезапустится сам.
release-notes = Что нового в этой версии
percent = { $percent }%
later = Позже
install-now = Установить сейчас
update-not-installed = Conduit запущен не из приложения.
update-open-app = Откройте его из «Программ».
update-gone = Эта версия больше недоступна.
update-next = Conduit предложит следующую.
install-failed = Не удалось установить.
download-failed = Не удалось скачать.

## System notifications and the request to authorize a phone

notify-connected = Подключено к League. Нажмите здесь, чтобы узнать, как управлять клиентом League с телефона.
notify-request-title = Sho'ma — Подключение устройства
notify-request = Устройство «{ $device }» ({ $browser }) хочет подключиться.
approval-title = Запрос на подключение
approval-from = { $browser } на { $device }
unknown-browser = Неизвестный браузер
# Used mid-sentence in approval-from.
approval-unknown-device = неизвестном устройстве
approval-grants = Сможет управлять LoL без повторного запроса.
approval-warning = Разрешайте, только если вы начали подключение.
reject = Отклонить
authorize = Разрешить

## Linked devices. $tag distinguishes identical names, for example #2.

devices = Устройства
devices-note = Могут подключаться снова без запроса.
devices-none = Нет авторизованных устройств.
devices-link = Привяжите устройство по коду или QR.
devices-unreadable = Не удалось прочитать устройства.
device-name = { $device } · { $browser }
unknown-device = Неизвестное устройство
unknown-date = Неизвестная дата
authorized = Авторизовано { $date }, { $time }
authorized-tagged = { $date } · { $tag }
revoke = Отозвать
# Accessible labels for the revoke button in a row.
revoke-device = Отозвать { $device }
revoke-device-tagged = Отозвать { $device } · { $tag }
revoke-title = Отозвать доступ?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = Все сессии на этом устройстве закроются.
revoke-permission = Для повторного входа потребуется разрешение.
revoke-failed = Не удалось отозвать доступ.

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $day } { $month } { $year }
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = янв
month-2 = фев
month-3 = мар
month-4 = апр
month-5 = май
month-6 = июн
month-7 = июл
month-8 = авг
month-9 = сен
month-10 = окт
month-11 = ноя
month-12 = дек

## Compact connection indicators at the bottom of the window

relay-good = Relay подключён
relay-pending = Подкл. к Relay
relay-off = Relay на паузе
relay-failed = Relay офлайн
lcu-good = LoL подключён
lcu-pending = Подкл. к LoL
lcu-off = LoL закрыт
lcu-failed = LoL офлайн

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = Откройте League of Legends
client-closed-detail = Conduit подключится, как только обнаружит клиент.
preparing = Подготовка подключения
preparing-detail = Код и QR появятся после подключения.
reconnecting = Переподключение к серверу
reconnecting-detail = Попытка { $attempt }. Ваши устройства всё ещё связаны.
relay-unreachable = Не удалось связаться с сервером
relay-unreachable-detail = Проверьте подключение. Conduit попробует снова.
registration-failed = Не удалось получить код
registration-failed-detail = Сервер отклонил регистрацию. Попробуйте снова.
server-error = Что-то пошло не так
server-error-detail = Не удалось подготовить подключение. Попробуйте снова.
lcu-unavailable = Не удалось подключиться к LoL
lcu-unavailable-detail = Клиент открыт, но не отвечает.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = О программе { $name }
menu-services = Службы
menu-hide = Скрыть { $name }
menu-hide-others = Скрыть остальные
menu-quit = Завершить { $name }
menu-file = Файл
menu-close = Закрыть окно
menu-edit = Правка
menu-undo = Отменить
menu-redo = Повторить
menu-cut = Вырезать
menu-copy = Скопировать
menu-paste = Вставить
menu-select-all = Выбрать всё
menu-view = Вид
menu-fullscreen = Полноэкранный режим
menu-window = Окно
menu-minimize = Свернуть
menu-zoom = Изменить масштаб
menu-help = Справка
