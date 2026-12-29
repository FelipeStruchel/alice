# Instala a Alice para o seu usuário no Windows, sem administrador e sem mexer no resto do sistema.
#
# Tudo fica em %USERPROFILE%\.alice (ou em $env:ALICE_HOME): o uv e o Python em runtimes\, o núcleo em nucleo\,
# o Node em runtimes\node. Nada entra no PATH, no registro nem em Arquivos de Programas; desinstalar é apagar
# a pasta. Cada download tem versão e hash fixos e é conferido antes de abrir.
#
#   powershell -ExecutionPolicy Bypass -File instalar.ps1                  # a versão oficial, ou a da main
#   powershell -ExecutionPolicy Bypass -File instalar.ps1 C:\pasta\alice    # uma cópia local, para testar um PR
#
# Este script vai ser chamado pelo app de PC (etapa 7c); pela linha de comando ele é o modo avançado.
param([string]$Fonte = "")

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$UvVersao = "0.14.0"
$PythonVersao = "3.13"
# A versão oficial é montada pelo GitHub (workflow "núcleo oficial") com o cliente do Google da Alice dentro; o
# código da main não traz esse arquivo, então sem ela o Google Agenda não aparece em Conectores.
$Oficial = "https://github.com/felipestruchel/alice/releases/download/nucleo-atual/alice-nucleo.tar.gz"
$Main = "https://github.com/felipestruchel/alice/archive/refs/heads/main.tar.gz"
if (-not $Fonte) { $Fonte = $env:ALICE_FONTE }
if (-not $Fonte) {
  try {
    # O endereço do arquivo redireciona para um link assinado que só aceita GET, então quem diz se o release existe
    # é a API do GitHub (404 cai no catch).
    Invoke-WebRequest -UseBasicParsing -Uri "https://api.github.com/repos/felipestruchel/alice/releases/tags/nucleo-atual" | Out-Null
    $Fonte = $Oficial
  } catch {
    $Fonte = $Main
  }
}
$Base = if ($env:ALICE_HOME) { $env:ALICE_HOME } else { Join-Path $env:USERPROFILE ".alice" }

switch ($env:PROCESSOR_ARCHITECTURE) {
  "AMD64" { $Alvo = "x86_64-pc-windows-msvc"; $Sha = "4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f" }
  "ARM64" { $Alvo = "aarch64-pc-windows-msvc"; $Sha = "8499027486706f43a068b484e8ff22cc2eafe84d9207da46de848832544ff404" }
  default { throw "este Windows ainda não tem instalador ($env:PROCESSOR_ARCHITECTURE)" }
}

# Tudo o que o uv e o Python baixam ou guardam fica dentro da pasta da Alice, e nada vai para o registro.
$env:UV_CACHE_DIR = Join-Path $Base "cache\uv"
$env:UV_PYTHON_INSTALL_DIR = Join-Path $Base "runtimes\python"
$env:UV_PYTHON_PREFERENCE = "only-managed"
$env:UV_NO_CONFIG = "1"
$env:UV_NO_MODIFY_PATH = "1"
$env:UV_TOOL_DIR = Join-Path $Base "runtimes\uv-ferramentas"
$env:UV_TOOL_BIN_DIR = Join-Path $Base "runtimes\uv-ferramentas\bin"
$env:PIP_DISABLE_PIP_VERSION_CHECK = "1"
$env:TEMP = Join-Path $Base "cache\tmp"  # nem os arquivos de trava do uv ficam na pasta temporária do Windows
$env:TMP = $env:TEMP

Write-Host "Instalando a Alice em $Base"
if (-not (Test-Path $Base)) {
  New-Item -ItemType Directory -Force -Path $Base | Out-Null
  # Só o seu usuário (e o SYSTEM) entram na pasta, e o que for criado dentro dela herda isso.
  $Sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  & icacls.exe $Base /inheritance:r /grant:r "*${Sid}:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "não consegui restringir $Base ao seu usuário" }
}

New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null

$UvPasta = Join-Path $Base "runtimes\uv\$UvVersao"
$Uv = Join-Path $UvPasta "uv.exe"
if (-not (Test-Path $Uv)) {
  Write-Host "  uv ${UvVersao}: baixando"
  $Tmp = Join-Path $Base "cache\baixando-uv"
  if (Test-Path $Tmp) { Remove-Item -Recurse -Force $Tmp }
  New-Item -ItemType Directory -Force -Path $Tmp, $UvPasta | Out-Null
  $Zip = Join-Path $Tmp "uv.zip"
  Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/astral-sh/uv/releases/download/$UvVersao/uv-$Alvo.zip" -OutFile $Zip
  if ((Get-FileHash -Algorithm SHA256 $Zip).Hash.ToLower() -ne $Sha) {
    Remove-Item -Recurse -Force $Tmp
    throw "o download do uv não confere com o hash fixo; nada foi instalado"
  }
  Expand-Archive -Path $Zip -DestinationPath (Join-Path $Tmp "x")
  Move-Item (Join-Path $Tmp "x\uv.exe") $Uv
  Remove-Item -Recurse -Force $Tmp
}
Write-Host "  uv ${UvVersao}: pronto"

function Rodar([string]$Exe, [string[]]$Argumentos) {
  & $Exe @Argumentos
  if ($LASTEXITCODE -ne 0) { throw "falhou: $Exe $($Argumentos -join ' ')" }
}

Write-Host "  Python ${PythonVersao}: instalando"
Rodar $Uv @("python", "install", $PythonVersao, "--no-bin", "--no-registry", "--quiet")

$Nucleo = Join-Path $Base "nucleo"
$Python = Join-Path $Nucleo "Scripts\python.exe"
if (-not (Test-Path $Python)) {
  Rodar $Uv @("venv", "--quiet", "--python", $PythonVersao, $Nucleo)
}
Write-Host "  núcleo: instalando de $Fonte"
# Com o extra do grafo (Graphiti e o driver do Neo4j): sem ele a Memória em grafo não roda numa instalação nova.
# Uma pasta local vira file:/// para caber no formato "alice[extra] @ endereço".
if (Test-Path -LiteralPath $Fonte) { $Origem = ([System.Uri](Resolve-Path -LiteralPath $Fonte).Path).AbsoluteUri } else { $Origem = $Fonte }
Rodar $Uv @("pip", "install", "--quiet", "--compile-bytecode", "--python", $Python, "--reinstall-package", "alice", "--refresh-package", "alice", "alice[grafo-gemini] @ $Origem")

Write-Host "  Node: instalando"
$env:ALICE_HOME = $Base
Rodar (Join-Path $Nucleo "Scripts\alice.exe") @("runtimes", "instalar") | Out-Null

Write-Host "Pronto. Para ligar a Alice: & `"$(Join-Path $Nucleo 'Scripts\alice.exe')`" iniciar"
