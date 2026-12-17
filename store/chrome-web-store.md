# KOBO Brain · Chrome Web Store listing

Use this copy for the Drive-enabled release. The first-upload ZIP only reserves the item ID. The dashboard reads the title, summary and version from the package.

| Field | Entry |
| --- | --- |
| Name | KOBO Brain |
| Summary | Keep linked Markdown notes locally, capture web sources, and optionally sync a reading copy to Google Drive. |
| Category | Workflow & Planning |
| Language | English |
| Homepage | https://kobonow.com/ |
| Support contact | team@kobonow.com |
| Icon | `extension/icons/icon-128.png` |
| Screenshots, in order | From `store/screenshots/`, use 01-brain.png, 02-setup.png, 03-wiki.png, 04-pipeline.png and 05-deal.png. |

## Detailed description to paste

Save a passage from the web and find your way back to its source. Select text on a page, right-click “Save to KOBO brain,” and give the note a title and folder. Link it to an existing note or create a category of your own.

Before you save, KOBO checks the selection for signs of hidden text, invisible characters and wording aimed at an AI. Review what it found in the side panel. Later, use the graph to explore connections, or open the wiki to search and edit your notes.

Start with the example company or build your own collection of decisions, research and project notes. Your notes stay in this Chrome profile by default. Export a ZIP of your Brain, deals and sources from Settings. For deal review, move cards between stages and check suggested figures against the saved quotes before accepting them.

If you connect Google Drive, KOBO keeps one Google Doc up to date with your saved notes and source links. Make edits in KOBO. Each sync replaces the contents of the Doc. You can add that Doc to a Claude project through Claude’s Drive integration, or download a local snapshot for Claude Desktop. Disconnect Drive at any time.

## Privacy practices

**Single purpose**

Save, check and organize passages as linked notes that users can revisit with their original sources.

| Dashboard permission | Justification to paste |
| --- | --- |
| offscreen | Creates a temporary local blob URL for the shared workspace file. |
| downloads (optional) | Creates and refreshes the selected Brain and deal workspace file in Downloads. Reads its saved path for the connector and clears the history entry created for that file. |
| storage | Saves the user’s notes, pending capture, scan log and sync state in their Chrome profile. |
| unlimitedStorage | Supports imported Markdown collections and saved note content that can exceed the standard local storage quota. |
| contextMenus | Adds the save command when the user selects text on a web page. |
| activeTab | Grants temporary access to the tab when the user invokes the capture command. |
| Optional HTTP and HTTPS site access | For browsers that omit temporary tab access on a keyboard shortcut. The user can authorize one site or all websites. KOBO reads the page when the user invokes capture. |
| scripting | Runs the packaged selection scanner in that tab or frame to check the selected text and its styling. |
| sidePanel | Displays the scan findings, editable note title, category and save action next to the source page. |
| identity | On opt-in, obtains a Google OAuth token from Chrome to authorize the user’s Drive document. |
| alarms | Schedules pending Drive updates and retries them after a connection failure. |
| Optional host access to https://www.googleapis.com/* | Sends authenticated requests directly to Google Drive to locate, create and update KOBO’s document. Requested when the user connects. |
| Remote code | No. Chrome runs JavaScript shipped in the package. Drive responses supply data. The optional downloaded Claude connector runs separately in Claude Desktop. |

**Data categories for the Drive release**

- **Website content** covers selected passages, page titles, source content and saved notes sent to the Doc.
- **Web history** covers the source address and title for pages a user explicitly clips.
- **Personally identifiable information** covers names and roles a user adds during setup or saves in notes, and identifying information in support correspondence.
- **Authentication information** covers the Google OAuth access token used for Drive requests. Chrome handles Google sign-in.
- **User activity** covers the local record of scan decisions and timestamps. The separate scan log stays in the Chrome profile.

**Use certifications**

Data is used to provide and support the extension’s single purpose. KOBO does not sell user data, transfer it for unrelated purposes or use it for lending or creditworthiness. Review the dashboard’s current wording against the submitted build before certifying.

**Privacy policy URL**

Use the public HTTPS address serving the extension-specific [privacy page](../extension/privacy.html). The private source repository and the website’s general privacy notice are unsuitable as the listing URL.

## Test instructions to paste

1. Open KOBO Brain from Chrome’s extensions menu. Choose “Explore a sample.” Select a dot in Brain, open its connections, then choose “Open in Wiki.” Under Import, expand “Scan history and checks.” This part works without an account.
2. On https://example.com, select a sentence. Right-click “Save to KOBO brain.” Give it the title “Store review,” choose a folder and save. Open the saved page in the wiki and follow its source link.
3. Choose Settings → “Export backup” to download Brain pages, deals and saved sources in one ZIP. “Connect Claude” → “Connect and download” creates a read-only live connector for the selected Brain pages and deals.
4. To test optional sync in the release build, use a Google account with Drive enabled in a signed-in Chrome profile. Choose “Google Drive sync” → “Connect Google Drive,” grant the requested permissions, and wait for “Saved to Drive.” Open the Google Doc and locate “Store review.”
5. Edit the note in KOBO and save it. After the next sync, reopen the same Doc and verify the edit. Choose “Disconnect,” then edit the note in Chrome again. The existing Doc should retain its last synced contents. Delete the test Doc in Drive when finished.
