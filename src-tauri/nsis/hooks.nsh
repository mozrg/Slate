; Custom Slate NSIS visual & UX configuration
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_UNICON "${TAURIDIR}\icons\icon.ico"
!define MUI_HEADERIMAGE_UNBITMAP "${TAURIDIR}\nsis\header.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${TAURIDIR}\nsis\sidebar.bmp"
!define MUI_ABORTWARNING
!define MUI_INSTFILESPAGE_PROGRESSBAR "colored"
