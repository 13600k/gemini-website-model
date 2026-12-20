# Gemini Neon Guard

A lightweight Chrome extension (Manifest V3, no dependencies, no build step) that keeps the [Gemini web app](https://gemini.google.com) on **Neon** with **High** thinking effort and automatically repairs silent reverts.

Gemini only remembers your model/thinking choice per conversation, and sometimes drops back to a default (Helium/Low, or Auto) on reload or mid-chat. This extension watches the composer's model picker and re-applies Neon · High whenever it drifts.

## Install (macOS Chrome)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select this repo's `extension/` folder.
4. Pin the extension: click the puzzle-piece icon in the toolbar → pin **Gemini Neon Guard**.
5. Reload any already-open Gemini tab once (the popup's **Apply** button can also inject on demand).

## Use

Click the toolbar icon to open the popup:

- **Auto-enforce toggle** — on/off. When off, the background watchdog disconnects and nothing is changed automatically. The setting is stored in `chrome.storage.sync` and applies to all Gemini tabs.
- **Apply Neon · High now** — one-shot manual fix. Works even when auto-enforce is off. Reports `Fixed → Neon · High`, `Already Neon · High`, or the error.
- **Status card** — live model · effort read from the page, plus what the guard is doing.
- **Last fix** — when it last corrected a drift.

**Toolbar badge** (per Gemini tab):

| Badge | Meaning |
| --- | --- |
| green `✓` | Page is on Neon · High |
| amber `!` | Drift detected / cannot fix (hover the icon for details) |
| grey `off` | Auto-enforce is off |

## How it works

`extension/content.js` runs on `https://gemini.google.com/*` and does two things:

1. **Reads state** from the composer picker button's `aria-label`:
   - `Open mode picker, currently Neon High` (composer variant A)
   - `Selected model: Neon High` (composer variant B)
   - When thinking effort is Low, the label drops the effort word (e.g. just `Neon`), so "High" is only considered set when it is explicitly present.
2. **Fixes drift** by clicking through the real menus:
   - Model option: `[data-test-id="bard-mode-option-e6fa609c3fa255c0"]` (Neon), with a visible-text `Neon` fallback.
   - Thinking level: the `Thinking level` row (`[value="thinking_level"]` or `role=menuitem[aria-haspopup]`), then the `High` radio in the submenu.
   - Waits are polled (40 ms) rather than fixed sleeps, and both A/B composer variants are supported.

**Triggers:** a `MutationObserver` (debounced/throttled), a 1.5 s safety interval, and a short 350 ms settle delay so transient initial-render states don't cause premature clicks. Fixes are single-flight; if the page cannot be fixed, automatic retries back off from 4 s up to 60 s.

**Extension files:**

| File | Purpose |
| --- | --- |
| `extension/manifest.json` | MV3 manifest; permissions: `storage`, `activeTab`, `scripting`; host: `https://gemini.google.com/*` |
| `extension/content.js` | State reader, fix state machine, watchdog, message handlers |
| `extension/popup.html` / `popup.js` | Toolbar popup: toggle, live status, Apply button |
| `extension/background.js` | Service worker that sets the per-tab badge |

## Testing

Syntax check:

```sh
for f in extension/*.js; do node --check "$f"; done
```

Mock page (reproduces both composer variants with a stubbed `chrome` API; loads `extension/content.js` directly):

```sh
python3 -m http.server 8765 --bind 127.0.0.1
# then open:
#   http://127.0.0.1:8765/test/mock-gemini.html?variant=a
#   http://127.0.0.1:8765/test/mock-gemini.html?variant=b
```

The mock starts drifted at Helium · Low and should settle on `Neon High` within ~1–2 s. The buttons below the composer let you drift the model, the effort, or both again, and the mock's `window.__mock.getState()` / `getClicks()` can be inspected in DevTools.

Live check: with the extension loaded, change Gemini to Helium or another effort level, reload or wait a moment, and confirm it flips back to Neon · High; the popup should show `Neon · High` with a green dot.

## Maintenance

If Google changes the UI, the selectors to update are near the top of `extension/content.js` and in `parsePickerLabel` / `findModelOption` / `findThinkingRow` / `findEffortOption`. The Neon mode id is `e6fa609c3fa255c0`; option matching also falls back to the visible text `Neon` and `High`, so a renamed id alone should not break the guard.
