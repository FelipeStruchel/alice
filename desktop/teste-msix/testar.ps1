# Instala o pacote de teste num Windows do GitHub e confere, de fora, o que o app fez de dentro.
param([string]$Pacote1, [string]$Pacote2)
$ErrorActionPreference = "Continue"
$R = $env:RESULTADOS
Start-Transcript -Path "$R\testar.txt" | Out-Null
function Titulo($t) { Write-Host "`n### $t" -ForegroundColor Cyan }

Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class Pacote {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern int GetPackageFullName(IntPtr h, ref uint n, StringBuilder s);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool b, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static string De(int pid) {
    IntPtr h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return "?";
    uint n = 1024; var s = new StringBuilder(1024); int r = GetPackageFullName(h, ref n, s); CloseHandle(h);
    return r == 0 ? s.ToString() : "(fora do pacote)";
  }
}
"@
function Processos {
  Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -like "*\.alice\*" -or $_.Name -eq "Alice.exe") } |
    ForEach-Object { "{0,-7} {1,-12} {2}  {3}" -f $_.ProcessId, $_.Name, [Pacote]::De([int]$_.ProcessId), ($_.ExecutablePath -replace [regex]::Escape($env:USERPROFILE), "~") }
}
function Foto($nome) {
  try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save("$R\$nome.png")
  } catch { "sem foto: $_" }
}
function Fora {
  "userData no lugar de sempre (%APPDATA%): " + (@(Get-ChildItem $env:APPDATA -Filter "*lice*" -EA SilentlyContinue | % Name) -join ", ")
  "userData na pasta do pacote: " + (@(Get-ChildItem "$env:LOCALAPPDATA\Packages\$($env:FAMILIA)\LocalCache" -Recurse -Depth 3 -Directory -EA SilentlyContinue | % { ($_.FullName -split "LocalCache")[-1] }) -join ", ")
  "pasta .alice: " + (Test-Path "$env:USERPROFILE\.alice") + ", " + [math]::Round((Get-ChildItem "$env:USERPROFILE\.alice" -Recurse -File -Force -EA SilentlyContinue | Measure-Object Length -Sum).Sum / 1MB) + " MB"
  "Alice no Run do registro: " + (@((Get-Item "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" -EA SilentlyContinue).Property | ? { $_ -like "*alice*" }).Count -gt 0)
  "tarefa de início no Windows: " + (Get-ItemProperty "HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData\$($env:FAMILIA)\AliceAoEntrar" -EA SilentlyContinue).State + " (2 = ligada)"
  "arquivo de teste no AppData visto de fora: " + (Test-Path "$env:LOCALAPPDATA\alice-teste-msix.txt")
  "arquivo de teste na pasta pessoal visto de fora: " + (Test-Path "$env:USERPROFILE\alice-teste-msix.txt")
  "arquivo gravado por um processo aberto pelo Windows, visto de fora: " + (Test-Path "$env:LOCALAPPDATA\alice-teste-fora.txt")
  "chave de teste no registro vista de fora: " + (Test-Path "HKCU:\Software\AliceTesteMsix")
}
function Saude { try { $p = Get-Content "$env:USERPROFILE\.alice\run\controle.json" | ConvertFrom-Json; $t = (Get-Content "$env:USERPROFILE\.alice\run\controle.token").Trim(); (Invoke-RestMethod "http://127.0.0.1:$($p.porta)/estado" -Headers @{Authorization = "Bearer $t" } -TimeoutSec 5).alice.estado } catch { "não responde" } }

Titulo "Windows"
Get-ComputerInfo -Property WindowsProductName, OsVersion, OsBuildNumber | Format-List | Out-String
"sessão: $((Get-Process -Id $PID).SessionId), interativa: $([Environment]::UserInteractive)"

Titulo "Assinatura e instalação"
Get-AuthenticodeSignature $Pacote1 | Format-List Status, StatusMessage, SignerCertificate | Out-String
try { Add-AppxPackage $Pacote1 -ErrorAction Stop; "instalou" } catch { "FALHOU: $_"; Stop-Transcript; exit 1 }
$p = Get-AppxPackage TesteDescartavel.Alice
$p | Format-List Name, Version, PackageFamilyName, SignatureKind, InstallLocation, Status | Out-String
$env:FAMILIA = $p.PackageFamilyName

Titulo "Abrir pelo menu Iniciar"
Start-Process "shell:AppsFolder\$($env:FAMILIA)!Alice"; Start-Sleep 15
Processos; Foto "0-aberto-pelo-iniciar"
Get-Process Alice -EA SilentlyContinue | Stop-Process -Force; Start-Sleep 2

Titulo "Instalação guiada e provas de dentro do pacote"
$atalho = "$env:LOCALAPPDATA\Microsoft\WindowsApps\alice-teste-msix.exe"
"atalho existe: $(Test-Path $atalho)"
node teste-msix\guia.mjs $atalho instalar 2>&1 | Out-Host

Titulo "Com o app fechado: a Alice continua ligada?"
"estado: $(Saude)"; Processos

Titulo "O que ficou onde, visto de fora"
Fora

Titulo "Protocolo alice:// (botão da notificação)"
Start-Process "alice://acao/abrir?abrir=%23/"; Start-Sleep 12; Processos | Select-String "Alice.exe" | Select-Object -First 2; Foto "4-pelo-protocolo"
Get-Process Alice -EA SilentlyContinue | Where-Object { $_.Path -like "*WindowsApps*" } | Stop-Process -Force; Start-Sleep 2

Titulo "Atualizar com o app aberto na bandeja (sem forçar)"
Start-Process "shell:AppsFolder\$($env:FAMILIA)!Alice"; Start-Sleep 10
$abertos = @(Get-Process Alice -EA SilentlyContinue | ? { $_.Path -like "*WindowsApps*" }).Count
"processos do app: $abertos; Alice: $(Saude)"
try { Add-AppxPackage $Pacote2 -ErrorAction Stop; "atualizou" } catch { "recusou: " + ($_.Exception.Message -split "`n")[0..3] }
"versão: $((Get-AppxPackage TesteDescartavel.Alice).Version)"

Titulo "Atualizar com o app aberto, forçando"
try { Add-AppxPackage $Pacote2 -ForceApplicationShutdown -ErrorAction Stop; "atualizou" } catch { "recusou: " + ($_.Exception.Message -split "`n")[0..3] }
Start-Sleep 5
"versão: $((Get-AppxPackage TesteDescartavel.Alice).Version); processos do app: $(@(Get-Process Alice -EA SilentlyContinue | ? { $_.Path -like '*WindowsApps*' }).Count); Alice: $(Saude)"

Titulo "Abrir a versão nova"
node teste-msix\guia.mjs $atalho conferir 2>&1 | Out-Host
"estado: $(Saude)"

Titulo "Desinstalar com a Alice ligada"
try { Remove-AppxPackage $((Get-AppxPackage TesteDescartavel.Alice).PackageFullName) -ErrorAction Stop; "desinstalou" } catch { "FALHOU: $_" }
Start-Sleep 3; "estado: $(Saude)"; Processos; Fora
Get-CimInstance Win32_Process | ? { $_.ExecutablePath -like "*\.alice\*" } | % { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue }
Stop-Transcript | Out-Null
