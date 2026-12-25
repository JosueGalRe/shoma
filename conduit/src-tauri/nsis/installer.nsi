; Conduit's installer, for one user and x64. `scripts/release-conduit-packages-windows.ts` compiles it, and gives it
; BUNDLEID, EXECUTABLE, OUTFILE, PRODUCTNAME, PUBLISHER, SIZE (in KB) and VERSION.
;
; It takes the place of the one Tauri's bundler made up to 0.3.0, so what that one wrote, and the options its updater
; gives, stay the same: /P (only the progress), /UPDATE, /R (open Conduit at the end), /ARGS (with these arguments, always
; the last one but /D=), /NS (no shortcuts), /S and /D= of NSIS, and /DELETEAPPDATA of the uninstaller.
;
; With permissions of an administrator it only installs for the user of the session, and never opens Conduit: it would have
; them too. It touches nothing in HKLM.
;
; It updates the Conduit there is where it is, and never uninstalls it to install another, nor closes it. An account
; without those permissions that isn't the one of the session (`runas`) isn't told apart: it installs for that one.
;
; Adapted from tauri-bundler 2.11.0 (`src/bundle/windows/nsis`), under the MIT license in `LICENSE_MIT`:
; Copyright 2019-2024 Tauri Programme within The Commons Conservancy
; SPDX-License-Identifier: Apache-2.0
; SPDX-License-Identifier: MIT

Target x86-unicode
Unicode true
ManifestDPIAware true
ManifestDPIAwareness PerMonitorV2
SetCompressor /SOLID lzma
RequestExecutionLevel user
; Without the new executable it fails: it doesn't go on with the old one, which is what `/S` would do
AllowSkipFiles off

!include MUI2.nsh
!include FileFunc.nsh
!include WordFunc.nsh
!include x64.nsh
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"
!include "minimum-windows.nsh"

!define EXE "conduit.exe"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCTNAME}"
!define PUBLISHERKEY "Software\${PUBLISHER}"
!define PRODUCTKEY "${PUBLISHERKEY}\${PRODUCTNAME}"
; Only for the page of the directory to add the name to the one that's chosen, and to tell whether there was a /D=
!define NO_DIRECTORY "placeholder\${PRODUCTNAME}"

Name "${PRODUCTNAME}"
OutFile "${OUTFILE}"
InstallDir "${NO_DIRECTORY}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${PRODUCTNAME}"
VIAddVersionKey "FileDescription" "${PRODUCTNAME}"
VIAddVersionKey "LegalCopyright" ""
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

Var PassiveMode
Var UpdateMode
Var NoShortcutMode
; Where Conduit is installed for this account, nothing if it isn't, or `?`, which no path has, if it can't be told
Var Installed
Var Shortcut
; Whether this is of whoever has the session, with permissions of an administrator
Var IsAdministrator

; While it's 1, what this run changed goes back if something fails
Var IsReplacing
; Where this run puts the previous files, in a directory that it makes. No other run looks for it.
Var Backup
; Whether the files with their names in $INSTDIR are the ones that this run writes
Var IsWriting
Var PutBackFailed

; The page for a Conduit that's already installed
Var FirstOption
Var SecondOption
Var SecondWasChosen
Var ExitCode

Var DeleteDataCheckbox
Var DeleteData

!define MUI_PAGE_CUSTOMFUNCTION_PRE BeforePages
!insertmacro MUI_PAGE_WELCOME

Page custom ShowExisting LeaveExisting

!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipDirectory
!insertmacro MUI_PAGE_DIRECTORY

!insertmacro MUI_PAGE_INSTFILES

; It waits at the end of the progress, where what it did can be read
!define MUI_FINISHPAGE_NOAUTOCLOSE
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Create desktop shortcut"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateDesktopShortcut
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION OpenWithoutArguments
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!define MUI_PAGE_CUSTOMFUNCTION_SHOW HideRunIfAdministrator
!insertmacro MUI_PAGE_FINISH

!define MUI_PAGE_CUSTOMFUNCTION_PRE un.SkipIfPassive
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.ShowConfirm
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE un.LeaveConfirm
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

!macro ReadOption OPTION VARIABLE
  ${GetOptions} $CMDLINE "${OPTION}" ${VARIABLE}
  ${IfNot} ${Errors}
    StrCpy ${VARIABLE} 1
  ${EndIf}
!macroend

!macro UseUserRegistry
  SetShellVarContext current
  ${If} ${RunningX64}
    SetRegView 64
  ${EndIf}
!macroend

; Ends without doing the rest, and never as if it had gone well
!macro Stop TEXT
  !ifndef __UNINSTALL__
    Call PutBack
  !endif
  ${If} ${Silent}
    !insertmacro SayInConsole "${TEXT}$\n"
  ${EndIf}
  Abort "${TEXT}"
!macroend

!macro StopIfErrors TEXT
  ${If} ${Errors}
    !insertmacro Stop "${TEXT}"
  ${EndIf}
!macroend

; As its tray says it, in its two languages
!define HOW_TO_QUIT "Closing its window only hides it: right-click its icon next to the clock and choose Quit (Salir in Spanish)"

; Goes on once the Conduit in $INSTDIR is closed. It closes none: a file in use doesn't say for sure by whom, and it may be
; by another account. An update may get here just before Conduit ends, so it gives it 10 seconds before it asks.
!macro WaitUntilClosed
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    StrCpy $1 0
    ${Do}
      ClearErrors
      ; Windows lets nobody write in a program that's running. This writes nothing.
      FileOpen $0 "$INSTDIR\${EXE}" a
      ${IfNot} ${Errors}
        FileClose $0
        ${ExitDo}
      ${EndIf}
      ${If} $UpdateMode = 1
      ${AndIf} $1 < 20
        IntOp $1 $1 + 1
        Sleep 500
      ${ElseIf} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${PRODUCTNAME} is in use, maybe by another account.$\n$\n${HOW_TO_QUIT}. Then click Retry." /SD IDCANCEL IDRETRY`
        ; It looks again
      ${Else}
        !insertmacro Stop "${PRODUCTNAME} is in use. ${HOW_TO_QUIT}, then try again. Nothing has changed on this computer"
      ${EndIf}
    ${Loop}
  ${EndIf}
!macroend

; Sets $Installed by what an installer wrote, up to 0.3.0 too: two values with the same directory. One alone, which is what's
; left if it was cut, says nothing about whose the files there are, so with files it can't be told. Nor does the directory in
; PRODUCTKEY: once Conduit is uninstalled it's still there, as the one to offer the next time.
!macro ReadInstalled
  ReadRegStr $1 HKCU "${UNINSTKEY}" "InstallLocation"
  ReadRegStr $2 HKCU "${UNINSTKEY}" "UninstallString"
  ${If} $1 != ""
    ; Without its quotes
    StrCpy $Installed $1 -1 1
  ${Else}
    ; Nor `\uninstall.exe`
    StrCpy $Installed $2 -15 1
  ${EndIf}
  ${If} $1 != ""
  ${AndIf} $1 != '"$Installed"'
    StrCpy $Installed "?"
  ${ElseIf} $2 != ""
  ${AndIf} $2 != '"$Installed\uninstall.exe"'
    StrCpy $Installed "?"
  ${ElseIf} $Installed != ""
    ${If} $1 == ""
    ${OrIf} $2 == ""
      StrCpy $0 $Installed
      StrCpy $Installed ""
      ${If} ${FileExists} "$0\${EXE}"
      ${OrIf} ${FileExists} "$0\uninstall.exe"
        StrCpy $Installed "?"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro TrimBackslash VARIABLE
  StrCpy $0 ${VARIABLE} 1 -1
  ${If} $0 == "\"
    StrCpy ${VARIABLE} ${VARIABLE} -1
  ${EndIf}
!macroend

; Sets $0 to 1 if $Installed is that directory. Either may have a backslash at the end.
!macro IsInstalledIn DIRECTORY
  StrCpy $1 $Installed
  StrCpy $2 ${DIRECTORY}
  !insertmacro TrimBackslash $1
  !insertmacro TrimBackslash $2
  StrCpy $0 0
  ${If} $1 != ""
  ${AndIf} $1 == $2
    StrCpy $0 1
  ${EndIf}
!macroend

; All it writes in the registry. The first two say that there's a Conduit in that directory (`ReadInstalled`).
!macro EachValue DO
  !insertmacro ${DO} InstallLocation Str "${UNINSTKEY}" "InstallLocation" "$\"$INSTDIR$\""
  !insertmacro ${DO} UninstallString Str "${UNINSTKEY}" "UninstallString" "$\"$INSTDIR\uninstall.exe$\""
  !insertmacro ${DO} Directory Str "${PRODUCTKEY}" "" $INSTDIR
  !insertmacro ${DO} MainBinaryName Str "${UNINSTKEY}" "MainBinaryName" "${EXE}"
  !insertmacro ${DO} DisplayName Str "${UNINSTKEY}" "DisplayName" "${PRODUCTNAME}"
  !insertmacro ${DO} DisplayIcon Str "${UNINSTKEY}" "DisplayIcon" "$\"$INSTDIR\${EXE}$\""
  !insertmacro ${DO} Publisher Str "${UNINSTKEY}" "Publisher" "${PUBLISHER}"
  !insertmacro ${DO} NoModify DWORD "${UNINSTKEY}" "NoModify" 1
  !insertmacro ${DO} NoRepair DWORD "${UNINSTKEY}" "NoRepair" 1
  !insertmacro ${DO} EstimatedSize DWORD "${UNINSTKEY}" "EstimatedSize" ${SIZE}
  !insertmacro ${DO} DisplayVersion Str "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
