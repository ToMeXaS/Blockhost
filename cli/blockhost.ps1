# Controls servers through the running Blockhost app. The app decides what is allowed.
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $utf8

function Stop-WithError([string]$message) {
    $stream = [Console]::OpenStandardError()
    $bytes = $utf8.GetBytes($message + "`n")
    $stream.Write($bytes, 0, $bytes.Length)
    exit 1
}

$words = @($args | Where-Object { $_ -ne '--force' })
$request = @{ command = $words[0] }
if ($words.Count -gt 1) { $request.server = $words[1] }
if ($words.Count -gt 2) { $request.text = $words[2..($words.Count - 1)] -join ' ' }
if ($request.command -eq 'send' -and $words.Count -eq 2 -and [Console]::IsInputRedirected) {
    $request.text = (New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)).ReadLine()
}
if ($args -contains '--force') { $request.force = $true }

$complete = switch ($request.command) {
    'status' { $true }
    'send' { $request.server -and $request.text }
    default { $request.server }
}
if (-not $complete) {
    Write-Output @'
Controls the servers that have "Let programs control it" turned on in Blockhost.

  blockhost status
  blockhost start "My server"
  blockhost stop "My server" [--force]
  blockhost restart "My server" [--force]
  blockhost send "My server" "say Hello"

--force goes ahead while players are online.
send reads the command from its input when you leave it out, which helps when it has quotes in it:

  echo tellraw @a {"text":"Hello"} | blockhost send "My server"
'@
    exit 1
}

$data = if ($env:BLOCKHOST_DATA) { $env:BLOCKHOST_DATA } else { Join-Path $env:APPDATA 'Blockhost' }
$notListening = 'Blockhost is not running, or no server has "Let programs control it" turned on.'
try {
    $address = [System.IO.File]::ReadAllText((Join-Path $data 'control.json')) | ConvertFrom-Json
    $pipe = New-Object System.IO.Pipes.NamedPipeClientStream('.', ($address.pipe -replace '^\\\\\.\\pipe\\', ''), [System.IO.Pipes.PipeDirection]::InOut)
    $pipe.Connect(3000)
} catch {
    Stop-WithError $notListening
}

$request.token = $address.token
$bytes = $utf8.GetBytes(($request | ConvertTo-Json -Compress) + "`n")
try {
    $pipe.Write($bytes, 0, $bytes.Length)
    $answer = (New-Object System.IO.StreamReader($pipe, $utf8)).ReadLine() | ConvertFrom-Json
} catch {
    $answer = $null
}
if (-not $answer) { Stop-WithError 'Blockhost closed the connection without an answer.' }
if (-not $answer.ok) { Stop-WithError $answer.message }
Write-Output $answer.message
