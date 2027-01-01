### Sho’ma Conduit desktop. Keep product names and pairing codes unchanged.

## Window and system tray. Only show the code before a phone connects.

app-name = Sho'ma Conduit
window-brand = Sho’ma
status-connected = Conectado
status-waiting = Aguardando
tray-show = Mostrar { app-name }
tray-quit = Sair
tray-tooltip-code = { app-name } - { status-connected }: { $code }
tray-tooltip-connected = { app-name } - { status-connected }
tray-tooltip-waiting = { app-name } - { status-waiting }

## Connection code, QR accessibility label and clipboard feedback

code-title = Código de conexão
qr-title = Escaneie com o app
qr-label = Código QR para conectar seu celular
copy-code = Copiar código
copied = Copiado!
copy-failed = Não copiado
retry = Tentar novamente
try-again = Tente novamente.
close = Fechar
cancel = Cancelar

## Settings. Language names appear in the current interface language.

settings = Configurações
language = Idioma
language-en = Inglês
language-es = Espanhol
language-pt-BR = Português (Brasil)
language-fr = Francês
language-de = Alemão
language-it = Italiano
language-pl = Polonês
language-tr = Turco
language-ko = Coreano
language-ja = Japonês
language-zh-TW = Chinês tradicional
language-ru = Russo
autostart = Iniciar o Conduit com o sistema
autostart-unreadable = Não foi possível ler esta configuração.
autostart-failed = Não foi possível mudar este ajuste.
settings-version = Conduit { $version }
project-link = GitHub
check-update = Verificar atualizações
checking-update = Verificando…
up-to-date = Você está na versão mais recente.
update-available = Versão { $version } disponível.
update-failed = Não foi possível verificar.

## Update dialog. $version is a release number; $percent is an integer from 0 to 100.

update-title = Atualização disponível
downloading-title = Baixando a atualização
installing-title = Instalando a atualização
update-failed-title = Não foi possível atualizar
update-version = Sho’ma Conduit { $version }
released = Lançada em { $date }
installed = Você tem a versão { $version } instalada.
restart-needed = Para atualizar, o Conduit precisará reiniciar.
restarts-by-itself = O Conduit será reiniciado ao terminar.
release-notes = Novidades desta versão
percent = { $percent }%
later = Mais tarde
install-now = Instalar agora
update-not-installed = O Conduit não foi aberto pelo app.
update-open-app = Abra-o pela pasta Aplicativos.
update-gone = Esta versão não está mais disponível.
update-next = O Conduit avisará sobre a próxima.
install-failed = Não foi possível instalar.
download-failed = Não foi possível baixar.

## System notifications and the request to authorize a phone

notify-connected = Conectado ao League. Clique aqui para ver como controlar o cliente do League pelo celular.
notify-request-title = Sho'ma - Conexão de dispositivo
notify-request = O dispositivo "{ $device }" ({ $browser }) deseja se conectar.
approval-title = Solicitação de conexão
approval-from = { $browser } em { $device }
unknown-browser = Navegador desconhecido
# Used mid-sentence in approval-from.
approval-unknown-device = dispositivo desconhecido
approval-grants = Ele poderá controlar o LoL sem pedir permissão novamente.
approval-warning = Autorize apenas se você iniciou a conexão.
reject = Recusar
authorize = Autorizar

## Linked devices. $tag distinguishes identical names, for example #2.

devices = Dispositivos vinculados
devices-note = Eles podem reconectar sem pedir permissão.
devices-none = Nenhum dispositivo autorizado.
devices-link = Vincule um usando o código ou o QR.
devices-unreadable = Não foi possível ler os dispositivos.
device-name = { $device } · { $browser }
unknown-device = Dispositivo desconhecido
unknown-date = Data desconhecida
authorized = Autorizado em { $date }, { $time }
authorized-tagged = { $date } · { $tag }
revoke = Revogar
# Accessible labels for the revoke button in a row.
revoke-device = Revogar { $device }
revoke-device-tagged = Revogar { $device } · { $tag }
revoke-title = Revogar acesso?
# Keep the tag visible when a long name is truncated.
revoke-subject = { $tag } · { $device }
revoke-session = Qualquer sessão neste dispositivo será encerrada.
revoke-permission = Ele precisará da sua permissão para reconectar.
revoke-failed = Não foi possível revogar o acesso.

## Short local dates for releases and device authorizations. Hours use a 24-hour clock.

date = { $day } de { $month } de { $year }
time-am = { $hour }:{ $minute }
time-pm = { $hour }:{ $minute }
month-1 = jan
month-2 = fev
month-3 = mar
month-4 = abr
month-5 = mai
month-6 = jun
month-7 = jul
month-8 = ago
month-9 = set
month-10 = out
month-11 = nov
month-12 = dez

## Compact connection indicators at the bottom of the window

relay-good = Relay conectado
relay-pending = Conectando relay
relay-off = Relay em espera
relay-failed = Relay offline
lcu-good = LoL conectado
lcu-pending = Conectando LoL
lcu-off = LoL fechado
lcu-failed = LoL offline

## Screens shown instead of the connection code. Each heading has a detail line.

client-closed = Abra o League of Legends
client-closed-detail = O Conduit se conectará assim que detectar o cliente.
preparing = Preparando a conexão
preparing-detail = O código e o QR aparecerão assim que conectar.
reconnecting = Reconectando ao servidor
reconnecting-detail = Tentativa { $attempt }. Seus dispositivos continuam vinculados.
relay-unreachable = Não foi possível alcançar o servidor
relay-unreachable-detail = Verifique sua conexão. O Conduit tentará novamente.
registration-failed = Não foi possível obter um código
registration-failed-detail = O servidor recusou o registro. Tente novamente.
server-error = Algo deu errado
server-error-detail = Não foi possível preparar a conexão. Tente novamente.
lcu-unavailable = Não foi possível conectar ao LoL
lcu-unavailable-detail = O cliente está aberto, mas não está respondendo.

## macOS menu bar. Use system menu terminology. $name is the installed app’s name.

menu-about = Sobre { $name }
menu-services = Serviços
menu-hide = Ocultar { $name }
menu-hide-others = Ocultar Outros
menu-quit = Encerrar { $name }
menu-file = Arquivo
menu-close = Fechar Janela
menu-edit = Editar
menu-undo = Desfazer
menu-redo = Refazer
menu-cut = Cortar
menu-copy = Copiar
menu-paste = Colar
menu-select-all = Selecionar Tudo
menu-view = Visualizar
menu-fullscreen = Alternar Tela Cheia
menu-window = Janela
menu-minimize = Minimizar
menu-zoom = Ampliar/Reduzir
menu-help = Ajuda
