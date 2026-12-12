# Starts the FastAPI backend and the Next.js frontend (the self-hosted server version).
# For the browser-only version, just run "npm run dev" in frontend/ without NEXT_PUBLIC_API_URL.
$root = $PSScriptRoot

# ---- backend ----
$backend = Join-Path $root "backend"
if (-not (Test-Path (Join-Path $backend ".venv"))) {
    Write-Host "Creating backend virtual environment..."
    python -m venv (Join-Path $backend ".venv")
    & (Join-Path $backend ".venv\Scripts\python.exe") -m pip install -r (Join-Path $backend "requirements.txt")
}

# ---- frontend ----
$frontend = Join-Path $root "frontend"
if (-not (Test-Path (Join-Path $frontend "node_modules"))) {
    Write-Host "Installing frontend dependencies..."
    Push-Location $frontend; npm install; Pop-Location
}

Start-Process powershell -WorkingDirectory $backend -ArgumentList "-NoExit", "-Command", ".\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000"
Start-Process powershell -WorkingDirectory $frontend -ArgumentList "-NoExit", "-Command", "`$env:NEXT_PUBLIC_API_URL='http://localhost:8000'; npm run dev"

Write-Host "Backend:     http://localhost:8000/docs"
Write-Host "Frontend:    http://localhost:3000"
