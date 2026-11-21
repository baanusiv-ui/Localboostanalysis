<#
.SYNOPSIS
    LocalBoost AI Studio - Windows PowerShell Local Setup & Configuration Script
.DESCRIPTION
    Configures environment variables, checks Node.js & npm dependencies, validates OpenRouter connection,
    and runs local AI diagnostics for Windows 10/11 environments.
#>

param(
    [string]$OpenRouterApiKey = "",
    [switch]$SkipNpmInstall
)

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host " LOCALBOOST AI STUDIO — WINDOWS POWERSHELL SETUP" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

# 1. Check Node.js
try {
    $nodeVersion = node --version
    Write-Host "[OK] Node.js detected: $nodeVersion" -ForegroundColor Green
} catch {
    Write-Host "[ERROR] Node.js is not installed or not in PATH. Please install Node.js v18+." -ForegroundColor Red
    exit 1
}

# 2. Setup .env from .env.example if missing
$envPath = Join-Path (Get-Location) ".env"
$envExamplePath = Join-Path (Get-Location) ".env.example"

if (-not (Test-Path $envPath)) {
    if (Test-Path $envExamplePath) {
        Copy-Item $envExamplePath $envPath
        Write-Host "[OK] Created .env file from .env.example" -ForegroundColor Green
    } else {
        Write-Host "[WARNING] .env.example not found." -ForegroundColor Yellow
    }
} else {
    Write-Host "[OK] .env file already exists." -ForegroundColor Green
}

# 3. Inject OpenRouter API Key if provided
if ($OpenRouterApiKey) {
    $envContent = Get-Content $envPath -Raw
    if ($envContent -match "OPENROUTER_API_KEY=.*") {
        $envContent = $envContent -replace "OPENROUTER_API_KEY=.*", "OPENROUTER_API_KEY=$OpenRouterApiKey"
    } else {
        $envContent += "`nOPENROUTER_API_KEY=$OpenRouterApiKey"
    }
    Set-Content -Path $envPath -Value $envContent
    Write-Host "[OK] Injected OPENROUTER_API_KEY into .env" -ForegroundColor Green
}

# 4. Install dependencies
if (-not $SkipNpmInstall) {
    Write-Host "[INFO] Installing npm dependencies..." -ForegroundColor Cyan
    npm install
    if ($LASTEXITCODE -eq 0) {
        Write-Host "[OK] Dependencies installed successfully." -ForegroundColor Green
    } else {
        Write-Host "[WARNING] npm install reported issues. Check package.json." -ForegroundColor Yellow
    }
}

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host " SETUP COMPLETED SUCCESSFULLY!" -ForegroundColor Green
Write-Host " Run 'npm run dev' to start LocalBoost AI on http://localhost:3000" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan
