# Desktop Kitty 🐈

A desktop pet that lives on your screen as a transparent, always-on-top overlay across all
your monitors. Hand-drawn (procedural, no sprite sheets) cats walk along window tops, climb
window sides, screen edges and the screen itself, hop between windows, play with your tabs,
chase your cursor, scratch the screen, and need feeding. You can have several cats; they play
together and have kittens.

<p align="center">
  <img src="docs/media/family.gif" alt="Two cats wrestle in a dust cloud and groom each other while their kitten jumps down from a window" width="760">
</p>

<p align="center">
  <img src="docs/media/climb.gif" alt="A cat walks over, climbs up the screen and leaps onto a window" width="400">
  <img src="docs/media/chase.gif" alt="A cat chasing the mouse cursor, pawing at it, climbing after it and sliding down with claw marks" width="400">
</p>

## Download
Get the latest **Desktop-Kitty-Setup** (installer) or **Desktop-Kitty-Portable** (no install) exe
from [Releases](https://github.com/sysoutch/desktop-kitty/releases). Windows 10/11, x64. The exes
aren't code signed, so SmartScreen may warn the first time: *More info* > *Run anyway*.

## Run from source
Needs Windows and Node.js 18+.
```
npm install
npm start
```
`npm run dist` builds the installer and portable exe into `dist/`.

## Releasing
Bump `version` in `package.json`, commit, then tag and push it:
```
git tag v0.2.0
git push origin v0.2.0
```
The *Release* workflow builds both exes on GitHub and publishes the release. Running the
workflow by hand (Actions > Release > Run workflow) only builds them, as a run artifact.

## Controls
- **Tray icon** (the cat head; on Windows 11 it may start in the **^** overflow area, drag it
  onto the taskbar to keep it visible). Left click shows or hides the cats. Right click:
  *Hide / Show the cats*, *Pause (nap time, no mischief)*, *Chase the cursor*, *Mischief*
  level, *Recycle Bin snacks*, *Put the desktop icons back*, *Adopt a cat*, *Start with Windows*, *Quit Desktop Kitty*. Paused cats nap where
  they are (a climbing cat lets go first), touch no tabs or windows, and don't get hungry;
  hidden cats use no CPU. Starting the app a second time just shows the cats.
- **Hover a cat**: it becomes clickable (the rest of the screen stays click-through).
- **Move the cursor toward a cat**: now and then it reacts: sometimes not at all, sometimes
  happy (^^ and a heart), curious (?), sad (...) or annoyed (MEOW!). Its mood shifts the odds:
  hungry cats are sadder, starving ones grumpier, kittens happier. A still cursor or one
  moving away gets no reaction.
- **Click**: it reacts and wakes up. **Drag**: pick it up; let go and it falls (with a funny
  tumble from high up) onto the nearest window top or the floor.
- **Right-click a cat**: its menu opens just below it and shows what that cat is doing and its
  food and water. Feed, Give water, Sleep / Wake, Come to my window, Chase the cursor,
  Tricks (climb the edge, climb the screen, scratch the screen, raid the Recycle Bin, play
  with a desktop icon, play with a tab or window), Mischief level, Recycle Bin snacks, Clean up
  the scratches, Put the desktop icons back, Adopt another cat, Send this cat away, Quit.
- **Quitting**: *Quit Desktop Kitty* in the tray, or *Quit* in a cat's menu.

## Behavior

<p align="center">
  <img src="docs/media/moods.png" alt="Reactions to the cursor: happy, curious, sad and annoyed" width="760">
</p>

- **Goals, not random moves.** Each cat picks a goal (explore a window, patrol, nap, scratch,
  watch, climb an edge, mischief, beg for food, play with another cat, a kitten following its
  parent) and works towards it: e.g. walk under a window, climb the screen until high enough,
  then leap onto a window that isn't maximized.
<p align="center">
  <img src="docs/media/feeding.gif" alt="A hungry, angry cat asks for food and eats; its friend gets water and joins at the bowls" width="640">
</p>

- **Food and water** drain over a few hours (slower while the app is closed). Hungry or
  thirsty cats ask with a thought bubble, get angry, hiss, scratch more and play with your
  tabs more often. Bowls are shared; one cat eats from a bowl at a time.
- **Recycle Bin snacks**: a hungry cat with no food down climbs up to the desktop Recycle
  Bin icon, paws a file out, drops down with it and munches it (with a "nom: file name" tag).
  An empty bin gets a sad look. *Recycle Bin snacks* in the menu: *Off*, *Pretend* (the
  default: the files stay) or *Really eat them*, which deletes the eaten item from the bin
  for good and asks before it turns on. The icon has to be visible (no window over it, desktop
  icons shown). Bigger files are more filling.
- **Climbing**: window sides, screen edges, and the screen surface (seen from behind).
  Sometimes it loses grip and slides down slowly, leaving claw scratches.
- **Scratches** on the screen fade after about a minute.
- **Cursor chase**: with *Chase the cursor* on it keeps chasing (jumping, climbing when it
  can't reach, reaching with one or both paws, keeping some distance); without it, a cat
  sometimes joins in for a few seconds when the cursor zips past.
- **Mischief** (default *Playful*): pawing at tabs, switching, reordering, minimizing or
  maximizing windows, and playing with desktop icons. *Chaos* also closes tabs and *YOLO* can close windows, so those are
  opt-in. *Plays on its own* lets it do this by itself now and then; *Just pretend* only
  acts it out.
- **Desktop icons**: now and then a cat climbs up to an icon it can see (not one under a
  window) and plays: it **bats** it a cell or two away, **carries** it down and puts it
  near the floor, or **swaps** two icons. From *Playful* up the icons really move; *Gentle*
  and *Just pretend* only paw at them. Icons stay on their screen and on Explorer's grid, and
  never get pushed onto each other. The first move remembers where all icons were, so
  *Put the desktop icons back* (tray or cat menu) restores your layout. With Windows'
  *Auto arrange icons* on, the cats only paw at them.
- **Household**: *Adopt another cat* adds a cat with a new coat. Cats play tag, wrestle in a
  dust cloud, and groom each other. Enough play builds a bond, and two well-fed grown-ups
  then get a kitten (mixed coat, max 3 kittens, some time between litters). Kittens are small,
  follow a parent, and grow up over about an hour. The whole household is saved.

<p align="center">
  <img src="docs/media/coats.png" alt="The five coats: ginger, grey, black, cream and brown, plus a kitten" width="760">
</p>

- The cats don't follow your focused window around; they go where their goals take them.

## How it works
- `main.js`: Electron main process. One transparent, click-through overlay over the whole
  virtual screen; polls windows, displays and the cursor; window and tab actions; menu;
  settings (`settings.js`).
- `windowTracker.js`: Win32 calls through **koffi**. `tabs/`: UI Automation worker for tabs.
- `desktop/iconList.js`: talks to Explorer's desktop icon list (names, places, moving one).
- `desktop/desktopIcons.js`: moves icons cell by cell, finds free cells, remembers and
  restores the layout.
- `desktop/recycleBin.js`: finds the Recycle Bin icon, reads what is in the bin and removes
  one item when a cat eats it for real.
- `renderer/cat.js` (behaviour and goal steps) and `renderer/catArt.js` (drawing).
- `renderer/brain.js` (goals), `needs.js` (food and water), `binSnacks.js` (the Recycle Bin
  raid's paper snack and name tag), `deskIcons.js` (icons the cats play with), `household.js` (cats, bowls,
  bonds, kittens, saving), `chase.js`, `mischief.js`, `scratches.js`, `perchWorld.js`,
  `screenMap.js`, `app.js` (loop, input, menu bridge).
- `renderer/preview.html`: dev aid that draws the cat large in every pose.
- `assets/`: tray and app icons, drawn by `tools/make-icons.py` (Pillow) at every tray size.
- `KITTY_BIN_ONLY=<prefix>` lets the cats eat only Recycle Bin items whose names start with
  it (tests use it so they never touch real files).
- `KITTY_ICON_ONLY=<prefix>` lets the cats play only with desktop icons whose names start
  with it (tests use it so your own icons stay put).
- `KITTY_DEBUG=1` exposes `global.kittyDebug` in the main process (with `--inspect`) so tests can
  drive the tray menu without moving the mouse.

## Notes & tuning
- Tuning values are named constants at the top of each renderer file.
- `setBackgroundThrottling(false)` is required, or Chromium pauses the animation loop of the
  hidden-looking transparent window.

## License
[MIT](LICENSE)
