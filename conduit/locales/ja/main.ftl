### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = 接続済み
status-waiting = 待機中
tray-show = { app-name }を表示
tray-quit = 終了
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = 接続コード
qr-title = アプリでスキャン
qr-label = スマートフォン接続用QRコード
copy-code = コードをコピー
copied = コピーしました！
copy-failed = コピー失敗
retry = 再試行
try-again = もう一度お試しください。
close = 閉じる
cancel = キャンセル

## Settings. Language names appear in the current interface language.

settings = 設定
language = 言語
language-en = 英語
language-es = スペイン語
language-pt-BR = ポルトガル語（ブラジル）
language-fr = フランス語
language-de = ドイツ語
language-it = イタリア語
language-pl = ポーランド語
language-tr = トルコ語
language-ko = 韓国語
language-ja = 日本語
language-zh-TW = 中国語（繁体字）
language-ru = ロシア語
autostart = システム起動時にConduitを起動
autostart-unreadable = 設定を読み込めませんでした。
autostart-failed = 設定を変更できませんでした。
settings-version = Conduit { $version }
project-link = GitHub
check-update = アップデートを確認
checking-update = 確認中…
up-to-date = 最新バージョンです。
update-available = バージョン { $version } が利用可能です。
update-failed = 確認できませんでした。

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = アップデートがあります
downloading-title = アップデートをダウンロード中
installing-title = アップデートをインストール中
update-failed-title = アップデート失敗
update-version = Sho’ma Conduit { $version }
released = { $date } リリース
installed = バージョン { $version } がインストールされています。
restart-needed = 更新にはConduitの再起動が必要です。
restarts-by-itself = 完了後にConduitが自動で再起動します。
release-notes = このバージョンの変更点
percent = { $percent }%
later = あとで
install-now = 今すぐインストール
update-not-installed = アプリから起動されていません。
update-open-app = アプリケーションから開いてください。
update-gone = このバージョンは利用できなくなりました。
update-next = 次のバージョンをご案内します。
install-failed = インストールできませんでした。
download-failed = ダウンロードできませんでした。

## System notifications and the request to authorize a phone

notify-connected = Leagueに接続しました。スマートフォンからLeagueクライアントを操作する方法を見るには、ここをクリックしてください。
notify-request-title = Sho'ma - 端末接続
notify-request = 端末「{ $device }」（{ $browser }）が接続を求めています。
approval-title = 接続リクエスト
approval-from = { $device } の { $browser }
unknown-browser = 不明なブラウザ
# Used mid-sentence in approval-from.
approval-unknown-device = 不明な端末
approval-grants = 次回から確認なしでLoLを操作できます。
approval-warning = ご自身で開始した接続の場合のみ承認してください。
reject = 拒否
authorize = 承認

## Linked devices. $tag distinguishes identical names, for example #2.

devices = 連携済みの端末
devices-note = 確認なしで再接続できます。
devices-none = 承認済みの端末はありません。
devices-link = コードまたはQRで連携してください。
devices-unreadable = 端末一覧を読み込めませんでした。
device-name = { $device } · { $browser }
unknown-device = 不明な端末
unknown-date = 日付不明
authorized = { $date } { $time } に承認
authorized-tagged = { $date } · { $tag }
revoke = 解除
# Accessible labels for the revoke button in a row.
revoke-device = { $device } を解除
revoke-device-tagged = { $device } · { $tag } を解除
revoke-title = アクセスを解除しますか？
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = この端末のセッションはすべて終了します。
revoke-permission = 再接続には再度の承認が必要です。
revoke-failed = アクセスを解除できませんでした。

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

relay-good = リレー接続済み
relay-pending = リレー接続中
relay-off = リレー待機
relay-failed = リレー切断
lcu-good = LoL接続済み
lcu-pending = LoL接続中
lcu-off = LoL未起動
lcu-failed = LoL切断

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = League of Legendsを起動してください
client-closed-detail = クライアントを検出するとConduitが自動で接続します。
preparing = 接続を準備しています
preparing-detail = 接続後にコードとQRが表示されます。
reconnecting = サーバーに再接続中
reconnecting-detail = { $attempt }回目の試行です。連携済みの端末は維持されます。
relay-unreachable = サーバーに接続できません
relay-unreachable-detail = 通信環境をご確認ください。Conduitが再試行します。
registration-failed = コードを取得できませんでした
registration-failed-detail = サーバーが登録を拒否しました。もう一度お試しください。
server-error = 問題が発生しました
server-error-detail = 接続を準備できませんでした。もう一度お試しください。
lcu-unavailable = LoLに接続できませんでした
lcu-unavailable-detail = クライアントは起動していますが応答がありません。

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = { $name }について
menu-services = サービス
menu-hide = { $name }を非表示
menu-hide-others = ほかを非表示
menu-quit = { $name }を終了
menu-file = ファイル
menu-close = ウインドウを閉じる
menu-edit = 編集
menu-undo = 取り消す
menu-redo = やり直す
menu-cut = カット
menu-copy = コピー
menu-paste = ペースト
menu-select-all = すべてを選択
menu-view = 表示
menu-fullscreen = フルスクリーンにする
menu-window = ウインドウ
menu-minimize = しまう
menu-zoom = 拡大/縮小
menu-help = ヘルプ
