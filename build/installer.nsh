; Guarantee a Desktop shortcut exists after every install or upgrade.
!macro customInstall
  ${ifNot} ${FileExists} "$DESKTOP\Video Workflow Planner.lnk"
    CreateShortCut "$DESKTOP\Video Workflow Planner.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${endIf}
!macroend
