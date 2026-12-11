@echo off
chcp 65001 >nul
setlocal EnableExtensions
set "SRC=%~dp0"
set "TARGET=%APPDATA%\Adobe\UXP\Plugins\External\aiimgbrg"
set "STAGE=%TARGET%.new"
set "OLD=%TARGET%.old"

echo Installing Custom AI Image Bridge to:
echo %TARGET%
echo.

rem Verify all source files exist
for %%F in (manifest.json index.html styles.css presets.js preset-sync.js ps-bridge.js index.js update-config.js updater.js theme.js net-diag.js api-profile.js) do (
  if not exist "%SRC%%%F" (
    echo [ERROR] Missing file: %SRC%%%F  -- please unzip the whole package first.
    goto :fail
  )
)
if not exist "%SRC%icons\icon.png" (
  echo [ERROR] Missing icons\icon.png
  goto :fail
)

rem Copy to a staging folder first, then swap
if exist "%STAGE%" rmdir /s /q "%STAGE%"
if exist "%OLD%" rmdir /s /q "%OLD%"
mkdir "%STAGE%" || goto :fail
for %%F in (manifest.json index.html styles.css presets.js preset-sync.js ps-bridge.js index.js update-config.js updater.js theme.js net-diag.js api-profile.js) do (
  copy /Y "%SRC%%%F" "%STAGE%\" >nul || goto :fail
)
xcopy /E /I /Y "%SRC%icons" "%STAGE%\icons\" >nul || goto :fail

if exist "%TARGET%" move "%TARGET%" "%OLD%" >nul
move "%STAGE%" "%TARGET%" >nul
if errorlevel 1 (
  if exist "%OLD%" move "%OLD%" "%TARGET%" >nul
  goto :fail
)
if exist "%OLD%" rmdir /s /q "%OLD%"

echo.
echo Done! Please fully restart Photoshop, then open:
echo Plugins - Custom AI Image Bridge - AI Studio panel
echo If it does not show up, load %TARGET%\manifest.json with Adobe UXP Developer Tool.
pause
exit /b 0

:fail
echo.
echo [FAILED] Installation did not complete. The previous version (if any) is untouched.
pause
exit /b 1
