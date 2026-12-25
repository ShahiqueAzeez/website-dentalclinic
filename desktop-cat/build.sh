#!/bin/sh
# Renders the frames and cross-compiles dist/DesktopCat.exe on Linux.
# Needs: g++, python3 with numpy + pillow, g++-mingw-w64-x86-64-posix.   ./build.sh app  skips rendering.
set -e; cd "$(dirname "$0")"; mkdir -p build/raw dist sprites
if [ "$1" != app ] || [ ! -f src/cat.pak ]; then
  g++ -O3 -march=native -ffast-math -fopenmp -w render/render.cpp -o build/render
  build/render build/raw && python3 render/pack.py build/raw .
fi
X=x86_64-w64-mingw32
$X-windres -I src src/app.rc build/app.o
$X-g++-posix -std=c++17 -O3 -ffast-math -municode -mwindows -static -s src/main.cpp build/app.o -o dist/DesktopCat.exe -ldwmapi -lgdi32 -lshell32 -ladvapi32
ls -l dist
