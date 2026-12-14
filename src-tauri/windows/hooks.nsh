; HowToLoL by XivIoT — Windows NSIS installer hooks (Spanish & English).
; Guides the user clearly through setup and forces high-contrast text on Welcome and Finish pages.

!include "LogicLib.nsh"
!include "WinMessages.nsh"

!ifndef MUI_PAGE_CUSTOMFUNCTION_SHOW
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW _HTL_OnWelcomeShow
!endif

Function _HTL_OnWelcomeShow
  FindWindow $0 "#32770" "" $HWNDPARENT
  ${If} $0 != 0
    GetDlgItem $1 $0 1201
    GetDlgItem $2 $0 1202
    ${If} $1 != 0
      SetCtlColors $1 "000000" "FFFFFF"
    ${EndIf}
    ${If} $2 != 0
      SetCtlColors $2 "000000" "FFFFFF"
    ${EndIf}
    ${If} $LANGUAGE == 1034
    ${OrIf} $LANGUAGE == 3082
      ${If} $1 != 0
        SendMessage $1 ${WM_SETTEXT} 0 "STR:Bienvenido a la instalación de HowToLoL"
      ${EndIf}
      ${If} $2 != 0
        SendMessage $2 ${WM_SETTEXT} 0 "STR:Este asistente instalará HowToLoL 1.0.1 (by XivIoT) en tu equipo.$\r$\n$\r$\nEn el siguiente paso puedes dejar la carpeta recomendada o elegir una carpeta con permisos de escritura (por ejemplo, C:\Riot Games\HowToLoL) para guardar la base de datos y tus perfiles.$\r$\n$\r$\nPulsa Siguiente para continuar."
      ${EndIf}
    ${Else}
      ${If} $1 != 0
        SendMessage $1 ${WM_SETTEXT} 0 "STR:Welcome to HowToLoL Setup"
      ${EndIf}
      ${If} $2 != 0
        SendMessage $2 ${WM_SETTEXT} 0 "STR:This wizard will install HowToLoL 1.0.1 (by XivIoT) on your computer.$\r$\n$\r$\nIn the next step, keep the recommended folder or pick a writable location (for example, C:\Riot Games\HowToLoL) to store your database and profiles.$\r$\n$\r$\nClick Next to continue."
      ${EndIf}
    ${EndIf}
  ${EndIf}
FunctionEnd

Function _HTL_OnFinishShow
  FindWindow $0 "#32770" "" $HWNDPARENT
  ${If} $0 != 0
    GetDlgItem $1 $0 1201
    GetDlgItem $2 $0 1202
    GetDlgItem $3 $0 1203
    GetDlgItem $4 $0 1204
    ${If} $1 != 0
      SetCtlColors $1 "000000" "FFFFFF"
    ${EndIf}
    ${If} $2 != 0
      SetCtlColors $2 "000000" "FFFFFF"
    ${EndIf}
    ${If} $3 != 0
      SetCtlColors $3 "000000" "FFFFFF"
    ${EndIf}
    ${If} $4 != 0
      SetCtlColors $4 "000000" "FFFFFF"
    ${EndIf}
    ${If} $LANGUAGE == 1034
    ${OrIf} $LANGUAGE == 3082
      ${If} $1 != 0
        SendMessage $1 ${WM_SETTEXT} 0 "STR:Instalación completada"
      ${EndIf}
      ${If} $2 != 0
        SendMessage $2 ${WM_SETTEXT} 0 "STR:HowToLoL 1.0.1 (by XivIoT) se ha instalado correctamente.$\r$\n$\r$\nConsejo: usa League of Legends en modo Sin bordes o Ventana para ver el widget en partida.$\r$\n$\r$\nPulsa Finalizar para cerrar el asistente."
      ${EndIf}
    ${Else}
      ${If} $1 != 0
        SendMessage $1 ${WM_SETTEXT} 0 "STR:Setup Complete"
      ${EndIf}
      ${If} $2 != 0
        SendMessage $2 ${WM_SETTEXT} 0 "STR:HowToLoL 1.0.1 (by XivIoT) has been installed.$\r$\n$\r$\nTip: set League of Legends to Borderless or Windowed mode to view the in-game widget.$\r$\n$\r$\nClick Finish to exit Setup."
      ${EndIf}
    ${EndIf}
  ${EndIf}
FunctionEnd

!macro NSIS_HOOK_PREINSTALL
  ${If} $LANGUAGE == 1034
  ${OrIf} $LANGUAGE == 3082
    DetailPrint "Comprobando si HowToLoL está abierto..."
  ${Else}
    DetailPrint "Checking if HowToLoL is currently running..."
  ${EndIf}
  nsExec::Exec 'taskkill /F /IM "HowToLoL.exe"'
  Pop $0
  Sleep 250
  ${If} $LANGUAGE == 1034
  ${OrIf} $LANGUAGE == 3082
    DetailPrint "Instalando HowToLoL 1.0.1 (by XivIoT)..."
  ${Else}
    DetailPrint "Installing HowToLoL 1.0.1 (by XivIoT)..."
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $LANGUAGE == 1034
  ${OrIf} $LANGUAGE == 3082
    DetailPrint "HowToLoL instalado correctamente."
  ${Else}
    DetailPrint "HowToLoL installed successfully."
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  !ifndef MUI_PAGE_CUSTOMFUNCTION_SHOW
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW _HTL_OnFinishShow
  !endif
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $LANGUAGE == 1034
  ${OrIf} $LANGUAGE == 3082
    DetailPrint "Cerrando HowToLoL antes de desinstalar..."
  ${Else}
    DetailPrint "Closing HowToLoL before uninstalling..."
  ${EndIf}
  nsExec::Exec 'taskkill /F /IM "HowToLoL.exe"'
  Pop $0
  Sleep 250
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $LANGUAGE == 1034
  ${OrIf} $LANGUAGE == 3082
    DetailPrint "HowToLoL se ha desinstalado correctamente."
  ${Else}
    DetailPrint "HowToLoL has been uninstalled."
  ${EndIf}
!macroend
