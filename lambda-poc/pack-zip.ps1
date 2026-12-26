Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$base = "C:\Users\yefan\aws-amplify-ideas\pull-the-plug\lambda-poc"
$zipPath = Join-Path $base "lambda-worker.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

$zipStream = [System.IO.File]::Create($zipPath)
$archive = New-Object System.IO.Compression.ZipArchive($zipStream, [System.IO.Compression.ZipArchiveMode]::Create, $false)

function Add-ZipFile {
  param([string]$FullPath, [string]$EntryName)
  $entry = $archive.CreateEntry($EntryName, [System.IO.Compression.CompressionLevel]::Fastest)
  $entry.ExternalAttributes = 0x81A40000
  $inStream = [System.IO.File]::OpenRead($FullPath)
  $outStream = $entry.Open()
  try {
    $inStream.CopyTo($outStream)
  } finally {
    $outStream.Dispose()
    $inStream.Dispose()
  }
}

$topFiles = @("package.json", "handler.mjs", "single-pass-worker.mjs", "ssrf-guard.mjs")
foreach ($f in $topFiles) {
  Add-ZipFile -FullPath (Join-Path $base $f) -EntryName $f
}

$skipPkgs = @("pngjs", "pixelmatch", "jpeg-js")
$nmRoot = Join-Path $base "node_modules"
$baseLen = $base.Length + 1
Get-ChildItem -Path $nmRoot -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring($baseLen).Replace('\', '/')
  $parts = $rel.Split('/')
  if ($parts.Length -ge 2 -and $skipPkgs -contains $parts[1]) { return }
  Add-ZipFile -FullPath $_.FullName -EntryName $rel
}

$archive.Dispose()
$zipStream.Dispose()

$sizeMb = [math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Output "ZIP_CREATED=$zipPath SIZE_MB=$sizeMb"

$verify = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$hasHandler = $null -ne ($verify.Entries | Where-Object { $_.FullName -eq "handler.mjs" })
$hasWorker = $null -ne ($verify.Entries | Where-Object { $_.FullName -eq "single-pass-worker.mjs" })
$hasChrom = $null -ne ($verify.Entries | Where-Object { $_.FullName -eq "node_modules/@sparticuz/chromium/package.json" })
$hasPngjs = $null -ne ($verify.Entries | Where-Object { $_.FullName -like "node_modules/pngjs/*" })
$backslashCount = ($verify.Entries | Where-Object { $_.FullName -match "\\" }).Count
$verify.Dispose()
Write-Output "HAS_HANDLER=$hasHandler HAS_WORKER=$hasWorker HAS_CHROMIUM=$hasChrom HAS_PNGJS=$hasPngjs BACKSLASH_ENTRIES=$backslashCount"
if (-not $hasHandler -or -not $hasWorker -or -not $hasChrom -or $hasPngjs -or $backslashCount -gt 0) {
  exit 1
}