!macroend

!macro DeclareValue ID KIND KEY NAME DATA
  Var Had${ID}
  Var Old${ID}
!macroend

!define TYPE_Str 1 ; REG_SZ
!define TYPE_DWORD 4 ; REG_DWORD

; Sets $0 to what Windows answers about a value, 0 if it's there and 2 (ERROR_FILE_NOT_FOUND) if it isn't, and $1 to its
; type. `ReadRegStr` gives the same error for one that isn't there, one that it can't read and one of another type.
!macro QueryValue KEY NAME
  StrCpy $1 ""
  ; HKEY_CURRENT_USER, and RRF_RT_ANY | RRF_SUBKEY_WOW6464KEY | RRF_NOEXPAND
  System::Call 'advapi32::RegGetValueW(p 0x80000001, w "${KEY}", w "${NAME}", i 0x1001FFFF, *i .r1, p 0, p 0) i .r0'
!macroend

!macro SaveValue ID KIND KEY NAME DATA
  StrCpy $Had${ID} 0
  !insertmacro QueryValue "${KEY}" "${NAME}"
  ${If} $0 != 2
    StrCpy $Had${ID} 1
    ClearErrors
    ReadReg${KIND} $Old${ID} HKCU "${KEY}" "${NAME}"
    ${If} ${Errors}
    ${OrIf} $0 != 0
    ${OrIf} $1 != ${TYPE_${KIND}}
      !insertmacro Stop "There's something in HKCU\${KEY} that can't be read or isn't as ${PRODUCTNAME} writes it. Nothing has changed on this computer"
    ${EndIf}
  ${EndIf}
!macroend

!macro WriteValue ID KIND KEY NAME DATA
  WriteReg${KIND} HKCU "${KEY}" "${NAME}" "${DATA}"
  !insertmacro StopIfErrors "Failed to register ${PRODUCTNAME} in Windows"
!macroend

!macro PutBackValue ID KIND KEY NAME DATA
  ClearErrors
  ${If} $Had${ID} = 1
    WriteReg${KIND} HKCU "${KEY}" "${NAME}" $Old${ID}
  ${Else}
    DeleteRegValue HKCU "${KEY}" "${NAME}"
    ; It's an error too if there was none, so it looks at what's left
    !insertmacro QueryValue "${KEY}" "${NAME}"
    ClearErrors
    ${If} $0 != 2
      SetErrors
    ${EndIf}
  ${EndIf}
  ${If} ${Errors}
    StrCpy $PutBackFailed 1
  ${EndIf}
!macroend

; The directory stays, as the one to offer the next time
!macro DeleteValue ID KIND KEY NAME DATA
  !if "${ID}" != "Directory"
    DeleteRegValue HKCU "${KEY}" "${NAME}"
    !insertmacro QueryValue "${KEY}" "${NAME}"
    ${If} $0 != 2
      !insertmacro Stop "${PRODUCTNAME} is deleted, but not all that it wrote in HKCU\${KEY}"
    ${EndIf}
  !endif
!macroend

!insertmacro EachValue DeclareValue

!macro SayInConsole TEXT
  System::Call 'kernel32::AttachConsole(i -1) i .r0'
  ${If} $0 <> 0
    System::Call 'kernel32::GetStdHandle(i -11) p .r0'
    FileWrite $0 "${TEXT}"
  ${EndIf}
!macroend

; Sets $0 to 1 if $Shortcut opens the Conduit in this directory
!macro IsOwnShortcut
  StrCpy $3 0
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '("$Shortcut",${STGM_READ})'
      ${IShellLink::GetPath} $0 '(.r2,${MAX_PATH},0,${SLGP_RAWPATH})'
      ${If} $2 == "$INSTDIR\${EXE}"
        StrCpy $3 1
      ${EndIf}
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
  StrCpy $0 $3
!macroend
!define /ifndef MAX_PATH 260
!define /ifndef SLGP_RAWPATH 4

