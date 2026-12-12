param(
  [int]$Port = $(if ($env:PORT) { [int]$env:PORT } else { 8765 }),
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$Root = [System.IO.Path]::GetFullPath($PSScriptRoot)

$MimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
}

$listener = $null
$boundPort = $null

for ($p = $Port; $p -lt ($Port + 10); $p++) {
  $candidate = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p)
  try {
    $candidate.Start()
    $listener = $candidate
    $boundPort = $p
    break
  } catch {
    try { $candidate.Stop() } catch {}
  }
}

if (-not $listener) {
  Write-Error "Failed to bind ports $Port-$($Port + 9)."
  exit 1
}

function Send-HttpResponse {
  param(
    [System.IO.Stream]$Stream,
    [int]$StatusCode,
    [string]$StatusText,
    [string]$ContentType,
    [byte[]]$Body
  )
  $header = "HTTP/1.1 $StatusCode $StatusText`r`n" +
            "Content-Type: $ContentType`r`n" +
            "Content-Length: $($Body.Length)`r`n" +
            "Cache-Control: no-cache`r`n" +
            "Connection: close`r`n`r`n"
  $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
  $Stream.Write($headerBytes, 0, $headerBytes.Length)
  if ($Body.Length -gt 0) {
    $Stream.Write($Body, 0, $Body.Length)
  }
  $Stream.Flush()
}

$url = "http://127.0.0.1:$boundPort/"
Write-Host "Mountain Skyline & Celestial Simulator running at $url"
Write-Host "Press Ctrl+C or close this window to stop."

if (-not $NoBrowser) {
  Start-Process $url
}

try {
  while ($true) {
    $acceptTask = $listener.AcceptTcpClientAsync()
    while (-not $acceptTask.AsyncWaitHandle.WaitOne(200)) {
      # Keep loop interruptible by Ctrl+C
    }
    $client = $acceptTask.GetAwaiter().GetResult()
    try {
      $client.ReceiveTimeout = 5000
      $client.SendTimeout = 5000
      $stream = $client.GetStream()
      $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 4096, $true)
      $requestLine = $reader.ReadLine()
      if ([string]::IsNullOrWhiteSpace($requestLine)) {
        continue
      }
      # Drain request headers
      while ($true) {
        $line = $reader.ReadLine()
        if ($null -eq $line -or $line -eq '') { break }
      }

      $parts = $requestLine.Split(' ')
      $method = if ($parts.Length -ge 1) { $parts[0].ToUpperInvariant() } else { 'GET' }
      $target = if ($parts.Length -ge 2) { $parts[1] } else { '/' }

      if ($method -ne 'GET' -and $method -ne 'HEAD') {
        $body = [System.Text.Encoding]::UTF8.GetBytes('Method Not Allowed')
        Send-HttpResponse -Stream $stream -StatusCode 405 -StatusText 'Method Not Allowed' -ContentType 'text/plain; charset=utf-8' -Body $body
        continue
      }

      $pathOnly = ($target -split '\?')[0]
      $relPath = [System.Uri]::UnescapeDataString($pathOnly).TrimStart('/')
      if ([string]::IsNullOrEmpty($relPath)) {
        $relPath = 'index.html'
      }
      $relPath = $relPath -replace '/', '\'
      $fullPath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Root, $relPath))

      if (-not $fullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)) {
        $body = [System.Text.Encoding]::UTF8.GetBytes('Forbidden')
        Send-HttpResponse -Stream $stream -StatusCode 403 -StatusText 'Forbidden' -ContentType 'text/plain; charset=utf-8' -Body $body
      } elseif (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        $body = [System.Text.Encoding]::UTF8.GetBytes('Not Found')
        Send-HttpResponse -Stream $stream -StatusCode 404 -StatusText 'Not Found' -ContentType 'text/plain; charset=utf-8' -Body $body
      } else {
        $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
        $mime = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' }
        $body = if ($method -eq 'HEAD') { [byte[]]@() } else { [System.IO.File]::ReadAllBytes($fullPath) }
        Send-HttpResponse -Stream $stream -StatusCode 200 -StatusText 'OK' -ContentType $mime -Body $body
      }
    } catch {
      # Ignore transient client disconnects
    } finally {
      try { $client.Close() } catch {}
    }
  }
} finally {
  try { $listener.Stop() } catch {}
}
