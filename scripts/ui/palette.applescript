-- Runs a VS Code command palette entry by its title: osascript palette.applescript "Developer: Reload Window"
on run argv
  tell application "System Events" to tell process "Code"
    set frontmost to true
    keystroke "p" using {command down, shift down}
    delay 1
    keystroke (item 1 of argv)
    delay 1
    key code 36
  end tell
end run
