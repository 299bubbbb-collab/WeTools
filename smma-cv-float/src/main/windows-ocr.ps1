param(
  [Parameter(Mandatory = $true)][string]$Path,
  [string]$Lang = "zh-Hans"
)

$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}

[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime] | Out-Null

$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Path)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

$engine = $null
try {
  $language = New-Object Windows.Globalization.Language $Lang
  if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($language)) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
  }
} catch {}
if ($null -eq $engine) {
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}
if ($null -eq $engine) {
  throw "OCR engine unavailable (no language pack)"
}

$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

# 输出每行的文本 + 包围盒（像素坐标，相对图片左上角），便于上层做布局提取
$rows = @()
foreach ($line in $result.Lines) {
  $x = [int]::MaxValue
  $y = [int]::MaxValue
  $x2 = 0
  $y2 = 0
  $words = New-Object System.Collections.Generic.List[string]
  foreach ($w in $line.Words) {
    $r = $w.BoundingRect
    if ($r.X -lt $x) { $x = $r.X }
    if ($r.Y -lt $y) { $y = $r.Y }
    $ex = $r.X + $r.Width
    $ey = $r.Y + $r.Height
    if ($ex -gt $x2) { $x2 = $ex }
    if ($ey -gt $y2) { $y2 = $ey }
    $words.Add($w.Text)
  }
  if ($words.Count -gt 0) {
    if ($x -eq [int]::MaxValue) { $x = 0 }
    if ($y -eq [int]::MaxValue) { $y = 0 }
    $rows += [pscustomobject]@{ t = ($words -join ''); x = $x; y = $y; w = ($x2 - $x); h = ($y2 - $y) }
  }
}
if ($rows.Count -eq 0) {
  Write-Output "[]"
} else {
  @($rows) | ConvertTo-Json -Compress
}
