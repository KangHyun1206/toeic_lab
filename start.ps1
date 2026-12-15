<#
  TOEIC Lab 실행 스크립트
    ./start.ps1             빌드된 화면 + API를 http://127.0.0.1:8000 에서 실행 (변경 시 자동 재빌드)
    ./start.ps1 -Dev        개발 모드: Vite(5173) + uvicorn --reload(8000)
    ./start.ps1 -NoBrowser  브라우저 자동 열기 끄기
  종료: 이 창에서 Ctrl+C
#>
param([switch]$Dev, [switch]$NoBrowser)
$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
$vpy = "$Root\backend\.venv\Scripts\python.exe"
if (-not (Test-Path $vpy)) { throw "설치가 필요합니다. 먼저 ./setup.ps1 을 실행하세요." }
if (-not (Test-Path "$Root\frontend\node_modules")) { throw "프론트엔드 패키지가 없습니다. 먼저 ./setup.ps1 을 실행하세요." }

if ($Dev) {
  Write-Host "개발 모드: 백엔드(8000)를 새 창에서, 프론트엔드(5173)를 이 창에서 실행합니다." -ForegroundColor Cyan
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\backend'; & '$vpy' -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"
  if (-not $NoBrowser) { Start-Job { Start-Sleep 4; Start-Process "http://127.0.0.1:5173" } | Out-Null }
  Set-Location "$Root\frontend"
  & npm run dev
  exit $LASTEXITCODE
}

# 프론트엔드 소스가 빌드보다 새로우면 다시 빌드
$dist = "$Root\frontend\dist\index.html"
$needBuild = -not (Test-Path $dist)
if (-not $needBuild) {
  $built = (Get-Item $dist).LastWriteTime
  $newer = Get-ChildItem "$Root\frontend\src", "$Root\frontend\index.html" -Recurse -File | Where-Object { $_.LastWriteTime -gt $built } | Select-Object -First 1
  if ($newer) { $needBuild = $true }
}
if ($needBuild) {
  Write-Host "프론트엔드를 빌드합니다..." -ForegroundColor Cyan
  Push-Location "$Root\frontend"
  try { & npm run build; if ($LASTEXITCODE -ne 0) { throw "빌드 실패" } } finally { Pop-Location }
}

Write-Host "TOEIC Lab: http://127.0.0.1:8000  (종료: Ctrl+C)" -ForegroundColor Green
if (-not $NoBrowser) { Start-Job { Start-Sleep 3; Start-Process "http://127.0.0.1:8000" } | Out-Null }
Set-Location "$Root\backend"
& $vpy -m uvicorn app.main:app --host 127.0.0.1 --port 8000
