# REPORT_LANE1 — Dark-Only EW Palette, Plain Splash & Native Menu Bar (Salvage)

- **Repo**: `/home/rad-ubuntu/Projects/J-JLYCC/my-worship-fs`
- **Branch**: `feat/my-worship` (main tree, not pushed, `.build-briefs/` untouched)
- **Commits**:
  - `ec9e1bc` — `feat(lane-1): apply dark-only EW palette and plain splash screen`
  - `ac81ca1` — `feat(lane-1): rebuild native menu bar to match EW structure`

## Sampled EW Palette Hex Codes (`worship-reference/live-ew-main.png`)

Sampled via Python PIL:
- `toolbar_bg`: `#5b5b5b` (91,91,91) @ `(682, 42)`
- `panel_header`: `#010101` (1,1,1) @ `(100, 96)`
- `schedule_bg`: `#2c2c2c` (44,44,44) @ `(100, 220)`
- `drawer_bg`: `#2c2c2c` (44,44,44) @ `(400, 668)`
- `drawer_active_tab`: `#626262` (98,98,98) @ `(200, 430)`
- `border_dark`: `#2d2d2d` (45,45,45) @ `(682, 74)`
- `text_area_bg`: `#000000` (0,0,0) @ `(400, 200)`

Applied CSS tokens in `public/global.css` & `defaultThemes.ts`:
- `--primary`: `#2c2c2c`
- `--primary-lighter`: `#363636`
- `--primary-darker`: `#202020`
- `--primary-darkest`: `#181818`
- `--text`: `#e8e8e8`
- `--textInvert`: `#181818`
- `--secondary`: `#396dce`
- `--secondary-opacity`: `rgba(57, 109, 206, 0.45)`
- `--accent`: `#4f7fe0`

## What Changed

1. **Dark-Only EW Palette (Salvaged + Verified)**:
   - Reviewed all 16 uncommitted files from the prior session; kept all valid palette and menu work.
   - Zero magenta (`#f0008c`, `#e6349c`, `#ef4684`, `#e800f0`) left in `public/global.css`, `public/loading.html`, `defaultThemes.ts`, `MaterialButton.svelte`, `Tipbar.svelte`, `defaults.ts`.
   - `App.svelte` & `updateSettings.ts` enforce `EW_DARK_THEME` (dark-only); theme picker removed from `settingsTabs` in `values/tabs.ts` and redirected to `general` in `Settings.svelte`.
   - Default group & output colors updated from magenta to EW dark blue/muted section hues (`defaults.ts`, `Icon.svelte`, `historyHelpers.ts`, `output.ts`, `createData.ts`).
2. **Plain Splash / Loading Screen (`public/loading.html`)**:
   - Removed `<img src="./assets/startup.webp" ... />` (FreeShow laptop screenshot).
   - Replaced `#28276d -> #150f30` / `#ef4684` gradient with plain `#2c2c2c` background + clean `#e8e8e8` `"My Worship"` text + `#396dce`/`#4f7fe0` loader bar.
3. **Welcome Modal Polish (`src/frontend/components/main/popups/Initialize.svelte`)**:
   - Removed the empty `<p><T id="setup.tips" /></p>` line that rendered literally as `[setup.tips]`.
4. **Native Menu Bar (`src/electron/utils/menuTemplate.ts`, `menuClick.ts`)**:
   - Rebuilt to match `worship-reference/live-ew-menus.txt`: **File / Edit / Live / Profiles / View / Help** (with macOS app menu).
   - Unimplemented items remain present and disabled with `TODO(lane-N)` comments.

## Verification Proof

- `npx vitest run --config config/testing/vitest.config.ts src/electron/utils/menuTemplate.test.ts src/frontend/components/settings/tabs/defaultThemes.test.ts`: **6/6 pass** (`215ms`).
- `npm run build`: exit **0** (`build:frontend:prod`, `build:servers:prod`, `build:electron:prod`, `postbuild`).
- Headless Electron launch on `Xvfb :127`:
  - `Starting My Worship...`, `REMOTE on: 5510`, `STAGE on: 5511`
  - Screenshot saved & visually inspected: `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-lane1-main.png` (`119K`).
  - Visually verified: menu bar shows **File  Edit  Live  Profiles  View  Help**; neutral `#2c2c2c` dark UI with EW blue `#396dce` accents; zero magenta/pink; no `[setup.tips]` literal text; `"My Worship"` branding clean.

## TESTED vs NOT TESTED

- **TESTED**:
  - `defaultThemes.test.ts` (2/2) + `menuTemplate.test.ts` (4/4)
  - `npm run build` (exit 0)
  - Headless Electron launch on `Xvfb :127` + visual inspection of `fs-lane1-main.png`
  - Remote (`:5510`) and Stage (`:5511`) start unaffected
- **NOT TESTED**:
  - Clicking each submenu item in the native menu bar on a live desktop session
  - Screenshot of `public/loading.html` transient splash (verified by HTML/CSS inspection)
  - Remaining diffs vs `live-ew-main.png`: toolbar, main panes, drawer, editors, and settings modal belong to lanes 2–6 (kept separate in their worktrees).

RESULT: DONE
