<#
Exports a CS2 map with its textures from your own copy of the game, for Strafelab's 3D view. For Windows.
It only reads the game's files. Everything it makes goes into one folder, and nothing gets installed.
It uses the Source 2 Viewer command line tool (MIT licensed, https://s2v.app), which it downloads and checks.

  powershell -ExecutionPolicy Bypass -File export-textures.ps1 -Map de_mirage
#>
param(
  [ValidatePattern('^\w+$')][string]$Map = 'de_mirage',
  [string]$Out = (Join-Path $env:USERPROFILE 'strafelab-textures'),
  # Folder that holds CS2, if Steam's own list doesn't lead to it. Example: D:\Steam\steamapps\common\Counter-Strike Global Offensive
  [string]$Game = '',
  # Longest side of a texture, in pixels.
  [int]$Size = 1024
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$version = '21.2'
$hash = 'BAF2C34A5D6A7B8424A9F67444823871BDF585F3A3BE8D1BD1C2E92974DA41BA'
$tool = Join-Path $Out 'source2viewer'
$cli = Join-Path $tool 'Source2Viewer-CLI.exe'
$work = Join-Path $Out $Map
$zip = Join-Path $Out "$Map.zip"
New-Item -ItemType Directory -Force $Out | Out-Null

if (-not (Test-Path $cli)) {
  Write-Host "Downloading Source 2 Viewer $version (68 MB)"
  $download = Join-Path $Out 'source2viewer.zip'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -UseBasicParsing "https://github.com/ValveResourceFormat/ValveResourceFormat/releases/download/$version/cli-windows-x64.zip" -OutFile $download
  if ((Get-FileHash $download -Algorithm SHA256).Hash -ne $hash) { throw 'The download is not the expected file, so it was not opened.' }
  Expand-Archive $download $tool -Force
  Remove-Item $download
}

if (Test-Path $work) { throw "$work already exists. Move or delete it first." }
New-Item -ItemType Directory $work | Out-Null
$package = if ($Game) { Join-Path $Game "game\csgo\maps\$Map.vpk" } else { "steam:730/game/csgo/maps/$Map.vpk" }
Write-Host "Reading $Map from CS2. This can take several minutes."
$log = Join-Path $Out "$Map.log"
& $cli -i $package -f "maps/$Map.vmap_c" -o (Join-Path $work "$Map.gltf") --gltf_export_format gltf --gltf_textures_adapt > $log
$model = Get-ChildItem $work -Filter '*.gltf' | Where-Object { $_.Name -notlike '*_physics*' } | Select-Object -First 1
if (-not $model) { throw "Source 2 Viewer made no map. Its messages are in $log" }

Write-Host 'Shrinking the textures'
Add-Type -AssemblyName System.Drawing
$jpeg = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$quality = New-Object Drawing.Imaging.EncoderParameters 1
$quality.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), ([long]82)
$small = Join-Path $work 'small'
New-Item -ItemType Directory $small | Out-Null
$count = 0
foreach ($file in Get-ChildItem $work -Filter '*.png') {
  # The 3D view uses colour only, not surface bumps or shine.
  if ($file.Name -match '_normal|_orm_|_rough|_metal' -and $file.Name -notmatch '_color') { continue }
  $image = [Drawing.Image]::FromFile($file.FullName)
  try {
    # 1.0 and not 1: with a whole number, PowerShell rounds the share to 0 and the texture becomes one pixel.
    $scale = [Math]::Min(1.0, $Size / [Math]::Max($image.Width, $image.Height))
    $w = [Math]::Max(1, [int]($image.Width * $scale))
    $h = [Math]::Max(1, [int]($image.Height * $scale))
    $seeThrough = [Drawing.Image]::IsAlphaPixelFormat($image.PixelFormat)
    $format = if ($seeThrough) { [Drawing.Imaging.PixelFormat]::Format32bppArgb } else { [Drawing.Imaging.PixelFormat]::Format24bppRgb }
    $copy = New-Object Drawing.Bitmap $w, $h, $format
    $draw = [Drawing.Graphics]::FromImage($copy)
    $draw.CompositingMode = 'SourceCopy'
    $draw.InterpolationMode = 'HighQualityBicubic'
    $draw.PixelOffsetMode = 'HighQuality'
    $edges = New-Object Drawing.Imaging.ImageAttributes
    $edges.SetWrapMode('TileFlipXY')
    $area = New-Object Drawing.Rectangle 0, 0, $w, $h
    $draw.DrawImage($image, $area, 0, 0, $image.Width, $image.Height, 'Pixel', $edges)
    $name = Join-Path $small $file.BaseName
    if ($seeThrough) { $copy.Save("$name.png", [Drawing.Imaging.ImageFormat]::Png) } else { $copy.Save("$name.jpg", $jpeg, $quality) }
    $draw.Dispose(); $copy.Dispose(); $edges.Dispose()
    $count++
  } finally { $image.Dispose() }
}

$bin = [IO.Path]::ChangeExtension($model.FullName, '.bin')
Copy-Item $model.FullName, $bin $small
if (Test-Path $zip) { Remove-Item $zip }
Compress-Archive (Join-Path $small '*') $zip
Write-Host "Done: $count textures, $([Math]::Round((Get-Item $zip).Length / 1MB)) MB in $zip"
