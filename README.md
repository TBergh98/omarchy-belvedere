# Belvedere: window overview for Omarchy

Belvedere is a plugin for [Omarchy](https://omarchy.org) that shows every open window on one
screen, grouped by Hyprland workspace, much like Mission Control on macOS. Search for
a window, jump to it, or drag it to another workspace or monitor.

![Belvedere on Omarchy, with the mouse: the bottom-left corner opens the overview, one window swaps places with its neighbour, another moves to a different Hyprland workspace, a minimized one comes back, and a search jumps to a window](docs/mouse.gif)

- Open it with the mouse, the keyboard or the touchpad.
- Each monitor shows its own workspaces. Windows can be dragged across monitors.
- Drag a whole workspace between two others to put them in another order.
- The tray at the bottom holds minimized windows, the scratchpad and the console.
- Start typing to find a window by title, app or workspace.
- It follows your Omarchy theme and language (English and Italian so far).

![Window search: typing "git" keeps lazygit, GitHub and a git log lit and dims the rest](docs/search.webp)

## Install

Made and tested on Omarchy 4.6.1 with Hyprland 0.57.2. Older versions are untested.
There is nothing else to install.

**1.** Add the plugin:

```bash
omarchy plugin add https://github.com/TBergh98/omarchy-belvedere.git --enable
```

**2.** Add this to the end of `~/.config/hypr/bindings.lua`. It sets up the
shortcut, the touchpad gesture and the blur:

```lua
local belvedere = os.getenv("HOME") .. "/.config/omarchy/plugins/tbergh.belvedere/hyprland.lua"
local file = io.open(belvedere)
if file then file:close(); dofile(belvedere) end
```

**3.** Push the mouse into the bottom-left corner of the screen.

## Opening it

| With | Do this |
| --- | --- |
| Mouse | Push the pointer into the bottom-left corner and leave it there for a moment |
| Keyboard | Press `Super + E` |
| Touchpad | Swipe up with four fingers |

Each of them closes it too. The corner works on every monitor and does nothing
while a window is full screen. You can [move it or turn it off](#changing-the-corner).

## Using it

Click a window to go to it, or a workspace to open it. Drag a window onto another
workspace to move it there, or onto a window in the same workspace to swap the two.

To reorder workspaces, drag one by its number or any part not covered by a window, and
drop it between two others, which make room for it. Its windows stay arranged as they were, and it keeps its
layout; the workspaces it passes are renumbered. It stays on its own monitor.

To close a window, point at it and click the ✕ in its corner, or middle-click it. Click the background or press `Esc` to leave.

The shortcuts are mostly Omarchy's own, applied to the selected window:

![The same from the keyboard: Super + E opens the overview, then shortcuts swap, move, undo, close and minimize windows](docs/keyboard.gif)

| Keys | Action |
| --- | --- |
| Arrows, with or without `Super` | Select another window, on to the next workspace and monitor |
| `Enter` | Go to the selected window or workspace |
| `Super + W` or `Super + Q` | Close the window, or remove an empty workspace added with **+** |
| `Super + Shift + arrows` | Swap with the window in that direction |
| `Super + Ctrl + Shift + ←` / `→` | Move to the previous or next workspace |
| `Super + Ctrl + Shift + ↑` / `↓` | Move to the monitor above or below |
| `Super + Shift + Alt + ←` / `→` | Move the workspace itself before the previous one or after the next |
| `Super + 1` … `0` | Go to a workspace |
| `Super + Shift + 1` … `0` | Move the window to a workspace |
| `Super + M` | Minimize, or bring back |
| `Super + S` | Open the scratchpad |
| `Super + Alt + S` | Send to the scratchpad, or bring back |
| `Super` + the key above `Tab` | Open the console; add `Shift` to send the window there |
| `Super + Z` | Undo the last move, swap or reorder |

At the end of a row, `→` goes on to the next monitor, or to the **+** if there is none.
`←` goes to a workspace on the row above, if one is further left, then to the next monitor.
`↓` from the last row reaches the tray, where `Enter` opens the scratchpad or the console.

In Omarchy, `Super + Ctrl + Shift + ←` / `→` moves a window to another monitor.
Here it goes one workspace at a time, and carries on to the next monitor after the
last one. Likewise, `Super + Shift + Alt + ←` / `→` moves a workspace to another monitor
in Omarchy, and along its own monitor here.

## Changing the shortcut

Add this below the lines from step 2, with the key you want. `dont_inhibit` lets the
same key close the overview too.

```lua
hl.unbind("SUPER + E")
o.bind("SUPER + G", "Window overview", "omarchy-shell shell toggle tbergh.belvedere", { dont_inhibit = true })
```

## Changing the corner

In `~/.config/omarchy/shell.json`, find the plugin's entry under `plugins` and add
`hotCorner`. It takes effect when you save:

```json
{ "id": "tbergh.belvedere", "hotCorner": "bottom-right" }
```

It can be `bottom-left` (the default), `bottom-right`, `top-left`, `top-right` or `off`.

## Questions

### Does it work with several monitors?

Yes. Each monitor shows its own workspaces, and you can drag a window from one monitor
to another.

### Does it work on Hyprland without Omarchy?

No. It runs inside the Omarchy shell and uses its theme, translations and workspace
numbering.

### Does it show minimized windows and the scratchpad?

Yes, in the tray at the bottom. Drag a window in or out, or use the shortcuts above.

### Why is a window's picture sometimes out of date?

Hyprland can't capture a window that is scrolled off screen or behind another tab. For
those, the plugin shows the picture it took when the window last had focus.

### Does it save or send pictures of my windows?

No. They stay in memory, and the plugin makes no network requests.

### Why did an update change nothing?

The shell may still be running the old code. Run `omarchy restart shell`.

## Update and remove

```bash
omarchy plugin update tbergh.belvedere
omarchy plugin remove tbergh.belvedere
```

After removing it, also delete the lines you added to `bindings.lua`.

## Development

`model.js` works out what to draw and which commands to send, and `match.js` does the
search. Both are plain JavaScript, so their tests only need Node. `renumber.lua` runs
inside Hyprland to reorder workspaces. `Physics.qml` moves the cards; its `pace` and
`damping` set how stiff and how bouncy they feel. To run the tests:

```bash
node test/model.test.js
```

To add a language, copy `i18n/en.json` to your language code (such as `de.json`) and
translate the values.

## Credits

The search (`match.js`) and part of the window pictures (`Snapshots.qml`) come from
[omarchy-overview](https://github.com/dbarke/omarchy-overview) by Daniel Barke.

[MIT license](LICENSE)
