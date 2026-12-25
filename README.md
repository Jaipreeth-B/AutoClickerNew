# MechaMacro

A free auto clicker and macro recorder for the desktop that anyone can use. It was called AutoClicker before version 1.3.2. Click one spot or a whole list of spots in order, press keys, repeat it as often as you like or on a schedule, and do the same thing in several windows at once.

![The MechaMacro window while it is clicking](docs/cockpit.png)

**[Download it](https://github.com/Jaipreeth-B/MechaMacro/releases/latest)** or **[watch the demo](docs/MechaMacro-Demo.mp4)**.

## What makes it different

- **Works in several windows at once.** Mirror your typing and clicking live from one window to the others, or play your saved clicks in all of them.
- **Fits each window.** Positions adjust when the windows are different sizes.
- **Share macros safely.** A macro becomes an encrypted code or file. Whoever gets it sees every step before adding it, and nothing starts by itself.
- **One app for Windows, Mac and Linux.** Macros work across all three, and Ctrl shortcuts become Cmd on a Mac.
- **Runs by itself.** Set a start and end time, once or every day, or let it run for a set time.
- **Always says what it will do.** One plain sentence by the Start button, plus a live speed gauge while it runs.
- **Private and free.** No ads, no account, and it never goes online.

## Get it

Each system has its own file. There is nothing else to install.

| System | File | How to open it |
| --- | --- | --- |
| Windows 10 and 11 | `MechaMacro-Windows.exe` | Double-click it. If Windows shows "unknown publisher", choose *More info*, then *Run anyway*. |
| Mac (Apple and Intel chips) | `MechaMacro-Mac.dmg` | Open it and drag MechaMacro to Applications. The first time, macOS blocks it: go to *System Settings > Privacy & Security* and choose *Open Anyway*. Then turn on MechaMacro under *Accessibility* there, and open it again. |
| Linux (64-bit, X11) | `MechaMacro-Linux.AppImage` | Allow it to run (*Properties > Permissions*, or `chmod +x`), then double-click it. |

## Use it

**One spot.** Choose *Current pointer location* to click wherever your pointer is, or *A picked location* to always click the same place.

**Several spots in order.** Build a list in any of these ways, then press Start:

- *Record my clicks*: click as you normally would. Your timing is kept.
- *Pick on screen*: the screen dims, and each click adds a numbered spot. When you are done, press **Enter** to confirm your clicks and leave the selection mode.
- *Use pointer position*: saves where your pointer is.
- *Add key presses*: click keys on the keyboard shown on the screen, such as `Ctrl` and then `V`.

**Keyboard keys.** Choose one key to press again and again, or several to press in order. They go to the window you are using.

**Repeat** goes on until you stop it, a set number of times, or for a set time such as 1 hour 30 minutes.

**Schedule** runs only between two times, such as 22:00 and 02:00, once or every day. Press Start, and it waits by itself. Keep MechaMacro open and the screen unlocked. It keeps the computer awake while it waits.

### Saved and shared macros

Name your clicks at the top of the *Clicker* tab and press *Save*. Every saved macro is listed in *My macros*, where one click on *Start* plays it, today or next month.

To share one, press *Share* and send the code or the `.acmacro` file. Your friend adds it under *Add a shared macro*, sees what it does, and then saves it. Nothing runs until they press Start.

- Codes and saved files are encrypted (AES-256-GCM), and any that were changed are refused.
- The key is part of the app, so anyone with MechaMacro can read a code, and a programmer could take the key from the source. Never put a password in a macro.
- Window titles are left out of shared codes.
- Positions are places on the screen. If your friend's screen has another size the app can adjust them, but their windows should be in the same place as yours.

### Hotkeys

| Key | What it does |
| --- | --- |
| F6 | Start |
| F7 | Stop |
| F8 | Start or finish recording |
| F9 | Add the pointer position |
| F10 | Turn live mirroring on or off |

On a Mac laptop, hold Fn as well. You can change them all in the Hotkeys tab. Give Start and Stop the same key to use it as an on/off switch.

### Multiple windows

Open the *Multiple windows* tab and tick the windows you want to control.

- **Mirror me live** copies your keyboard and mouse from the ticked window you are using to all the others.
- **Play in all ticked windows** makes the Start button play your list in each of them.
  - *In the background* sends input to all windows at once and leaves your mouse free.
  - *One after another* brings each window to the front and really clicks there.

## Good to know

- **A window ignores the clicks.** Some programs only accept real input. Use *One after another*. Live mirroring always works in the background, so it cannot control those programs.
- **The program runs as administrator.** Windows blocks input from normal programs, so run MechaMacro as administrator too.
- **Shortcuts in mirrored windows.** Typing, capital letters and Ctrl + letter are passed on. Alt and Windows key combinations are not, so switching windows stays safe.
- **Mirroring on a Mac.** A Mac can only mirror live between different programs, such as Chrome and Safari, not between windows of one program. Playing saved clicks works in both.
- **Mac background clicks** bring the clicked window to the front for a moment. Your own window gets the focus back right after.
- **Minimized windows** cannot receive clicks. Restore them first.

- **Ctrl and Cmd.** A shortcut such as `Ctrl + V` becomes `Cmd + V` on a Mac, so shared macros work on both.

## For developers

You need [Node.js](https://nodejs.org) 22 or newer. Only developers do, not the people using the app.

```bash
npm install
```

```bash
npm run dev
```


| Path | What is there |
| --- | --- |
| `src/shared` | Settings, key table and types used everywhere |
| `src/main/runner.ts` | Plays the list, on screen or in several windows |
| `src/shared/schedule.ts` | Works out when a scheduled run starts and ends |
| `src/main/recorder.ts`, `mirror.ts` | Recording and live mirroring |
| `src/main/library.ts`, `codec.ts` | Saved macros and their encryption |
| `src/main/native` | Windows (Win32), macOS (Quartz) and Linux (X11) input |
| `src/renderer` | The interface (React) |

```bash
npm test
```

This one opens the app and really moves your mouse, so leave the computer alone while it runs:

```bash
npm run test:e2e
```

GitHub builds and tests all three files on every push (`.github/workflows/build.yml`). On `main` it also puts them in a draft release, using the text in `.github/release-notes.md`. Publish it from the Releases page. For the next release, raise the version in `package.json` first.

## License

[MIT](LICENSE). You may use, change and share MechaMacro, also in your own products, as long as you keep the copyright notice.
