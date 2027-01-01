### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = 已連線
status-waiting = 等待中
tray-show = 顯示 { app-name }
tray-quit = 結束
tray-tooltip-code = { app-name } - { status-connected }：{ $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = 連線代碼
qr-title = 使用應用程式掃描
qr-label = 用於連結手機的 QR 碼
copy-code = 複製代碼
copied = 已複製！
copy-failed = 無法複製
retry = 重試
try-again = 請再試一次。
close = 關閉
cancel = 取消

## Settings. Language names appear in the current interface language.

settings = 設定
language = 語言
language-en = 英文
language-es = 西班牙文
language-pt-BR = 葡萄牙文（巴西）
language-fr = 法文
language-de = 德文
language-it = 義大利文
language-pl = 波蘭文
language-tr = 土耳其文
language-ko = 韓文
language-ja = 日文
language-zh-TW = 繁體中文
language-ru = 俄文
autostart = 開機時自動啟動 Conduit
autostart-unreadable = 無法讀取此設定。
autostart-failed = 無法變更此設定。
settings-version = Conduit { $version }
project-link = GitHub
check-update = 檢查更新
checking-update = 正在檢查…
up-to-date = 已是最新版本。
update-available = 有新版 { $version } 可用。
update-failed = 無法檢查更新。

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = 有可用更新
downloading-title = 正在下載更新
installing-title = 正在安裝更新
update-failed-title = 無法更新
update-version = Sho’ma Conduit { $version }
released = 發布於 { $date }
installed = 目前已安裝版本 { $version }。
restart-needed = 更新需要重新啟動 Conduit。
restarts-by-itself = 完成後 Conduit 將自動重啟。
release-notes = 本版本的新增內容
percent = { $percent }%
later = 稍後
install-now = 立即安裝
update-not-installed = Conduit 未從應用程式啟動。
update-open-app = 請從「應用程式」開啟。
update-gone = 此版本已無法取得。
update-next = Conduit 會提供下一個版本。
install-failed = 無法安裝更新。
download-failed = 無法下載更新。

## System notifications and the request to authorize a phone

notify-connected = 已連線至《英雄聯盟》。按一下這裡了解如何透過手機控制你的《英雄聯盟》用戶端。
notify-request-title = Sho'ma - 裝置連線
notify-request = 裝置「{ $device }」（{ $browser }）要求連線。
approval-title = 連線要求
approval-from = { $device } 上的 { $browser }
unknown-browser = 未知瀏覽器
# Used mid-sentence in approval-from.
approval-unknown-device = 未知裝置
approval-grants = 此裝置無須再次確認即可操控 LoL。
approval-warning = 僅在由你本人發起連線時才予以授權。
reject = 拒絕
authorize = 授權

## Linked devices. $tag distinguishes identical names, for example #2.

devices = 已連結裝置
devices-note = 這些裝置無須重新授權即可再次連線。
devices-none = 尚無已授權裝置。
devices-link = 使用代碼或 QR 碼連結裝置。
devices-unreadable = 無法讀取裝置清單。
device-name = { $device } · { $browser }
unknown-device = 未知裝置
unknown-date = 未知日期
authorized = 授權時間：{ $date } { $time }
authorized-tagged = { $date } · { $tag }
revoke = 撤銷
# Accessible labels for the revoke button in a row.
revoke-device = 撤銷 { $device }
revoke-device-tagged = 撤銷 { $device } · { $tag }
revoke-title = 要撤銷存取權限嗎？
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = 此裝置上的所有工作階段都將關閉。
revoke-permission = 重新連線時將需要你的授權。
revoke-failed = 無法撤銷存取權限。

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $year }年{ $month }{ $day }日
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = 1月
month-2 = 2月
month-3 = 3月
month-4 = 4月
month-5 = 5月
month-6 = 6月
month-7 = 7月
month-8 = 8月
month-9 = 9月
month-10 = 10月
month-11 = 11月
month-12 = 12月

## Compact connection indicators at the bottom of the window

relay-good = 中繼已連線
relay-pending = 連線中繼中
relay-off = 中繼暫停
relay-failed = 中繼離線
lcu-good = LoL 已連線
lcu-pending = 連線 LoL 中
lcu-off = LoL 已關閉
lcu-failed = LoL 離線

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = 請開啟《英雄聯盟》
client-closed-detail = 偵測到用戶端後，Conduit 會自動連線。
preparing = 正在準備連線
preparing-detail = 連線完成後將顯示代碼與 QR 碼。
reconnecting = 正在重新連線至伺服器
reconnecting-detail = 第 { $attempt } 次嘗試。你的裝置仍保持連結。
relay-unreachable = 無法連上伺服器
relay-unreachable-detail = 請檢查網路連線，Conduit 將自動重試。
registration-failed = 無法取得代碼
registration-failed-detail = 伺服器拒絕了註冊，請再試一次。
server-error = 發生錯誤
server-error-detail = 無法準備連線，請再試一次。
lcu-unavailable = 無法連線至 LoL
lcu-unavailable-detail = 用戶端已開啟，但目前沒有回應。

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = 關於 { $name }
menu-services = 服務
menu-hide = 隱藏 { $name }
menu-hide-others = 隱藏其他
menu-quit = 結束 { $name }
menu-file = 檔案
menu-close = 關閉視窗
menu-edit = 編輯
menu-undo = 還原
menu-redo = 重做
menu-cut = 剪下
menu-copy = 拷貝
menu-paste = 貼上
menu-select-all = 全選
menu-view = 顯示方式
menu-fullscreen = 進入全螢幕
menu-window = 視窗
menu-minimize = 縮到最小
menu-zoom = 縮放
menu-help = 輔助說明