; With the AppUserModelID, Windows knows that the shortcut and the notifications are of the same app
!macro SetShortcutId
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '("$Shortcut",${STGM_READWRITE})'
      ${IUnknown::QueryInterface} $0 '("${IID_IPropertyStore}",.r2)'
      ${If} $2 P<> 0
        System::Call 'Oleaut32::SysAllocString(w "${BUNDLEID}") p.r3'
        System::Call '*${SYSSTRUCT_PROPERTYKEY}(${PKEY_AppUserModel_ID})p.r4'
        System::Call '*${SYSSTRUCT_PROPVARIANT}(${VT_BSTR},,&i${NSIS_PTR_SIZE} $3)p.r5'
        ${IPropertyStore::SetValue} $2 '($4,$5)'
        System::Call 'Oleaut32::SysFreeString(p r3)'
        System::Free $4
        System::Free $5
        ${IPropertyStore::Commit} $2 ""
        ${IUnknown::Release} $2 ""
        ${IPersistFile::Save} $1 '("$Shortcut",1)'
      ${EndIf}
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
!macroend

; What the taskbar and the Start menu remember of it
!macro ForgetId
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_DestinationList} ${IID_ICustomDestinationList} r1 ""
  ${If} $1 P<> 0
    ${ICustomDestinationList::DeleteList} $1 '("${BUNDLEID}")'
    ${IUnknown::Release} $1 ""
  ${EndIf}
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ApplicationDestinations} ${IID_IApplicationDestinations} r1 ""
  ${If} $1 P<> 0
    ${IApplicationDestinations::SetAppID} $1 '("${BUNDLEID}")i.r0'
    ${If} $0 >= 0
      ${IApplicationDestinations::RemoveAllDestinations} $1 ''
    ${EndIf}
    ${IUnknown::Release} $1 ""
  ${EndIf}
!macroend

; `IStartMenuPinnedList` is how an uninstaller takes a shortcut out of the taskbar and the Start menu before it deletes it
!macro UnpinShortcut
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_StartMenuPin} ${IID_IStartMenuPinnedList} r0 ""
  ${If} $0 P<> 0
    System::Call 'SHELL32::SHCreateItemFromParsingName(w "$Shortcut", p 0, g "${IID_IShellItem}", *p 0 r1)'
    ${If} $1 P<> 0
      ${IStartMenuPinnedList::RemoveFromList} $0 '(r1)'
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
!macroend

!macro DeleteOwnShortcut PATH
  StrCpy $Shortcut "${PATH}"
  !insertmacro IsOwnShortcut
  ${If} $0 = 1
    !insertmacro UnpinShortcut
    Delete "$Shortcut"
  ${EndIf}
!macroend

Function .onInit
  !insertmacro ReadOption "/P" $PassiveMode
  !insertmacro ReadOption "/NS" $NoShortcutMode
  !insertmacro ReadOption "/UPDATE" $UpdateMode
  !insertmacro UseUserRegistry

  ; First /D=, then where it is, then where it was, and then its own
  ${If} $INSTDIR == "${NO_DIRECTORY}"
    StrCpy $INSTDIR "$LOCALAPPDATA\${PRODUCTNAME}"
    ReadRegStr $0 HKCU "${PRODUCTKEY}" ""
    ${If} $0 != ""
      StrCpy $INSTDIR $0
    ${EndIf}
    !insertmacro ReadInstalled
    ${If} $Installed != ""
      StrCpy $INSTDIR $Installed
    ${EndIf}
  ${EndIf}
FunctionEnd

; It refuses an old Windows with this, before any page and in the first section
!insertmacro NSIS_HOOK_PREFINISHPAGE

; Sets $6 to what Windows says about the session this runs in, or to nothing
!macro ReadSession CLASS
  StrCpy $6 ""
  System::Call 'wtsapi32::WTSQuerySessionInformationW(p 0, i -1, i ${CLASS}, *p 0 .r4, *i .r5) i .r0'
  ${If} $0 <> 0
  ${AndIf} $4 P<> 0
    System::Call 'kernel32::lstrcpynW(w .r6, p r4, i ${NSIS_MAX_STRLEN})'
    System::Call 'wtsapi32::WTSFreeMemory(p r4)'
  ${EndIf}
!macroend

