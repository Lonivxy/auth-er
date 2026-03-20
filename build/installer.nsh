!macro customInstall
  WriteRegStr HKCU "Software\Auth-ER" "InstallPath" "$INSTDIR"
  WriteRegStr HKCU "Software\Auth-ER" "Version" "${VERSION}"
  WriteRegDWORD HKCU "Software\Auth-ER" "RunOnStartup" 0
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Auth-ER"
!macroend
