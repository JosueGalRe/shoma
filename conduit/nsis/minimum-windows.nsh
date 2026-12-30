; The native window needs Windows 10 1809. The installer refuses an older one before it changes anything, the Conduit
; already installed included: with a window, before its first page, which may uninstall; silent, in its first section.
; `.onInit`, which goes before both, has no hook. Its flags are already read by then, so this reads none.
!define MUI_CUSTOMFUNCTION_GUIINIT RefuseOldWindows
Var WindowsBuild

!macro RefuseOlderThan BUILD
  GetWinVer $WindowsBuild Build
  IntCmpU $WindowsBuild ${BUILD} supported "" supported
  ; An update has nobody to answer
  IntCmp $PassiveMode 1 refuse
  MessageBox MB_OK|MB_ICONSTOP "${PRODUCTNAME} needs Windows 10 version 1809 or later. Nothing has changed on this computer." /SD IDOK
  refuse:
  ; ERROR_OLD_WIN_VERSION. After `Quit`, neither `/R` nor `.onInstSuccess` runs.
  SetErrorLevel 1150
  Quit
  supported:
!macroend

; Not for the finish page: it's the hook outside any function, after the template's variables and before its sections
!macro NSIS_HOOK_PREFINISHPAGE
  Function RefuseOldWindows
    !insertmacro RefuseOlderThan 17763
  FunctionEnd

  Section
    !insertmacro RefuseOlderThan 17763
  SectionEnd
!macroend
