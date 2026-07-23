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

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$launcherPath = Join-Path $root "launch-whu.vbs"
$iconPath = Join-Path $root "whu.ico"
$wscriptPath = Join-Path $env:SystemRoot "System32\wscript.exe"

if (-not (Test-Path $launcherPath)) {
    throw "Could not find $launcherPath"
}

# ------------------------------------------------------------
# Generate a local ICO file.
# ------------------------------------------------------------

$bitmap = New-Object System.Drawing.Bitmap 256, 256
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)

$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.TextRenderingHint =
    [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

$graphics.Clear([System.Drawing.Color]::Transparent)

$bounds = New-Object System.Drawing.Rectangle 4, 4, 248, 248

$roundedPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$diameter = 54

$roundedPath.AddArc(
    $bounds.X,
    $bounds.Y,
    $diameter,
    $diameter,
    180,
    90
)

$roundedPath.AddArc(
    $bounds.Right - $diameter,
    $bounds.Y,
    $diameter,
    $diameter,
    270,
    90
)

$roundedPath.AddArc(
    $bounds.Right - $diameter,
    $bounds.Bottom - $diameter,
    $diameter,
    $diameter,
    0,
    90
)

$roundedPath.AddArc(
    $bounds.X,
    $bounds.Bottom - $diameter,
    $diameter,
    $diameter,
    90,
    90
)

$roundedPath.CloseFigure()

$startColor = [System.Drawing.Color]::FromArgb(255, 255, 104, 121)
$endColor = [System.Drawing.Color]::FromArgb(255, 214, 43, 70)

$gradient = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $bounds,
    $startColor,
    $endColor,
    45.0
)

$graphics.FillPath($gradient, $roundedPath)

$darkBrush = New-Object System.Drawing.SolidBrush(
    [System.Drawing.Color]::FromArgb(235, 9, 11, 16)
)

$graphics.FillEllipse($darkBrush, 58, 44, 140, 140)

$triangle = [System.Drawing.PointF[]]@(
    (New-Object System.Drawing.PointF 111, 78),
    (New-Object System.Drawing.PointF 111, 150),
    (New-Object System.Drawing.PointF 170, 114)
)

$whiteBrush = New-Object System.Drawing.SolidBrush(
    [System.Drawing.Color]::White
)

$graphics.FillPolygon($whiteBrush, $triangle)

$font = New-Object System.Drawing.Font(
    "Segoe UI",
    27,
    [System.Drawing.FontStyle]::Bold,
    [System.Drawing.GraphicsUnit]::Pixel
)

$stringFormat = New-Object System.Drawing.StringFormat
$stringFormat.Alignment = [System.Drawing.StringAlignment]::Center
$stringFormat.LineAlignment = [System.Drawing.StringAlignment]::Center

$textRectangle = New-Object System.Drawing.RectangleF 24, 188, 208, 42

$graphics.DrawString(
    "WHU",
    $font,
    $whiteBrush,
    $textRectangle,
    $stringFormat
)

$iconHandle = $bitmap.GetHicon()
$icon = [System.Drawing.Icon]::FromHandle($iconHandle)

$stream = [System.IO.File]::Open(
    $iconPath,
    [System.IO.FileMode]::Create
)

$icon.Save($stream)
$stream.Dispose()
$icon.Dispose()

[Whu.NativeMethods]::DestroyIcon($iconHandle) | Out-Null

$stringFormat.Dispose()
$font.Dispose()
$whiteBrush.Dispose()
$darkBrush.Dispose()
$gradient.Dispose()
$roundedPath.Dispose()
$graphics.Dispose()
$bitmap.Dispose()

# ------------------------------------------------------------
# Shortcut helper.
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

# Desktop shortcut.
$desktop = [Environment]::GetFolderPath("Desktop")
New-WhuShortcut `
    -ShortcutPath (Join-Path $desktop "Watch History Ultimatum.lnk")

# Start Menu shortcut.
$programs = [Environment]::GetFolderPath("Programs")
New-WhuShortcut `
    -ShortcutPath (Join-Path $programs "Watch History Ultimatum.lnk")

# Start the hidden local server when the user signs in.
# $startup = [Environment]::GetFolderPath("Startup")
# New-WhuShortcut `
#     -ShortcutPath (Join-Path $startup "WHU Local Server.lnk") `
#     -Arguments "/server-only"

# ------------------------------------------------------------
# Register whu://open for browser bookmarks.
# This is installed only for the current Windows user.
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

$protocolCommand =
    "`"$wscriptPath`" `"$launcherPath`" `"%1`""

Set-Item -Path $protocolCommandPath -Value $protocolCommand

Write-Host ""
Write-Host "Watch History Ultimatum launcher installed." -ForegroundColor Green
Write-Host ""
Write-Host "Desktop shortcut:"
Write-Host "  Watch History Ultimatum"
Write-Host ""
Write-Host "Normal browser bookmark:"
Write-Host "  http://127.0.0.1:4173/"
Write-Host ""
Write-Host "Start-on-demand browser bookmark:"
Write-Host "  whu://open"
Write-Host ""
Write-Host "If the project folder is moved, run this setup again."
