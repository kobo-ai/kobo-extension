# Changelog

## 0.14.0 · Mac beta 0.5.0

- Import selected Google Drive files on first launch or from Import in the Mac app and connected Dia extension. Review scanned text and suggested branches before saving.
- Keep links to originals, skip previously imported files and preserve their IDs in full backups. Drive import makes a one-time copy.

## 0.13.0 · Mac beta 0.4.0

- Connect Dia by confirming matching codes. Copy pages, deals and sources to an empty Mac without a ZIP. Keep your browser copy when you disconnect.

## 0.12.0 · Mac beta 0.3.1

- Wake KOBO in the menu bar when Dia needs the Mac workspace. Captures leave the browser in front.
- Use one Mac workspace in Dia and the desktop app. Saved edits refresh in both windows. Disconnect to return to your original browser copy.
- Connect Dia to KOBO Brain for Mac and save a quote or page under an existing dot or deal. The app confirms each write. Retry a failed capture without creating a duplicate.

## 0.11.0

- Choose **Brain → Share** to turn selected branches into a local draft. Edit the highlights, check sources, preview mobile and desktop layouts, and download a social card.
- Choose **Export .kobo** to share selected dots and their links. Review the recipient view and choose whether to include a byline.
- Choose **Import → Import .kobo** to scan a file, review its notes and add selected branches. Existing notes and deals stay in place. Repeated imports skip unchanged dots.

## 0.10.0 · preview

- Preview a Brain and create linked people, departments and tools in three steps.
- Drag a dot onto another dot to move its branch in Locked or Organic layout. Drop on the center Brain to return to the top level. Undo reverses the move.
- Choose a parent with Save under when capturing a page or quote. Also link to adds extra connections.
- Open Brain from a saved capture. Add children at any depth, move existing dots, or link several notes, people, topics, deals and sources at once. Full backups keep these connections.
- Drop the generic follow-up question based on a source title from Next call and exported briefs.
- Choose Locked or Organic layout. Inspect, edit and connect dots in Brain. Open Wiki for the file tree.
- Use Settings for backups, restore, shortcuts and selected-page exports. Reload unpacked builds from the browser’s Extensions page.
- Import documents by file, folder or drag and drop. Find scan history under Import.
- Review suggested deal fields with their original quotes and get a different opening question at each stage.
- Refresh the extension icon and store screenshots. Add an optional Mac text capture prototype.

## 0.9.0

- Open a Brain dot and choose **Delete page** to remove the page and its links.
- Under **Trust → Scanned folders**, review and delete pages from a folder import. Original files stay on disk.
- New backups preserve folder names and relative paths. For older scans, select individual pages under **Earlier folder scans**.

## 0.8.0

- Press the capture shortcut to save a selected quote or review a whole page with its source URL. Save to your Brain or a deal.
- Set your keys under **Capture shortcut → Set shortcut**. The suggested Mac shortcut is **Control–Shift–B**.
- If site access is needed, approve it in a regular browser tab and KOBO resumes the capture. In Arc, choose **Global** if **In Arc** doesn’t respond.

## 0.7.3

- Export Brain pages, topics, deals and their sources together in one backup ZIP.
- Restore a pipeline with its stages, fields, source citations and follow-up questions. KOBO asks before replacing an existing workspace.
- Import older Markdown ZIPs while keeping the current pipeline.

## 0.7.2

- Publish the KOBO Now LLC beta evaluation license with the extension and Claude connector downloads.
- Add a Claude setup prompt for installing and updating the public ZIP beta.

## 0.7.1

- Drag a deal card between pipeline lanes to save its stage. Open a card to change the stage with the keyboard.
- Reach the same editable deal from its graph dot, search result or source. Show in Brain highlights the exact source.
- Keep source numbers stable across deletions, edits, next-call briefs and the Claude workspace.
- Edit clean web captures immediately. Flagged passages still open for review.
- Confirm before replacing a Brain with the sample. New note supports Escape, and the ZIP actions identify the Brain notes they contain.

## 0.7.0

- Connect Claude once from the sidebar. Share Brain pages and deals from one live workspace folder. Adjust what Claude reads without reinstalling.

## 0.6.1

- Connect a deal to Claude Desktop with one shared file in Downloads. Choose a custom folder under Advanced.

## 0.6.0

- Open Deals to see the pipeline by stage. Each card shows its source count.
- Move a deal with the Stage dropdown. Open saved evidence or the original website from its source list.
- Enter a source domain such as kobonow.com and KOBO adds HTTPS.

## 0.5.0

- Create or pick a topic when saving a passage. Link existing notes from the Brain and read the topic’s members in separate rows.
- Open **Update extension** in the sidebar for build downloads and an in-place reload.

## 0.4.0

- Add optional one-way sync to a native Google Doc in OAuth-configured Chrome builds.

## 0.3.1 · 8 December 2026

- Download a personal Claude Desktop installer directly from KOBO. It includes a read-only copy of the saved pages and opens without asking for a folder.
- Keep the separate folder connector available for users who want Claude to edit Markdown.

## 0.3.0 · 8 December 2026

- Save source URLs with web captures and choose custom filing folders.
- Confirm replacement on import and restore larger Markdown backups.
- Discard cancelled captures and preserve empty visible selections after a page scan.
- Install the local Claude Desktop connector from a folder-configured MCP bundle.


## 0.2.1 — 2026-11-24

Changed after the first combined test run
- Wording that reads like an instruction to an AI is no longer removed without a choice. It is shown, and the user can keep it ("Keep the wording"). Hidden text is still always removed. Reason: on a list of 30 ordinary business sentences the first rule set removed 6.
- Wording rules rewritten: fewer false alarms, more phrasings, French, Spanish, Polish and Italian "ignore previous instructions", spaced-out letters and digits for letters.
- Page scanner also catches: closed `<details>`, `transform: scale(0)`, `filter: opacity(0)`, `clip-path: circle(0)`. Text drawn only by a text shadow is no longer flagged.
- Above 60 files the graph shows names on hover only.
- Folder report: "Add, keeping flagged wording".

Measured (see tests/corpus)
- 24 normally visible passages on 8 realistic pages: none flagged.
- 14 hiding techniques: 10 caught, 4 not (5px font, text covered by another element, white text on a background image, stacked letters).
- Wording, list used for tuning: 28 of 30 flagged, 0 of 30 ordinary sentences flagged.
- Wording, second list not used for tuning: 12 of 20 flagged, 1 of 20 ordinary sentences flagged. This is the number to quote.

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
