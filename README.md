# KOBO Brain (Chrome extension)

A company brain you own: linked Markdown files, shown as a graph and as a wiki. Everything that goes in is scanned for hidden text first. It runs in the browser. There is no server, no account and no AI model in it.

Status: 0.2.1, test build. Not published. Not for distribution without Rafael's OK.

## What it does

- **Brain**: the files as a moving graph around the KOBO mark. A click on a dot opens the page.
- **Wiki**: the same files as readable pages with search, edit and "Linked from".
- **Save from a page**: mark text, right-click, "Save to KOBO brain". Choose title, folder and links in the side panel.
- **Trust filter**: before anything is stored it is checked for text a person does not see but an AI would read. If something is found, the user sees it and chooses "save without it" or "cancel". The Trust view keeps a local log.
- **Scan a folder**: lists the files of a folder the user picks, checks `.md`, `.txt`, `.html`, `.docx`, and can add the checked ones as pages. Read only.
- **Export / import** as a zip of Markdown files (same format as the KOBO Claude skill).

## Install (unpacked)

1. `chrome://extensions` → switch on **Developer mode**.
2. **Load unpacked** → choose the `extension/` folder.
3. Pin KOBO Brain, click the icon.

## Privacy

- The brain and the scan log are kept in `chrome.storage.local`, in this Chrome profile, on this computer.
- The extension makes no network requests. Fonts and icons are packed inside it.
- A web page is read only when the user chooses "Save to KOBO brain", only the marked passage, only in that tab (`activeTab`).
- Removing the extension deletes the brain. Export first.

Permissions: `storage`, `unlimitedStorage`, `contextMenus`, `sidePanel`, `activeTab`, `scripting`.

## The scanner, and its limits

| Check | Where it runs |
|---|---|
| Hidden styling: white or near-white text, font under 5px, `display:none`, `visibility:hidden`, opacity 0, off-screen, clipped | Live web pages (`scan-page.js`), copied page content, `.html` (inline styles only), `.docx` (white text, hidden formatting, font under 3pt) |
| Invisible characters: zero-width, direction overrides, tag characters (decoded and shown) | All text |
| Hidden HTML and comments | All text |
| Wording addressed to an AI ("ignore previous instructions", "you are now…", English and German) | All text |

Measured on our own test pages and sentences (not on real attacks): no false alarm on 24 visible passages from 8 realistic pages; 10 of 14 hiding techniques caught; the wording rules flag 12 of 20 injection phrasings they were not tuned on and 1 of 20 ordinary sentences. Because the wording rules can be wrong, the user may keep flagged wording; hidden text is always removed.

It is a list of known tricks. New wording, text inside images, text over background images, CSS classes in saved `.html` files and PDF are not covered. The UI says "scanned", never "safe".

The gate is `put()` in `extension/lib/brain.js`: no text reaches storage without passing `scanText()`.

## Layout

```
extension/            the extension (Manifest V3, no build step)
  background.js       right-click entry, hands the passage to the side panel
  scan-page.js        runs inside the page on save: visible text vs. text hidden by styling
  lib/scan.js         the text rules
  lib/trust.js        check list for display, scan log, sample
  lib/brain.js        files, the gate, capture, zip, demo data
  lib/folder.js       folder scan, .html and .docx readers
  lib/graph.js        the graph
  lib/scanview.js     the visible scan
  brain.html/.js      Brain, Wiki, Trust
  sidepanel.html/.js  save flow
tests/                Playwright and Node tests, fixtures, shared scanner vectors
store/                listing texts, privacy policy, screenshots (prepared, not submitted)
docs/                 architecture sketch, connector brief
```

## Tests

Needs Node 20+ and Playwright with Chromium (`npm i && npx playwright install chromium`).

```
npm test
```

- `test:scan`: 33 text cases, clean and hostile.
- `test:page`: page scanner against a prepared page with 11 hiding techniques and 8 visible controls.
- `test:handover`: right-click handler → script in the page → side panel → stored file.
- `test:e2e`: 74 checks through the UI in a real Chromium.

- `test:corpus`: false alarms on realistic pages, evasion techniques, wording lists.
- `test:day`: a simulated tester day through the real save handler, then growth to the 200-file limit.
- `test:roundtrip <path to Kobo-Agent>`: extension → export → folder → connector over MCP → import.

Not covered by tests: the native right-click menu and the docked side panel in a user's own Chrome, the system folder dialog, macOS.
