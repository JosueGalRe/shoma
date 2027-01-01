### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = Bağlı
status-waiting = Bekleniyor
tray-show = { app-name } uygulamasını göster
tray-quit = Çık
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = Bağlantı kodu
qr-title = Uygulamayla tara
qr-label = Telefonunu bağlamak için QR kodu
copy-code = Kodu kopyala
copied = Kopyalandı!
copy-failed = Kopyalanamadı
retry = Tekrar dene
try-again = Tekrar dene.
close = Kapat
cancel = İptal

## Settings. Language names appear in the current interface language.

settings = Ayarlar
language = Dil
language-en = İngilizce
language-es = İspanyolca
language-pt-BR = Portekizce (Brezilya)
language-fr = Fransızca
language-de = Almanca
language-it = İtalyanca
language-pl = Lehçe
language-tr = Türkçe
language-ko = Korece
language-ja = Japonca
language-zh-TW = Geleneksel Çince
language-ru = Rusça
autostart = Conduit’i sistemle birlikte başlat
autostart-unreadable = Bu ayar okunamadı.
autostart-failed = Bu ayar değiştirilemedi.
settings-version = Conduit { $version }
project-link = GitHub
check-update = Güncellemeleri denetle
checking-update = Denetleniyor…
up-to-date = Güncelsin.
update-available = Sürüm { $version } mevcut.
update-failed = Denetlenemedi.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = Güncelleme mevcut
downloading-title = Güncelleme indiriliyor
installing-title = Güncelleme yükleniyor
update-failed-title = Güncellenemedi
update-version = Sho’ma Conduit { $version }
released = { $date } tarihinde yayınlandı
installed = Yüklü sürüm: { $version }.
restart-needed = Güncelleme için Conduit yeniden başlar.
restarts-by-itself = Bitince Conduit kendiliğinden başlar.
release-notes = Bu sürümdeki yenilikler
percent = %{ $percent }
later = Daha sonra
install-now = Şimdi yükle
update-not-installed = Conduit kendi uygulamasından çalışmıyor.
update-open-app = Uygulamalar klasöründen aç.
update-gone = Bu sürüm artık mevcut değil.
update-next = Conduit bir sonraki sürümü önerecek.
install-failed = Yüklenemedi.
download-failed = İndirilemedi.

## System notifications and the request to authorize a phone

notify-connected = League’e bağlandı. League istemcini telefonundan nasıl kontrol edeceğini görmek için buraya tıkla.
notify-request-title = Sho'ma - Cihaz Bağlantısı
notify-request = “{ $device }” cihazı ({ $browser }) bağlanmak istiyor.
approval-title = Bağlantı isteği
approval-from = { $device } cihazında { $browser }
unknown-browser = Bilinmeyen tarayıcı
# Used mid-sentence in approval-from.
approval-unknown-device = bilinmeyen cihaz
approval-grants = Tekrar sormadan LoL’ü kontrol edebilir.
approval-warning = Yalnızca bağlantıyı sen başlattıysan yetkilendir.
reject = Reddet
authorize = Yetkilendir

## Linked devices. $tag distinguishes identical names, for example #2.

devices = Bağlı cihazlar
devices-note = İzin istemeden yeniden bağlanabilirler.
devices-none = Yetkilendirilmiş cihaz yok.
devices-link = Kod veya QR ile bir cihaz bağla.
devices-unreadable = Cihazlar okunamadı.
device-name = { $device } · { $browser }
unknown-device = Bilinmeyen cihaz
unknown-date = Bilinmeyen tarih
authorized = { $date }, { $time } tarihinde yetkilendirildi
authorized-tagged = { $date } · { $tag }
revoke = İptal et
# Accessible labels for the revoke button in a row.
revoke-device = { $device } erişimini iptal et
revoke-device-tagged = { $device } · { $tag } erişimini iptal et
revoke-title = Erişim iptal edilsin mi?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = Bu cihazdaki tüm oturumlar kapatılacak.
revoke-permission = Yeniden bağlanmak için iznin gerekecek.
revoke-failed = Erişim iptal edilemedi.

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $day } { $month } { $year }
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = Oca
month-2 = Şub
month-3 = Mar
month-4 = Nis
month-5 = May
month-6 = Haz
month-7 = Tem
month-8 = Ağu
month-9 = Eyl
month-10 = Eki
month-11 = Kas
month-12 = Ara

## Compact connection indicators at the bottom of the window

relay-good = Aktarıcı bağlı
relay-pending = Aktarıcı bağlanıyor
relay-off = Aktarıcı beklemede
relay-failed = Aktarıcı çevrimdışı
lcu-good = LoL bağlı
lcu-pending = LoL’e bağlanıyor
lcu-off = LoL kapalı
lcu-failed = LoL çevrimdışı

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = League of Legends’ı aç
client-closed-detail = Conduit, istemciyi algıladığında bağlanacak.
preparing = Bağlantı hazırlanıyor
preparing-detail = Bağlandıktan sonra kod ve QR görünecek.
reconnecting = Sunucuya yeniden bağlanıyor
reconnecting-detail = Deneme { $attempt }. Cihazların hâlâ bağlı.
relay-unreachable = Sunucuya ulaşılamadı
relay-unreachable-detail = Bağlantını kontrol et. Conduit tekrar deneyecek.
registration-failed = Kod alınamadı
registration-failed-detail = Sunucu kaydı reddetti. Tekrar dene.
server-error = Bir şeyler ters gitti
server-error-detail = Bağlantı hazırlanamadı. Tekrar dene.
lcu-unavailable = LoL’e bağlanılamadı
lcu-unavailable-detail = İstemci açık ancak yanıt vermiyor.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = { $name } Hakkında
menu-services = Servisler
menu-hide = { $name } Uygulamasını Gizle
menu-hide-others = Diğerlerini Gizle
menu-quit = { $name } Uygulamasından Çık
menu-file = Dosya
menu-close = Pencereyi Kapat
menu-edit = Düzen
menu-undo = Geri Al
menu-redo = Yinele
menu-cut = Kes
menu-copy = Kopyala
menu-paste = Yapıştır
menu-select-all = Tümünü Seç
menu-view = Görüntü
menu-fullscreen = Tam Ekrana Geç
menu-window = Pencere
menu-minimize = Simge Durumuna Küçült
menu-zoom = Büyüt
menu-help = Yardım
