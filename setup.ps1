<#
  TOEIC Lab 초기 설치 스크립트
  - Python 가상환경(backend\.venv) 생성 및 패키지 설치
  - 프론트엔드 패키지 설치 및 빌드
  - 데이터 폴더 생성 및 DB 마이그레이션
  사용: PowerShell에서  ./setup.ps1
#>
$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
Set-Location $Root

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

Step "실행 환경 확인"
$py = Get-Command python -ErrorAction SilentlyContinue
if (-not $py) { throw "Python 3.12 이상이 필요합니다. https://www.python.org 에서 설치 후 다시 실행하세요." }
$pyver = (& python -c "import sys; print('%d.%d' % sys.version_info[:2])")
if ([version]$pyver -lt [version]"3.12") { throw "Python 3.12 이상이 필요합니다 (현재 $pyver)." }
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw "Node.js 20 이상이 필요합니다. https://nodejs.org 에서 설치 후 다시 실행하세요." }
$nodever = (& node -p "process.versions.node.split('.')[0]")
if ([int]$nodever -lt 20) { throw "Node.js 20 이상이 필요합니다 (현재 $nodever)." }
Write-Host "Python $pyver / Node $(& node --version)"

Step "백엔드 가상환경 및 패키지 설치"
if (-not (Test-Path "$Root\backend\.venv\Scripts\python.exe")) {
  & python -m venv "$Root\backend\.venv"
  if ($LASTEXITCODE -ne 0) { throw "가상환경 생성 실패" }
}
$vpy = "$Root\backend\.venv\Scripts\python.exe"
& $vpy -m pip install --upgrade pip --quiet
& $vpy -m pip install -r "$Root\backend\requirements-dev.txt" --quiet
if ($LASTEXITCODE -ne 0) { throw "백엔드 패키지 설치 실패" }

Step "프론트엔드 패키지 설치 및 빌드"
Push-Location "$Root\frontend"
try {
  & npm ci --no-fund --no-audit
  if ($LASTEXITCODE -ne 0) { throw "npm ci 실패" }
  & npm run build
  if ($LASTEXITCODE -ne 0) { throw "프론트엔드 빌드 실패" }
} finally { Pop-Location }

Step "데이터 폴더 및 데이터베이스 준비"
New-Item -ItemType Directory -Force "$Root\data\backups" | Out-Null
New-Item -ItemType Directory -Force "$Root\data\vocabulary" | Out-Null
Push-Location "$Root\backend"
try {
  & $vpy -m app.migrate
  if ($LASTEXITCODE -ne 0) { throw "DB 마이그레이션 실패" }
} finally { Pop-Location }

Write-Host "`n설치 완료. ./start.ps1 로 실행하세요. (http://127.0.0.1:8000)" -ForegroundColor Green
