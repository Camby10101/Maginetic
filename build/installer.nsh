; Maginetic installer customisations, included by electron-builder's NSIS script.
; The .mgn association itself comes from "fileAssociations" in package.json.

!define MAGINETIC_PROGID "Maginetic.Image"

; ---------- wizard ----------
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to Maginetic ${VERSION}"
  !define MUI_WELCOMEPAGE_TEXT "This wizard will install Maginetic, a photo editor with a full pixel-art toolkit.$\r$\n$\r$\nMaginetic will be offered in the $\"Open with$\" menu for PNG, JPEG, GIF, BMP, WebP, QOI, PSD and Aseprite files, and becomes the default app for .mgn projects.$\r$\n$\r$\nYou can remove it any time with Help > Uninstall Maginetic inside the app, or from Windows Settings > Apps.$\r$\n$\r$\nClick Next to continue."
  !insertmacro MUI_PAGE_WELCOME
!macroend

; ---------- "Open with" for images ----------
!macro magineticOpenWith EXT
  WriteRegStr SHCTX "Software\Classes\${EXT}\OpenWithProgids" "${MAGINETIC_PROGID}" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" "${EXT}" ""
!macroend

!macro magineticRemoveOpenWith EXT
  DeleteRegValue SHCTX "Software\Classes\${EXT}\OpenWithProgids" "${MAGINETIC_PROGID}"
!macroend

!macro customInstall
  WriteRegStr SHCTX "Software\Classes\${MAGINETIC_PROGID}" "" "Image"
  WriteRegStr SHCTX "Software\Classes\${MAGINETIC_PROGID}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHCTX "Software\Classes\${MAGINETIC_PROGID}\shell\open" "FriendlyAppName" "${PRODUCT_NAME}"
  WriteRegStr SHCTX "Software\Classes\${MAGINETIC_PROGID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "${PRODUCT_NAME}"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$appExe" "%1"'
  !insertmacro magineticOpenWith ".png"
  !insertmacro magineticOpenWith ".apng"
  !insertmacro magineticOpenWith ".jpg"
  !insertmacro magineticOpenWith ".jpeg"
  !insertmacro magineticOpenWith ".gif"
  !insertmacro magineticOpenWith ".bmp"
  !insertmacro magineticOpenWith ".webp"
  !insertmacro magineticOpenWith ".qoi"
  !insertmacro magineticOpenWith ".psd"
  !insertmacro magineticOpenWith ".aseprite"
  !insertmacro magineticOpenWith ".ase"
  ; Tell Explorer the associations changed.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  !insertmacro magineticRemoveOpenWith ".png"
  !insertmacro magineticRemoveOpenWith ".apng"
  !insertmacro magineticRemoveOpenWith ".jpg"
  !insertmacro magineticRemoveOpenWith ".jpeg"
  !insertmacro magineticRemoveOpenWith ".gif"
  !insertmacro magineticRemoveOpenWith ".bmp"
  !insertmacro magineticRemoveOpenWith ".webp"
  !insertmacro magineticRemoveOpenWith ".qoi"
  !insertmacro magineticRemoveOpenWith ".psd"
  !insertmacro magineticRemoveOpenWith ".aseprite"
  !insertmacro magineticRemoveOpenWith ".ase"
  DeleteRegKey SHCTX "Software\Classes\${MAGINETIC_PROGID}"
  DeleteRegKey SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
!macroend
