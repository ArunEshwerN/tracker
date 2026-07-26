$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

if (-not ("Whu.NativeMethods" -as [type])) {
    Add-Type @"
using System;
using System.Runtime.InteropServices;

namespace Whu
{
    public static class NativeMethods
    {
        [DllImport("user32.dll")]
        public static extern bool DestroyIcon(IntPtr handle);
    }
}
"@
}

$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$launcherPath = Join-Path $root "scripts\launch-whu.vbs"
$iconPath = Join-Path $root "whu.ico"
$wscriptPath = Join-Path $env:SystemRoot "System32\wscript.exe"

if (-not (Test-Path $launcherPath)) {
    throw "Could not find $launcherPath"
}

# ------------------------------------------------------------
# Draw the app icon: an ember aperture on a dark rounded square,
# matching public/icon.svg so the shortcut and the tab agree.
# ------------------------------------------------------------

$size = 256
$center = 128.0

$bitmap = New-Object System.Drawing.Bitmap $size, $size
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)

$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.Clear([System.Drawing.Color]::Transparent)

function New-RoundedPath {
    param(
        [System.Drawing.RectangleF]$Bounds,
        [float]$Diameter
    )

    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc($Bounds.X, $Bounds.Y, $Diameter, $Diameter, 180, 90)
    $path.AddArc($Bounds.Right - $Diameter, $Bounds.Y, $Diameter, $Diameter, 270, 90)
    $path.AddArc($Bounds.Right - $Diameter, $Bounds.Bottom - $Diameter, $Diameter, $Diameter, 0, 90)
    $path.AddArc($Bounds.X, $Bounds.Bottom - $Diameter, $Diameter, $Diameter, 90, 90)
    $path.CloseFigure()
    return $path
}

# --- body -----------------------------------------------------
$bodyBounds = New-Object System.Drawing.RectangleF 13, 13, 230, 230
$bodyPath = New-RoundedPath -Bounds $bodyBounds -Diameter 56

$bodyBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $bodyBounds,
    [System.Drawing.Color]::FromArgb(255, 27, 33, 48),
    [System.Drawing.Color]::FromArgb(255, 5, 6, 10),
    60.0
)

$graphics.FillPath($bodyBrush, $bodyPath)

# --- ember ring -----------------------------------------------
$ringBounds = New-Object System.Drawing.RectangleF 34, 34, 188, 188

$emberBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $ringBounds,
    [System.Drawing.Color]::FromArgb(255, 255, 178, 92),
    [System.Drawing.Color]::FromArgb(255, 223, 31, 78),
    55.0
)

$graphics.FillEllipse($emberBrush, $ringBounds)

# --- hexagonal opening ----------------------------------------
$hexRadius = 39.0
$hexPoints = @()
$outerPoints = @()

foreach ($step in 0..5) {
    $angle = [Math]::PI / 180.0 * (60.0 * $step)

    $hexPoints += New-Object System.Drawing.PointF(
        [float]($center + $hexRadius * [Math]::Cos($angle)),
        [float]($center + $hexRadius * [Math]::Sin($angle))
    )

    $outerPoints += New-Object System.Drawing.PointF(
        [float]($center + 96.0 * [Math]::Cos($angle)),
        [float]($center + 96.0 * [Math]::Sin($angle))
    )
}

$openingBrush = New-Object System.Drawing.SolidBrush(
    [System.Drawing.Color]::FromArgb(255, 7, 8, 13)
)

$graphics.FillPolygon($openingBrush, [System.Drawing.PointF[]]$hexPoints)

# --- blade separations ----------------------------------------
$bladePen = New-Object System.Drawing.Pen(
    [System.Drawing.Color]::FromArgb(255, 10, 12, 18),
    9.0
)
$bladePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$bladePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round

foreach ($step in 0..5) {
    $graphics.DrawLine($bladePen, $hexPoints[$step], $outerPoints[$step])
}

# --- play triangle --------------------------------------------
$playBrush = New-Object System.Drawing.SolidBrush(
    [System.Drawing.Color]::FromArgb(255, 253, 251, 247)
)

$triangle = [System.Drawing.PointF[]]@(
    (New-Object System.Drawing.PointF 114, 106),
    (New-Object System.Drawing.PointF 151, 128),
    (New-Object System.Drawing.PointF 114, 150)
)

$graphics.FillPolygon($playBrush, $triangle)

# --- save -----------------------------------------------------
$iconHandle = $bitmap.GetHicon()
$icon = [System.Drawing.Icon]::FromHandle($iconHandle)

$stream = [System.IO.File]::Open($iconPath, [System.IO.FileMode]::Create)
$icon.Save($stream)
$stream.Dispose()
$icon.Dispose()

[Whu.NativeMethods]::DestroyIcon($iconHandle) | Out-Null

$playBrush.Dispose()
$bladePen.Dispose()
$openingBrush.Dispose()
$emberBrush.Dispose()
$bodyBrush.Dispose()
$bodyPath.Dispose()
$graphics.Dispose()
$bitmap.Dispose()

# ------------------------------------------------------------
# Shortcuts
# ------------------------------------------------------------

$wshShell = New-Object -ComObject WScript.Shell

function New-WhuShortcut {
    param(
        [Parameter(Mandatory = $true)]
        [string]$ShortcutPath,

        [string]$Arguments = ""
    )

    $shortcut = $wshShell.CreateShortcut($ShortcutPath)
    $shortcut.TargetPath = $wscriptPath
    $shortcut.Arguments = "`"$launcherPath`" $Arguments".Trim()
    $shortcut.WorkingDirectory = $root
    $shortcut.IconLocation = "$iconPath,0"
    $shortcut.Description = "Open Watch History Ultimatum"
    $shortcut.Save()
}

$desktop = [Environment]::GetFolderPath("Desktop")
New-WhuShortcut -ShortcutPath (Join-Path $desktop "Watch History Ultimatum.lnk")

$programs = [Environment]::GetFolderPath("Programs")
New-WhuShortcut -ShortcutPath (Join-Path $programs "Watch History Ultimatum.lnk")

# ------------------------------------------------------------
# whu://open protocol, for the current Windows user only.
# ------------------------------------------------------------

$protocolRoot = "HKCU:\Software\Classes\whu"
$protocolCommandPath = Join-Path $protocolRoot "shell\open\command"

New-Item -Path $protocolRoot -Force | Out-Null
Set-Item -Path $protocolRoot -Value "URL:Watch History Ultimatum"

New-ItemProperty `
    -Path $protocolRoot `
    -Name "URL Protocol" `
    -Value "" `
    -PropertyType String `
    -Force | Out-Null

New-Item -Path $protocolCommandPath -Force | Out-Null
Set-Item -Path $protocolCommandPath -Value "`"$wscriptPath`" `"$launcherPath`" `"%1`""

Write-Host ""
Write-Host "Watch History Ultimatum launcher installed." -ForegroundColor Green
Write-Host ""
Write-Host "Desktop and Start Menu shortcut: Watch History Ultimatum"
Write-Host "Browser bookmark:                http://127.0.0.1:4173/"
Write-Host "Start-on-demand bookmark:        whu://open"
Write-Host ""
Write-Host "Stop WHU from the power button in the app's top bar, or run stop.bat."
Write-Host "If the project folder moves, run this setup again."
