# Changelog

## 0.2.0 — 2026-11-23

Added
- Trust filter: every text passes one gate before it is stored (save from a page, new note, paste, wiki edit, import, folder). Flagged text is never stored.
- Four checks: hidden styling (white text, tiny font, off-screen, display none, opacity 0, clipped), invisible characters, hidden HTML and comments, wording addressed to an AI.
- The scan is shown: a check list that plays for about 3 seconds (click to skip), the brain's eyes animate, the result stays on the saved card.
- Trust view: counts, scan log (local), "Scan brain", "Scan a folder", "Try it with a sample".
- Folder scan (read only): lists a folder's files, checks .md, .txt, .html and .docx, reports hidden text, adds checked files as pages.
- Wiki view: readable pages, search, edit, "Linked from".
- Side panel: title, folder and links can be changed before saving.
- First start: "See an example company" or "Start your own brain". Feedback button (opens the user's own e-mail).
- Pause motion. Each file shows its scan status in the list, the graph and the wiki.

Changed
- Right-click save reads the marked passage inside the page so styling can be checked. New permissions: activeTab, scripting.
- Lighter background. Sidebar: README first, folders with counts, then top-level files.
- A click on a dot opens the page in the wiki.

Not in this version
- No connection to AI tools, no folder mirror (write), no PDF or Excel reading, no licence key, no server.

## 0.1.0 — 2026-11-23
- Brain graph, kick-off form, right-click "Save to KOBO brain", zip export and import.
