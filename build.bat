@echo off
setlocal
rem ============================================================
rem  NEO Scavenger - rebuild from reverse engineered AS3 source
rem  Run this file. Output: NEOScavenger.swf in this folder.
rem  Toolchain (Flex SDK + JDK) lives in ..\_build
rem ============================================================
set YDIR=%~dp0
set PROJ=%YDIR%..
set FLEX_HOME=%PROJ%\_build\flexsdk

set JAVA=%PROJ%\_build\jre\bin\java.exe
if exist "%JAVA%" goto havejava
set JAVA=E:\zz_Neo_Scavenger\tools\jre\jdk-17.0.20+8-jre\bin\java.exe
:havejava
if not exist "%JAVA%" (
  echo [ERROR] java.exe not found. Put a JDK 17 under ..\_build\jre
  exit /b 1
)
if not exist "%FLEX_HOME%\lib\mxmlc.jar" (
  echo [ERROR] Flex SDK not found at %FLEX_HOME%
  exit /b 1
)
if not exist "%YDIR%out" mkdir "%YDIR%out"

rem MAIN: document class. Preloader is the real entry: it loads data\*.xml,
rem shows the loading bar, then instantiates NEOScavenger.
set MAIN=%YDIR%src\Preloader.as
if not "%1"=="" set MAIN=%1

"%JAVA%" -Xmx3g -Duser.language=en -Duser.country=US -jar "%FLEX_HOME%\lib\mxmlc.jar" ^
 -load-config="%FLEX_HOME%\frameworks\flex-config.xml" ^
 -compiler.source-path="%YDIR%src" ^
 -compiler.external-library-path="%FLEX_HOME%\frameworks\libs\air\airglobal.swc" ^
 -compiler.fonts.local-fonts-snapshot="%FLEX_HOME%\frameworks\localFonts.ser" ^
 -includes=Preloader_PixelMid,Preloader_PixelTiny,Preloader_PixelSuperTiny,org.flixel.FlxGame_junk ^
 -default-size 1360 768 -default-frame-rate 30 -default-background-color=#000000 ^
 -target-player=32.0 -static-link-runtime-shared-libraries=true -use-network=false ^
 -output="%YDIR%NEOScavenger.swf" "%MAIN%" > "%YDIR%out\build.log" 2>&1

set RC=%ERRORLEVEL%
echo build exit code = %RC%  (log: out\build.log)
exit /b %RC%