; The files and the registry are of the account that runs this. With permissions of an administrator, that may be another one
; whose password was given, so it has to be the one of the session. An update shows it too: it was the user who asked for it.
!macro RefuseOtherAccountOf UN
Function ${UN}RefuseOtherAccount
  System::Call 'shell32::IsUserAnAdmin() i .r0'
  ; Not a number: without an answer it says `error`
  ${If} $0 == 0
    Return
  ${EndIf}
  StrCpy $IsAdministrator 1

  !insertmacro ReadSession 7 ; WTSDomainName
  StrCpy $2 $6
  !insertmacro ReadSession 5 ; WTSUserName
  StrCpy $3 $6
  ; NameSamCompatible: domain\user
  StrCpy $1 ""
  System::Call 'secur32::GetUserNameExW(i 2, w .r1, *i ${NSIS_MAX_STRLEN})'
  ${If} $2 != ""
  ${AndIf} $3 != ""
  ${AndIf} $1 == "$2\$3"
    Return
  ${EndIf}

  ${If} ${Silent}
    !insertmacro SayInConsole "${PRODUCTNAME} can't tell whether this account is the one that's signed in. Nothing has changed on this computer.$\n"
  ${EndIf}
  MessageBox MB_OK|MB_ICONSTOP "${PRODUCTNAME} is only installed for your own account, and with these administrator permissions it can't tell whether this one is yours. Nothing has changed on this computer.$\n$\nOpen this program, or ${PRODUCTNAME}, again without administrator permissions." /SD IDOK
  ; ERROR_ACCESS_DENIED
  SetErrorLevel 5
  Quit
FunctionEnd
!macroend
!insertmacro RefuseOtherAccountOf ""
!insertmacro RefuseOtherAccountOf "un."

; After the Windows is checked, and before the page that can uninstall
Function BeforePages
  Call RefuseOtherAccount
  Call SkipIfPassive
FunctionEnd

; Moves the previous files to a new directory, next to them so that it's only a change of name
Function SetApart
  ClearErrors
  GetTempFileName $Backup "$INSTDIR"
  !insertmacro StopIfErrors "Failed to write in $INSTDIR"
  Delete "$Backup"
  CreateDirectory "$Backup"
  !insertmacro StopIfErrors "Failed to write in $INSTDIR"

  ${If} ${FileExists} "$INSTDIR\${EXE}"
    Rename "$INSTDIR\${EXE}" "$Backup\${EXE}"
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\uninstall.exe"
    Rename "$INSTDIR\uninstall.exe" "$Backup\uninstall.exe"
  ${EndIf}
  !insertmacro StopIfErrors "Failed to replace ${PRODUCTNAME}"
  StrCpy $IsWriting 1
FunctionEnd

; Deletes nothing that this run didn't write
!macro PutBackFile FILE
  ClearErrors
  ${If} ${FileExists} "$Backup\${FILE}"
    Delete "$INSTDIR\${FILE}"
    Rename "$Backup\${FILE}" "$INSTDIR\${FILE}"
  ${ElseIf} $IsWriting = 1
    Delete "$INSTDIR\${FILE}"
  ${EndIf}
  ${If} ${Errors}
    StrCpy $PutBackFailed 1
  ${EndIf}
!macroend

; Leaves the files and the registry as they were. What it can't put back stays where it is, and it says so.
Function PutBack
  ${If} $IsReplacing <> 1
    Return
  ${EndIf}
  StrCpy $IsReplacing 0

  ${If} $Backup != ""
    !insertmacro PutBackFile "${EXE}"
    !insertmacro PutBackFile "uninstall.exe"
    ; Only if it's empty
    RMDir "$Backup"
  ${EndIf}
  ; With files left, it has to know whose they are the next time
  ${If} $PutBackFailed <> 1
    !insertmacro EachValue PutBackValue
  ${EndIf}

  ${If} $PutBackFailed = 1
    ${If} ${Silent}
      !insertmacro SayInConsole "The previous ${PRODUCTNAME} couldn't be put back whole. If $Backup is there, it has what's left of it$\n"
    ${EndIf}
    MessageBox MB_OK|MB_ICONSTOP "The previous ${PRODUCTNAME} couldn't be put back whole. Install it again.$\n$\nIf $Backup is there, it has what's left of the previous one, and nothing will delete it." /SD IDOK
  ${EndIf}
FunctionEnd

; `File` ends by itself if it can't write: this comes next
Function .onInstFailed
  Call PutBack
FunctionEnd

; What's there isn't registered as installed, so nobody can tell whose it is
!macro StopIfUnknown DIRECTORY
  !insertmacro IsInstalledIn ${DIRECTORY}
  ${If} $0 <> 1
  ${AndIf} ${DIRECTORY} != ""
    ${If} ${FileExists} "${DIRECTORY}\${EXE}"
    ${OrIf} ${FileExists} "${DIRECTORY}\uninstall.exe"
      !insertmacro Stop "There are files in ${DIRECTORY} that may not be of ${PRODUCTNAME}, so they stay as they are. Move them, and try again. Nothing has changed on this computer"
    ${EndIf}
  ${EndIf}
