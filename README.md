# KOBO Brain

KOBO Brain turns a passage you select in Chrome into a linked Markdown note. Open the graph to explore relationships or use the wiki to search, edit, and follow a quote back to its source. The optional Claude Desktop connector reads your Brain pages and deals from one live local workspace.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/kobo-walkthrough.png">
  <img src="docs/media/kobo-walkthrough.gif" alt="KOBO Brain walkthrough. Lumen Grid moves from First call to Diligence. Its deal page links to pilot results showing an 18% drop in peak demand.">
</picture>

KOBO Now LLC licenses this beta for personal and internal business evaluation. Production use, resale, and hosted services require separate written permission. [Beta evaluation license](LICENSE)

## Install in Chrome

1. Download **kobo-extension.zip** from the newest [KOBO Brain beta release](https://github.com/verun-ai/kobo-extension/releases).
2. Unzip it somewhere permanent. In Chrome, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and choose the extracted folder containing `manifest.json`. From a source checkout, choose `extension/`.
3. Pin **KOBO Brain** and open it. Create a brain or explore the example company.

For help installing, updating, moving to a new browser, restoring a backup or uninstalling, paste the [KOBO setup prompt](docs/claude-setup-prompt.txt) into Claude.

**Updating a test install** — Open **Update extension** at the bottom of the KOBO sidebar (under **Library** on small screens). Download the matching ZIP from the [team builds](https://github.com/verun-ai/kobo-extension/releases), unzip it, and copy its contents into the folder you originally loaded. Choose **Reload extension** and reopen KOBO. For older builds, use **Reload** on KOBO’s card in the browser’s extensions page. Keeping the same folder and edition preserves your notes and deals.

## Save a passage

In KOBO, choose **Capture shortcut → Set shortcut** to assign a key in your browser. The suggested shortcut is **Control Shift B** on Mac or **Ctrl Shift K** on Windows and Linux. On a web page, use it with a selection to review a quote, or without a selection to review the page’s visible text and URL. Choose the Brain or a deal, then save. Very long pages show a partial-capture notice. In Arc on Mac, choose **Global** beside the shortcut if **In Arc** doesn’t respond. If KOBO needs site access, it opens a setup tab. Choose **Enable on all websites** or **Only allow one website**, then approve the browser prompt to continue the same capture. In Arc, KOBO opens its own capture panel on the right of the page. Sites that block the panel open a separate review window.

Select text on a web page, right-click, and choose **Save to KOBO brain**. Clean passages open for editing immediately. If KOBO flags anything, review the findings before saving. Web captures include a clickable HTTP or HTTPS source address with the page path, query, and fragment. This address also travels with the Markdown export. Consider the contents of source links before sharing your notes.

To group passages by subject, enter or pick a **Topic** when saving to the company brain. After saving, choose **Link more dots**, select existing note dots, and click **Link dots**. You can also start from **Brain → Link to topic**. Topics are Markdown pages under `topics/` and travel with a brain export.

Use **File under → New folder…** to create a category such as Customers. That folder becomes available for later captures and typed notes. Brains with an existing investors folder continue to show Investor.

Chrome keeps the brain and its scan history in the extension’s local storage for this profile. Capturing a selection uses a temporary active-tab grant. The Chrome extension has no backend or account. A pending selection is staged locally during review. Cancelling or discarding it removes that selection without adding an entry to the scan history. Completed scans can include excerpts in their local history.

## Deal review and next-call prep

Select a deal in **Brain** to see its stage and sources. Open any source or stage citation to read the evidence. Above each source, the deal name opens its editable page. **Show in Brain** highlights the source in the graph. Use your browser’s Back button to retrace your steps. On smaller screens, **Library** opens search and saved pages.

Open **Deals** for a pipeline grouped by stage. Select a card to review its sources, or choose **New deal** to add a company. Use **Add source** for call notes or a deck excerpt. Give it a source name and date, plus an optional URL and a question for the founder. **Copy from brain** lets you review and trim one saved page. To capture a web quote directly, select the passage, choose **Save to KOBO brain**, then select the deal under **Save to** in the side panel.

Each deal starts in **Screening**. Drag a deal card into another pipeline lane to change its stage, or open the deal and use the **Stage** dropdown. Expand another stage to inspect or edit its fields. Use **Edit fields** to record what you know and optionally cite a saved source. Earlier answers stay with the deal. In the Brain, every saved source has its own node linked to its deal. Open a source to read the excerpt, follow the original URL, and see which stage fields cite it. The deal name always opens its editable page. **Show in Brain** highlights the selected deal or source. Source numbers stay assigned after edits or deletions, including in exported briefs. On regular Wiki pages, **Show in brain** highlights the page and its connections.

Use **Connect Claude** in the sidebar to share the Brain and your deals with Claude Desktop. In Claude, ask “Use KOBO to prepare my next founder call for this deal.”

For ChatGPT or Claude on the web, **Export for Claude or ChatGPT** lets you preview and download a text brief. The workspace backup includes deal records. The Claude Brain snapshot and Google Drive sync include only Brain pages.

## Optional Google Drive sync

In a Drive-enabled build, open **Google Drive sync → Connect Google Drive** and authorize Google. KOBO creates one native Google Doc named **KOBO Brain** from your saved pages. It groups notes by folder and preserves clickable web source URLs. **Open KOBO Brain in Google Drive** opens the same document after each update. Add it from Drive to a private Claude project once to read the current copy there.

Edit in Chrome. The next sync replaces the document contents, including edits made directly in Google Docs or Claude. Offline changes stay in Chrome and retry while Chrome is running. **Saved to Drive** means Google acknowledged the upload. A brain that exceeds the document size limit stays local with a visible error. **Disconnect** or **Start over** stops updates and leaves the existing Doc in Drive. Reconnecting after disconnect creates a new copy. The local snapshot, Markdown ZIP and editable folder connector work independently.

## Backup and restore

Choose **Export backup** to download `kobo-backup.zip`. It includes your Brain pages and topics, pipeline stages, deal fields, saved source text, URLs and follow-up questions. **Import backup** restores them together. A fresh install also offers **Restore backup** on the welcome screen. KOBO scans imported text and asks before replacing an existing workspace. Older Markdown ZIPs replace only the Brain pages and preserve your deals. Browser settings, connection permissions and the scan log stay in the profile.

## Connect Claude Desktop

1. Click **Connect Claude** in the sidebar. Setup selects **Brain pages** and **All deals, including new ones** by default. You can limit sharing before connecting.
2. Click **Connect and download**, allow downloads, then open **KOBO Workspace.mcpb** in Claude Desktop and click **Install**.

KOBO creates one local workspace file under **Downloads → KOBO**. While the browser is running, edits update that file. Claude reads it on each call. Try “List my KOBO deals” or “What changed in my Brain notes?”

Use **Manage Claude** to change sharing without reinstalling. **Advanced → Choose a custom folder** is available during setup. If you choose it, select the same folder when installing the connector in Claude. **Disconnect** stops updates and clears the shared file if it is accessible. KOBO reports if you need to delete the last copy yourself.

If you used **KOBO Deal Review** or **KOBO Brain Snapshot**, install **KOBO Workspace** once, then disable the older connectors in Claude. The old deal file and snapshots retain their last copy. A one-time Brain snapshot remains available under **Advanced → Export Brain snapshot**.

Claude Desktop requires local UV extension support. First launch needs internet access to install the Python dependencies.

### Let Claude edit a folder

For editable Markdown files, choose **Export backup** in Chrome and unzip it. The Markdown pages are in the **KOBO Brain** folder. Open **kobo-brain.mcpb** from the [beta release assets](https://github.com/verun-ai/kobo-extension/releases), choose the folder containing `README.md`, and turn on **Allow writing notes**. This optional connector supports up to 200 pages and 64 MB of text. To bring edits back into Chrome, zip just the **KOBO Brain** folder and import it. If both copies changed, reconcile the files before replacing either copy.

To delete one Brain page, open its dot and choose **Delete page**. To remove pages from a folder import, open **Trust → Scanned folders → Review pages**, check the files, and confirm. KOBO removes its copies and their Brain links. Your original files stay on disk. Pages from older imports appear under **Earlier folder scans** when the original folder name is unavailable.

## Scanner coverage

KOBO checks rendered selections, text, HTML, and Word documents for specific forms of hidden text, invisible characters, and wording addressed to an AI. If Chrome prevents page inspection, the capture form identifies the text-only fallback. On a folder scan, PDF and Excel files are listed without content inspection. The bundled held-out wording set flags 12 of 20 instruction-like examples and 1 of 20 ordinary sentences. Review the findings in context.

## Development

The Chrome extension is plain JavaScript with Manifest V3 and requires Chrome 116 or later. Run the following in a checkout with Node 22+, npm and Python 3 available.

```sh
npm ci
npx playwright install chromium
npm test
npm run package
```

The two installable files are written to `dist/`. The Claude connector is in `desktop/`. With uv installed, run the browser-to-connector round trip on macOS or Linux:

```sh
uv sync --locked --directory desktop
PATH="$PWD/desktop/.venv/bin:$PATH" npm run test:roundtrip -- "$PWD/desktop"
desktop/.venv/bin/python tests/combined/desktop-install.py
```

The browser harness runs in isolated Chromium profiles and invokes the capture handler on local test pages. The connector integration exercises MCP over stdio. The native Chrome menu gesture, system folder dialog, and installer UI in Claude Desktop require desktop acceptance testing.


### Package a Drive-enabled Chrome build

For the KOBO pilot, run `npm run package:drive-pilot`. This creates `dist/kobo-drive-pilot.zip` with the registered test identity (`eamjipemflfmonagngmociefkigoaajl`). Unzip it and load the extracted extension in Google Chrome. Sign in with an invited test account. The pilot has separate local storage from installations with another ID. To try it with existing notes, export them from your previous installation and import the ZIP into the pilot.

For a separate registration, enable the Google Drive API in your Google Cloud project, configure the OAuth consent screen for `https://www.googleapis.com/auth/drive.file`, and create a **Chrome Extension** OAuth client registered to the installation’s extension ID. In testing mode, add the Google accounts that will test the integration. The extension requests Google API host access when the user connects. Google handles sign-in and Chrome caches the access token.

Use the [Chrome extension OAuth guide](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth) to register the client. Set `KOBO_GOOGLE_CLIENT_ID` to that public client ID and run `npm run package`. When creating an unpacked build with a Web Store identity, also set `KOBO_EXTENSION_PUBLIC_KEY` to its public manifest key. The output is `dist/kobo-extension.zip`. A different extension ID has separate Chrome storage, so export your brain before moving between IDs. Builds without an OAuth registration keep the local features and omit Drive permissions and UI.

### Chrome Web Store submission

Use the [submission guide](store/submission-guide.md) for the Store ZIPs, OAuth setup, listing, privacy policy and reviewer checks.
