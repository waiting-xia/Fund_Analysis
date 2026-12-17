@echo off
setlocal EnableExtensions EnableDelayedExpansion

set "PROJECT_ROOT=%~dp0"
set "WEB_ROOT=%PROJECT_ROOT%web"
set "CONDA_ENV=Python_310"
set "API_PORT=8787"
set "CHECK_ONLY=0"

if /I "%~1"=="--check" set "CHECK_ONLY=1"

cd /d "%PROJECT_ROOT%"
if errorlevel 1 (
  echo [ERROR] Cannot enter project directory: %PROJECT_ROOT%
  exit /b 1
)

echo.
echo ============================================
echo   Guanlan Fund Agent - One Click Startup
echo ============================================
echo Project: %PROJECT_ROOT%
echo.

where conda >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Conda was not found. Install Anaconda or Miniconda and add it to PATH.
  exit /b 1
)

set "MCP_PYTHON_EXECUTABLE="
set "PYTHON_PATH_FILE=%TEMP%\guanlan_python_%RANDOM%_%RANDOM%.txt"
conda run -n "%CONDA_ENV%" python -c "import sys; print(sys.executable)" >"!PYTHON_PATH_FILE!" 2>nul
if not errorlevel 1 set /p "MCP_PYTHON_EXECUTABLE="<"!PYTHON_PATH_FILE!"
del /q "!PYTHON_PATH_FILE!" >nul 2>nul

if not defined MCP_PYTHON_EXECUTABLE (
  echo [ERROR] Conda environment %CONDA_ENV% was not found.
  echo Create it with: conda create -n %CONDA_ENV% python=3.10
  exit /b 1
)
if not exist "!MCP_PYTHON_EXECUTABLE!" (
  echo [ERROR] Invalid Python path: !MCP_PYTHON_EXECUTABLE!
  exit /b 1
)
echo [OK] Python: !MCP_PYTHON_EXECUTABLE!

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found. Install Node.js 22.13 or newer.
  exit /b 1
)
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm.cmd was not found. Reinstall Node.js.
  exit /b 1
)

node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > 22 || (major === 22 && minor >= 13) ? 0 : 1)"
if errorlevel 1 (
  echo [ERROR] Node.js 22.13 or newer is required.
  node --version
  exit /b 1
)
for /f "delims=" %%V in ('node --version') do echo [OK] Node.js: %%V

if not exist "%PROJECT_ROOT%.env" (
  if not exist "%PROJECT_ROOT%.env.example" (
    echo [ERROR] .env.example is missing.
    exit /b 1
  )
  copy /Y "%PROJECT_ROOT%.env.example" "%PROJECT_ROOT%.env" >nul
  echo [INFO] Created .env from .env.example.
  echo [INFO] Add OPENAI_API_KEY to enable intelligent analysis.
) else (
  echo [OK] Root .env exists.
)

set "PYTHONPATH=%PROJECT_ROOT%src"
set "PORT=%API_PORT%"

"!MCP_PYTHON_EXECUTABLE!" -c "import mcp, requests" >nul 2>nul
if errorlevel 1 (
  if "!CHECK_ONLY!"=="1" (
    echo [ERROR] Python MCP dependencies are missing.
    echo Install: "!MCP_PYTHON_EXECUTABLE!" -m pip install -r "%WEB_ROOT%\requirements-mcp.txt"
    exit /b 1
  )
  echo [INSTALL] Installing Python MCP dependencies...
  "!MCP_PYTHON_EXECUTABLE!" -m pip install -r "%WEB_ROOT%\requirements-mcp.txt"
  if errorlevel 1 (
    echo [ERROR] Failed to install Python MCP dependencies.
    exit /b 1
  )
)
echo [OK] Python MCP dependencies are ready.

if not exist "%WEB_ROOT%\node_modules\vite\bin\vite.js" (
  if "!CHECK_ONLY!"=="1" (
    echo [ERROR] npm dependencies are missing.
    echo Install them in: %WEB_ROOT%
    exit /b 1
  )
  echo [INSTALL] Installing npm dependencies...
  pushd "%WEB_ROOT%"
  call npm.cmd install
  set "NPM_INSTALL_EXIT=!ERRORLEVEL!"
  popd
  if not "!NPM_INSTALL_EXIT!"=="0" (
    echo [ERROR] Failed to install npm dependencies.
    exit /b !NPM_INSTALL_EXIT!
  )
)
echo [OK] npm dependencies are ready.

powershell.exe -NoProfile -Command "$connection = Get-NetTCPConnection -LocalPort %API_PORT% -State Listen -ErrorAction SilentlyContinue; if ($connection) { exit 1 } else { exit 0 }"
if errorlevel 1 (
  echo [ERROR] API port %API_PORT% is already in use.
  echo Inspect it in PowerShell:
  echo Get-NetTCPConnection -LocalPort %API_PORT% -State Listen
  echo Stop the old process and run this script again.
  exit /b 1
)
echo [OK] API port %API_PORT% is available.

if "!CHECK_ONLY!"=="1" (
  echo.
  echo [DONE] Startup validation passed. No service was started.
  exit /b 0
)

echo.
echo [START] Frontend: http://localhost:5173
echo [START] API:      http://localhost:%API_PORT%
echo [INFO] Press Ctrl+C to stop the frontend, API, and MCP child processes.
echo.

pushd "%WEB_ROOT%"
call npm.cmd run dev
set "DEV_EXIT=!ERRORLEVEL!"
popd

if not "!DEV_EXIT!"=="0" (
  echo.
  echo [ERROR] Project exited with code !DEV_EXIT!.
)
exit /b !DEV_EXIT!