!macroend

Section Install
  Call RefuseOtherAccount

  ; Before anything changes
  !insertmacro EachValue SaveValue
  !insertmacro ReadInstalled
  ${If} $Installed == "?"
    !insertmacro Stop "It can't be told where ${PRODUCTNAME} is installed: in HKCU\${UNINSTKEY}, InstallLocation and UninstallString don't agree, or one is missing and there are files where the other says. Nothing has changed on this computer"
  ${EndIf}
  !insertmacro IsInstalledIn $INSTDIR
  ${If} $0 <> 1
  ${AndIf} $Installed != ""
    !insertmacro Stop "${PRODUCTNAME} is installed in $Installed. Update it there, or uninstall it first to choose another directory. Nothing has changed on this computer"
  ${EndIf}
  !insertmacro StopIfUnknown $INSTDIR
  ; After this, nobody would look there again
  !insertmacro StopIfUnknown $OldDirectory

  ; Nobody chose them again, and the user may have deleted them
  ${If} $HadUninstallString = 1
    ${If} $PassiveMode = 1
    ${OrIf} ${Silent}
      StrCpy $NoShortcutMode 1
    ${EndIf}
  ${EndIf}

  !insertmacro WaitUntilClosed
  ClearErrors
  SetOutPath $INSTDIR
  !insertmacro StopIfErrors "Failed to create $INSTDIR"

  StrCpy $IsReplacing 1
  ; Before the files: if it's cut, the next run knows whose they are
  !insertmacro EachValue WriteValue
  Call SetApart

  File "/oname=${EXE}" "${EXECUTABLE}"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  !insertmacro StopIfErrors "Failed to write the uninstaller of ${PRODUCTNAME}"

  ; From here on nothing goes back
  StrCpy $IsReplacing 0
  Delete "$Backup\${EXE}"
  Delete "$Backup\uninstall.exe"
  RMDir "$Backup"

  StrCpy $Shortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  Call CreateOwnShortcut
  ; Nobody will see the page that offers it
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    Call CreateDesktopShortcut
  ${EndIf}

  ${If} $PassiveMode = 1
    SetAutoClose true
  ${EndIf}
SectionEnd

Function CreateDesktopShortcut
  StrCpy $Shortcut "$DESKTOP\${PRODUCTNAME}.lnk"
  Call CreateOwnShortcut
FunctionEnd

; One that's already Conduit's stays as the user has it, and an update brings back none that they deleted
Function CreateOwnShortcut
  !insertmacro IsOwnShortcut
  ${If} $0 = 1
  ${OrIf} $UpdateMode = 1
  ${OrIf} $NoShortcutMode = 1
    Return
  ${EndIf}
  CreateShortcut "$Shortcut" "$INSTDIR\${EXE}"
  !insertmacro SetShortcutId
FunctionEnd

; Only once everything went well
Function .onInstSuccess
  ; By hand, the last page asks
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    ${GetOptions} $CMDLINE "/R" $0
    ${IfNot} ${Errors}
      Call ReadArguments
      Call OpenConduit
    ${EndIf}
  ${EndIf}
FunctionEnd

Function OpenWithoutArguments
  StrCpy $R0 ""
  Call OpenConduit
FunctionEnd

; Sets $R0 to all that comes after /ARGS, as it came: `GetOptions` takes the quotes off both ends, which may be of two
; arguments. No path has a `/`, so the first one is the option.
Function ReadArguments
  StrCpy $R0 ""
  StrCpy $0 0
  ${Do}
    StrCpy $1 $CMDLINE 6 $0
    ${If} $1 == " /ARGS"
      IntOp $0 $0 + 7
      StrCpy $R0 $CMDLINE "" $0
      ${ExitDo}
    ${EndIf}
    IntOp $0 $0 + 1
  ${LoopUntil} $1 == ""
FunctionEnd

Function HideRunIfAdministrator
  ${If} $IsAdministrator = 1
    ; Unchecked, or it would still open it
    SendMessage $mui.FinishPage.Run ${BM_SETCHECK} ${BST_UNCHECKED} 0
    ShowWindow $mui.FinishPage.Run ${SW_HIDE}
    SendMessage $mui.FinishPage.Text ${WM_SETTEXT} 0 "STR:${PRODUCTNAME} is installed. This installer has administrator permissions, so it doesn't open it. Please open it yourself."
  ${EndIf}
FunctionEnd

; Opens Conduit with the arguments in $R0, as this installer runs
Function OpenConduit
  ${If} $IsAdministrator = 1
    ${If} ${Silent}
      !insertmacro SayInConsole "${PRODUCTNAME} ${VERSION} is installed, but not open: this installer has administrator permissions.$\n"
    ${EndIf}
    MessageBox MB_OK|MB_ICONINFORMATION "${PRODUCTNAME} ${VERSION} is installed. This installer has administrator permissions, so it doesn't open it. Please open it yourself." /SD IDOK
    Return
  ${EndIf}

  ClearErrors
  ExecShell "open" "$INSTDIR\${EXE}" "$R0"
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONEXCLAMATION "${PRODUCTNAME} ${VERSION} is installed, but it didn't open. Please open it yourself." /SD IDOK
    SetErrorLevel 2
  ${EndIf}
FunctionEnd

Function SkipIfPassive
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
FunctionEnd

; It updates where it is
Function SkipDirectory
  Call SkipIfPassive
  ${If} $Installed != ""
    Abort
  ${EndIf}
FunctionEnd

; Offers to install over the Conduit there is, or only to uninstall it
Function ShowExisting
  !insertmacro ReadInstalled
  ; An update has nobody to choose
  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
  ${OrIf} $Installed == ""
  ${OrIf} $Installed == "?"
    Abort
  ${EndIf}

  ReadRegStr $0 HKCU "${UNINSTKEY}" "DisplayVersion"
  ${If} $0 == ""
    StrCpy $0 0
  ${EndIf}
  ${VersionCompare} "${VERSION}" "$0" $0
  ${If} $0 = 0
    StrCpy $1 "${PRODUCTNAME} ${VERSION} is already installed."
    StrCpy $2 "Add/Reinstall components"
  ${ElseIf} $0 = 2
    StrCpy $1 "A newer version of ${PRODUCTNAME} is already installed! It is not recommended that you install an older version."
    StrCpy $2 "Replace it with ${VERSION}"
  ${Else}
    StrCpy $1 "An older version of ${PRODUCTNAME} is installed on your system."
    StrCpy $2 "Update it to ${VERSION}"
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Already Installed" "Choose the maintenance option to perform."

  nsDialogs::Create 1018
  Pop $3
  ${NSD_CreateLabel} 0 0 100% 24u "$1 Select the operation you want to perform and click Next to continue."
  Pop $3
  ${NSD_CreateRadioButton} 30u 50u -30u 8u $2
  Pop $FirstOption
  ${NSD_CreateRadioButton} 30u 70u -30u 8u "Uninstall ${PRODUCTNAME}"
  Pop $SecondOption
  ${If} $SecondWasChosen = 1
    ${NSD_Check} $SecondOption
  ${Else}
    ${NSD_Check} $FirstOption
  ${EndIf}
  ${NSD_SetFocus} $FirstOption
  nsDialogs::Show
FunctionEnd

; Whoever chooses to uninstall gets only that, and nothing is installed after it
Function LeaveExisting
  ${NSD_GetState} $SecondOption $SecondWasChosen
  ${If} $SecondWasChosen <> 1
    Return
  ${EndIf}

  ; The uninstaller would have them too, and it may be an old one
  ${If} $IsAdministrator = 1
    MessageBox MB_OK|MB_ICONINFORMATION "This installer has administrator permissions, so it doesn't open the uninstaller. Nothing has changed on this computer.$\n$\nUninstall ${PRODUCTNAME} from the installed apps of Windows."
    Abort
  ${EndIf}

  HideWindow
  ClearErrors
  ; With `_?=` it runs from where it is, so this can wait for it, and deletes neither itself nor its directory
  ExecWait '"$Installed\uninstall.exe" _?=$Installed' $ExitCode
  ${If} ${Errors}
    StrCpy $ExitCode 2
  ${EndIf}
  BringToFront

  ${If} $ExitCode <> 0
  ${OrIf} ${FileExists} "$Installed\${EXE}"
    ; With 1 the user cancelled it
    ${If} $ExitCode <> 1
      MessageBox MB_ICONEXCLAMATION "Unable to uninstall!"
    ${EndIf}
    Abort
  ${EndIf}

  Delete "$Installed\uninstall.exe"
  RMDir "$Installed"
  ${If} ${FileExists} "$Installed\uninstall.exe"
    MessageBox MB_OK|MB_ICONEXCLAMATION "${PRODUCTNAME} is uninstalled, but please delete $Installed\uninstall.exe yourself."
    Quit
  ${EndIf}
  MessageBox MB_OK|MB_ICONINFORMATION "${PRODUCTNAME} is uninstalled."
  Quit
FunctionEnd

Function un.onInit
  !insertmacro UseUserRegistry
  !insertmacro ReadOption "/P" $PassiveMode
  !insertmacro ReadOption "/UPDATE" $UpdateMode
  !insertmacro ReadOption "/DELETEAPPDATA" $DeleteData

  ; It opens nothing, so permissions of an administrator are fine for the account of the session. It asks for no Windows in
  ; particular: whatever is installed can be uninstalled.
  Call un.RefuseOtherAccount
  !insertmacro ReadInstalled
  !insertmacro IsInstalledIn $INSTDIR
  ${If} $0 <> 1
    MessageBox MB_OK|MB_ICONSTOP "This isn't the ${PRODUCTNAME} that's installed for this account. Nothing has changed on this computer.$\n$\nUninstall it from its own account, without administrator permissions." /SD IDOK
    ; ERROR_ACCESS_DENIED
    SetErrorLevel 5
    Quit
  ${EndIf}
FunctionEnd

Function un.SkipIfPassive
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
FunctionEnd

; NSIS's own page, with a check box under it
Function un.ShowConfirm
  FindWindow $0 "#32770" "" $HWNDPARENT
  System::Call 'user32::GetDpiForWindow(p r0) i .r1'
  IntOp $2 100 * $1
  IntOp $2 $2 / 96
  IntOp $3 400 * $1
  IntOp $3 $3 / 96
  IntOp $4 25 * $1
  IntOp $4 $4 / 96
  System::Call 'user32::CreateWindowExW(i ${__NSD_CheckBox_EXSTYLE}, w "${__NSD_CheckBox_CLASS}", w "Delete the browser data of version 0.3.0 and earlier", i ${__NSD_CheckBox_STYLE}, i 0, i r2, i r3, i r4, p r0, p 0, p 0, p 0) p .r5'
  StrCpy $DeleteDataCheckbox $5
  SendMessage $HWNDPARENT ${WM_GETFONT} 0 0 $0
  SendMessage $DeleteDataCheckbox ${WM_SETFONT} $0 1
  ${If} $DeleteData = 1
    ${NSD_Check} $DeleteDataCheckbox
  ${EndIf}
FunctionEnd

Function un.LeaveConfirm
  ${NSD_GetState} $DeleteDataCheckbox $DeleteData
FunctionEnd

; What says that it's installed goes last, so that it can be uninstalled again if it's cut or something fails
Section Uninstall
  !insertmacro WaitUntilClosed

  ClearErrors
  Delete "$INSTDIR\${EXE}"
  !insertmacro StopIfErrors "Failed to delete ${PRODUCTNAME}. It's still installed"

  ${If} $UpdateMode <> 1
    !insertmacro ForgetId
    !insertmacro DeleteOwnShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    !insertmacro DeleteOwnShortcut "$DESKTOP\${PRODUCTNAME}.lnk"
    ; What Conduit writes to start with the system
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
  ${EndIf}

  ${If} $DeleteData = 1
  ${AndIf} $UpdateMode <> 1
    ; What Conduit keeps, the devices and the preferences, is in `$APPDATA\Shoma`, which always stays
    RMDir /r "$APPDATA\${BUNDLEID}"
    RMDir /r "$LOCALAPPDATA\${BUNDLEID}"
    ${If} ${FileExists} "$APPDATA\${BUNDLEID}\*.*"
    ${OrIf} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\*.*"
      !insertmacro Stop "Some of the data of version 0.3.0 and earlier couldn't be deleted. Please uninstall ${PRODUCTNAME} again"
    ${EndIf}
  ${EndIf}

  ; With `_?=` it runs from here, and the installer that waits for it deletes it
  ${If} $EXEDIR != $INSTDIR
    ClearErrors
    Delete "$INSTDIR\uninstall.exe"
    !insertmacro StopIfErrors "Failed to delete $INSTDIR\uninstall.exe. Please uninstall it again"
  ${EndIf}
  RMDir "$INSTDIR"

  !insertmacro EachValue DeleteValue
  ; Whatever else is there stays, and so does the key then
  DeleteRegKey /ifempty HKCU "${UNINSTKEY}"

  ${If} $DeleteData = 1
  ${AndIf} $UpdateMode <> 1
    DeleteRegValue HKCU "${PRODUCTKEY}" ""
    DeleteRegKey /ifempty HKCU "${PRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "${PUBLISHERKEY}"
  ${EndIf}

  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    SetAutoClose true
  ${EndIf}
SectionEnd
