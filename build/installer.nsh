; Foxy Management keeps one Desktop shortcut across the rename from Video Workflow Planner.
!macro customInstall
  ${ifNot} ${FileExists} "$DESKTOP\Foxy Management.lnk"
    CreateShortCut "$DESKTOP\Foxy Management.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${endIf}
  Delete "$DESKTOP\Video Workflow Planner.lnk"
  Delete "$SMPROGRAMS\Video Workflow Planner.lnk"
!macroend
