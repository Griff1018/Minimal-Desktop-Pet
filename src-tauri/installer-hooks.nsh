; 安装时写入开机自启（当前用户）；卸载时移除开机自启，并询问是否连数据一起删掉（升级安装时不询问、不删除）
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "DesktopPetTodo" '"$INSTDIR\${MAINBINARYNAME}.exe"'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "DesktopPetTodo"
  ${If} $UpdateMode <> 1
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "要同时删除你的待办、课程表、设置、秘书台词和角色素材吗？$\r$\n$\r$\n选「否」会保留它们（在 %APPDATA%\desktop-pet-todo），以后重装还能接着用。" /SD IDNO IDNO petKeepData
      RMDir /r "$APPDATA\desktop-pet-todo"
    petKeepData:
  ${EndIf}
!macroend
