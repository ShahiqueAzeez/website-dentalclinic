# Desktop Cat

A small white cat that lives on top of the Windows desktop. One portable `DesktopCat.exe`
(Windows 10/11, 64-bit): nothing to install, no visible window, no network access.

## What it does
- Walks, runs, turns, jumps, stretches, yawns, grooms, loafs, naps on the taskbar, rolls on its back
- Sits on the top edge of open windows, rides along when you drag them, falls when you close them
- Watches and chases the cursor, plays with a ball of yarn (you can grab and throw it)
- Naughty mode: zoomies with muddy paw prints, scratching the screen, climbing the walls, pushing mugs over
- Click: a random reaction. Click too often: it hisses and runs off. Stroke it: hearts. Drag: pick up and throw

Right-click the cat or its tray icon for the menu (size, cursor chasing, naughty mode, click-through,
hide in full-screen apps, start with Windows, quit). Settings are kept in `HKCU\Software\DesktopCat`.

`DesktopCat.exe /do stretch,mug,climb` performs the named behaviours first (names are in `Cat::perform`).

## Staying out of the way
The windows never take keyboard focus and transparent pixels let clicks through. While the cat is chasing the
cursor or in the air it ignores the mouse completely, so it cannot swallow a click meant for your app.

## Build
`./build.sh` on Linux (see the packages listed in it) renders the frames and cross-compiles `dist/DesktopCat.exe`.
`./build.sh app` rebuilds only the program.

- `render/render.cpp`, `render/clips.h`: the cat model and its poses. `render/pack.py`: packing, props, icon, sprite sheet
- `src/main.cpp`: the program. `src/stb_image.h`: PNG decoder (public domain, github.com/nothings/stb)
- `sprites/`: the full sprite sheet (one row per animation) with frame counts and speeds in the JSON

All artwork is original and rendered by the code here.
