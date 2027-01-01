### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = 연결됨
status-waiting = 대기 중
tray-show = { app-name } 열기
tray-quit = 종료
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = 연결 코드
qr-title = 앱으로 스캔하세요
qr-label = 휴대폰 연결용 QR 코드
copy-code = 코드 복사
copied = 복사됨!
copy-failed = 복사 실패
retry = 다시 시도
try-again = 다시 시도하세요.
close = 닫기
cancel = 취소

## Settings. Language names appear in the current interface language.

settings = 설정
language = 언어
language-en = 영어
language-es = 스페인어
language-pt-BR = 포르투갈어 (브라질)
language-fr = 프랑스어
language-de = 독일어
language-it = 이탈리아어
language-pl = 폴란드어
language-tr = 튀르키예어
language-ko = 한국어
language-ja = 일본어
language-zh-TW = 중국어 (번체)
language-ru = 러시아어
autostart = 시스템 시작 시 Conduit 실행
autostart-unreadable = 설정을 읽을 수 없습니다.
autostart-failed = 설정을 변경할 수 없습니다.
settings-version = Conduit { $version }
project-link = GitHub
check-update = 업데이트 확인
checking-update = 확인 중…
up-to-date = 최신 버전입니다.
update-available = 버전 { $version } 사용 가능.
update-failed = 확인할 수 없습니다.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = 업데이트 사용 가능
downloading-title = 업데이트 다운로드 중
installing-title = 업데이트 설치 중
update-failed-title = 업데이트 실패
update-version = Sho’ma Conduit { $version }
released = { $date } 출시
installed = 현재 버전 { $version }이(가) 설치되어 있습니다.
restart-needed = 업데이트하려면 Conduit을 다시 시작해야 합니다.
restarts-by-itself = 완료되면 Conduit이 자동으로 다시 시작됩니다.
release-notes = 이 버전의 새로운 기능
percent = { $percent }%
later = 나중에
install-now = 지금 설치
update-not-installed = 앱 폴더에서 실행 중이 아닙니다.
update-open-app = 응용 프로그램에서 열어 주세요.
update-gone = 이 버전은 더 이상 사용할 수 없습니다.
update-next = 다음 버전을 안내해 드립니다.
install-failed = 설치하지 못했습니다.
download-failed = 다운로드하지 못했습니다.

## System notifications and the request to authorize a phone

notify-connected = League에 연결되었습니다. 휴대폰으로 League 클라이언트를 제어하는 방법을 보려면 여기를 클릭하세요.
notify-request-title = Sho'ma - 기기 연결
notify-request = '{ $device }'({ $browser }) 기기에서 연결을 요청합니다.
approval-title = 연결 요청
approval-from = { $device }의 { $browser }
unknown-browser = 알 수 없는 브라우저
# Used mid-sentence in approval-from.
approval-unknown-device = 알 수 없는 기기
approval-grants = 다시 묻지 않고 LoL을 제어할 수 있습니다.
approval-warning = 본인이 시작한 연결인 경우에만 승인하세요.
reject = 거절
authorize = 승인

## Linked devices. $tag distinguishes identical names, for example #2.

devices = 연결된 기기
devices-note = 승인 없이 다시 연결할 수 있습니다.
devices-none = 승인된 기기가 없습니다.
devices-link = 코드나 QR로 기기를 연결하세요.
devices-unreadable = 기기 목록을 읽을 수 없습니다.
device-name = { $device } · { $browser }
unknown-device = 알 수 없는 기기
unknown-date = 알 수 없는 날짜
authorized = { $date } { $time }에 승인됨
authorized-tagged = { $date } · { $tag }
revoke = 해제
# Accessible labels for the revoke button in a row.
revoke-device = { $device } 해제
revoke-device-tagged = { $device } · { $tag } 해제
revoke-title = 접근 권한을 해제할까요?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = 이 기기의 모든 세션이 종료됩니다.
revoke-permission = 다시 연결하려면 승인이 필요합니다.
revoke-failed = 접근 권한을 해제하지 못했습니다.

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $year }년 { $month } { $day }일
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = 1월
month-2 = 2월
month-3 = 3월
month-4 = 4월
month-5 = 5월
month-6 = 6월
month-7 = 7월
month-8 = 8월
month-9 = 9월
month-10 = 10월
month-11 = 11월
month-12 = 12월

## Compact connection indicators at the bottom of the window

relay-good = 릴레이 연결됨
relay-pending = 릴레이 연결 중
relay-off = 릴레이 대기
relay-failed = 릴레이 끊김
lcu-good = LoL 연결됨
lcu-pending = LoL 연결 중
lcu-off = LoL 꺼짐
lcu-failed = LoL 끊김

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = League of Legends를 실행하세요
client-closed-detail = 클라이언트가 감지되면 Conduit이 자동으로 연결됩니다.
preparing = 연결 준비 중
preparing-detail = 연결되면 코드와 QR이 표시됩니다.
reconnecting = 서버에 다시 연결 중
reconnecting-detail = { $attempt }번째 시도 중. 연결된 기기는 그대로 유지됩니다.
relay-unreachable = 서버에 연결할 수 없음
relay-unreachable-detail = 네트워크를 확인하세요. Conduit이 다시 시도합니다.
registration-failed = 코드를 받을 수 없음
registration-failed-detail = 서버가 등록을 거부했습니다. 다시 시도하세요.
server-error = 문제가 발생했습니다
server-error-detail = 연결을 준비하지 못했습니다. 다시 시도하세요.
lcu-unavailable = LoL에 연결할 수 없음
lcu-unavailable-detail = 클라이언트가 열려 있지만 응답하지 않습니다.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = { $name }에 관하여
menu-services = 서비스
menu-hide = { $name } 가리기
menu-hide-others = 기타 가리기
menu-quit = { $name } 종료
menu-file = 파일
menu-close = 윈도우 닫기
menu-edit = 편집
menu-undo = 실행 취소
menu-redo = 실행 복귀
menu-cut = 오려두기
menu-copy = 복사
menu-paste = 붙여넣기
menu-select-all = 모두 선택
menu-view = 보기
menu-fullscreen = 전체 화면 시작
menu-window = 윈도우
menu-minimize = 축소
menu-zoom = 확대/축소
menu-help = 도움말
