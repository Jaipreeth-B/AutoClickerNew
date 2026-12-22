# AutoClicker

A desktop auto clicker that anyone can use. Click one spot or a whole list of spots in order, repeat it as often as you like, and do the same thing in several windows at once.

Works on **Windows 10 and 11**, and on Linux with X11. macOS is not supported.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

To make a Windows installer and a portable `.exe` (in the `release` folder), run this on Windows:

```bash
npm run dist
```

## Use it

**One spot.** Choose *Current pointer location* to click wherever your pointer is, or *A picked location* to always click the same place.

**Several spots in order.** Build a list in any of these ways, then press Start:

- *Record my clicks*: click as you normally would. Your timing is kept.
- *Pick on screen*: the screen dims, and each click adds a numbered spot.
- *Use pointer position*: saves where your pointer is.
- *Add a key press*: adds a key, such as `Ctrl + V`, to the list.

**Repeat** loops the clicks until you stop it, or a set number of times.

### Hotkeys

| Key | What it does |
| --- | --- |
| F6 | Start |
| F7 | Stop |
| F8 | Start or finish recording |
| F9 | Add the pointer position |
| F10 | Turn live mirroring on or off |

You can change them all in the Hotkeys tab. Give Start and Stop the same key to use it as an on/off switch.

### Multiple windows

Open the *Multiple windows* tab and tick the windows you want to control.

- **Mirror me live** copies your keyboard and mouse from the ticked window you are using to all the others.
- **Play in all ticked windows** makes the Start button play your list in each of them.
  - *In the background* sends input to all windows at once and leaves your mouse free.
  - *One after another* brings each window to the front and really clicks there.

## Good to know

- **A window ignores the clicks.** Some programs, mostly games, only accept real input. Use *One after another*. Live mirroring always works in the background, so it cannot control those programs.
- **The program runs as administrator.** Windows blocks input from normal programs, so run AutoClicker as administrator too.
- **Shortcuts in mirrored windows.** Typing, capital letters and Ctrl + letter are passed on. Alt and Windows key combinations are not, so switching windows stays safe.
- **Minimized windows** cannot receive clicks. Restore them first.
- Many online games forbid auto clickers and multiboxing. Check the rules before you use this there.

## For developers

| Path | What is there |
| --- | --- |
| `src/shared` | Settings, key table and types used everywhere |
| `src/main/runner.ts` | Plays the list, on screen or in several windows |
| `src/main/recorder.ts`, `mirror.ts` | Recording and live mirroring |
| `src/main/native` | Windows (Win32) and Linux (X11) input |
| `src/renderer` | The interface (React) |

```bash
npm test
```
