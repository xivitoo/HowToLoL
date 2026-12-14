# Generates the 512x512 desktop icon (build/icon.png) for HowToLoL by XivIoT:
# Hextech dark-navy & gold hexagon with teal inner border and centered "HTL" monogram.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'build'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$outFile = Join-Path $outDir 'icon.png'

$size = 512
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$g.Clear([System.Drawing.Color]::Transparent)

function Get-HexPoints([float]$cx, [float]$cy, [float]$r) {
  $pts = New-Object 'System.Drawing.PointF[]' 6
  for ($i = 0; $i -lt 6; $i++) {
    $angle = [Math]::PI / 180.0 * (60 * $i - 90)
    $pts[$i] = [System.Drawing.PointF]::new($cx + $r * [Math]::Cos($angle), $cy + $r * [Math]::Sin($angle))
  }
  return ,$pts
}

$outer = Get-HexPoints 256 256 236
$inner = Get-HexPoints 256 256 184

$navyBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 1, 10, 19))
$innerBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 9, 20, 40))
$goldBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  [System.Drawing.Point]::new(0, 0),
  [System.Drawing.Point]::new(512, 512),
  [System.Drawing.Color]::FromArgb(255, 240, 230, 210),
  [System.Drawing.Color]::FromArgb(255, 120, 90, 40)
)
$goldPen = New-Object System.Drawing.Pen($goldBrush, 26)
$goldPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Miter
$tealPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 10, 200, 185), 12)
$tealPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Miter

$g.FillPolygon($navyBrush, $outer)
$g.DrawPolygon($goldPen, $outer)
$g.FillPolygon($innerBrush, $inner)
$g.DrawPolygon($tealPen, $inner)

$font = New-Object System.Drawing.Font('Segoe UI', 108, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 240, 230, 210))
$sf = New-Object System.Drawing.StringFormat
$sf.Alignment = [System.Drawing.StringAlignment]::Center
$sf.LineAlignment = [System.Drawing.StringAlignment]::Center
$g.DrawString('HTL', $font, $textBrush, [System.Drawing.RectangleF]::new(0, 4, $size, $size), $sf)

$bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Host "Generated $outFile (HTL)"
