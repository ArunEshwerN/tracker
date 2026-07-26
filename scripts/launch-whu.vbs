Option Explicit

' Starts WHU if it is not already listening, then opens the app.
' Pass /server-only to start the server without opening a browser.

Dim shell
Dim fileSystem
Dim scriptDir
Dim root
Dim serverScript
Dim appUrl
Dim healthUrl
Dim serverOnly
Dim argument
Dim exitCode
Dim attempt
Dim commandProcessor
Dim installCommand
Dim serverCommand

Set shell = CreateObject("WScript.Shell")
Set fileSystem = CreateObject("Scripting.FileSystemObject")

scriptDir = fileSystem.GetParentFolderName(WScript.ScriptFullName)
root = fileSystem.GetParentFolderName(scriptDir)
serverScript = fileSystem.BuildPath(scriptDir, "server.bat")

appUrl = "http://127.0.0.1:4173/"
healthUrl = appUrl & "api/health"

serverOnly = False

For Each argument In WScript.Arguments
  If LCase(CStr(argument)) = "/server-only" Then
    serverOnly = True
  End If
Next

If Not fileSystem.FileExists(serverScript) Then
  If Not serverOnly Then
    MsgBox "WHU could not find scripts\server.bat.", vbCritical, "Watch History Ultimatum"
  End If

  WScript.Quit 1
End If

shell.CurrentDirectory = root
commandProcessor = shell.ExpandEnvironmentStrings("%ComSpec%")

If Not IsWhuRunning(healthUrl) Then
  If Not fileSystem.FolderExists(fileSystem.BuildPath(root, "node_modules")) Then
    If serverOnly Then
      WScript.Quit 1
    End If

    installCommand = QuoteText(commandProcessor) & _
      " /d /s /c " & _
      QuoteText("npm.cmd install")

    exitCode = RunProcess(installCommand, 1, True)

    If exitCode <> 0 Then
      MsgBox "WHU could not install its Node dependencies.", vbCritical, "Watch History Ultimatum"
      WScript.Quit 1
    End If
  End If

  serverCommand = QuoteText(commandProcessor) & _
    " /d /s /c " & _
    QuoteText(QuoteText(serverScript))

  exitCode = RunProcess(serverCommand, 0, False)

  If exitCode = -1 Then
    If Not serverOnly Then
      MsgBox "WHU could not launch the server.", vbCritical, "Watch History Ultimatum"
    End If

    WScript.Quit 1
  End If

  For attempt = 1 To 80
    WScript.Sleep 500

    If IsWhuRunning(healthUrl) Then
      Exit For
    End If
  Next
End If

If Not IsWhuRunning(healthUrl) Then
  If Not serverOnly Then
    MsgBox "WHU could not start." & vbCrLf & vbCrLf & _
      "Check logs\server.log for details.", _
      vbCritical, _
      "Watch History Ultimatum"
  End If

  WScript.Quit 1
End If

If Not serverOnly Then
  exitCode = RunProcess(appUrl, 1, False)
End If

WScript.Quit 0


Function QuoteText(ByVal value)
  QuoteText = Chr(34) & CStr(value) & Chr(34)
End Function


Function RunProcess(ByVal commandText, ByVal windowStyle, ByVal waitForExit)
  Dim result

  On Error Resume Next

  result = shell.Run(commandText, windowStyle, waitForExit)

  If Err.Number <> 0 Then
    RunProcess = -1
    Err.Clear
  Else
    RunProcess = result
  End If

  On Error GoTo 0
End Function


Function IsWhuRunning(ByVal url)
  Dim request

  IsWhuRunning = False

  On Error Resume Next

  Set request = CreateObject("WinHttp.WinHttpRequest.5.1")

  request.SetTimeouts 500, 500, 700, 700
  request.Open "GET", url, False
  request.Send

  If Err.Number = 0 Then
    If request.Status = 200 Then
      If InStr(1, CStr(request.ResponseText), "whu", vbTextCompare) > 0 Then
        IsWhuRunning = True
      End If
    End If
  End If

  Set request = Nothing

  Err.Clear
  On Error GoTo 0
End Function
