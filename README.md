# KOBO Brain

KOBO Brain turns a passage you select in Chrome into a linked Markdown note. Open the graph to explore relationships or use the wiki to search, edit, and follow a quote back to its source. [Connect the Mac beta](#mac-beta) to work in the same Brain from Dia and the desktop app. The optional Claude Desktop connector reads your Brain pages and deals from one live local workspace.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/kobo-walkthrough.png">
  <img src="docs/media/kobo-walkthrough.gif" alt="KOBO Brain walkthrough. Lumen Grid moves from First call to Diligence. Its deal page links to pilot results showing an 18% drop in peak demand.">
</picture>

KOBO Now LLC licenses this beta for personal and internal business evaluation. Production use, resale, and hosted services require separate written permission. [Beta evaluation license](LICENSE)

## Install in Chrome

1. Download **kobo-extension.zip** from the newest [KOBO Brain beta release](https://github.com/kobo-ai/kobo-extension/releases).
2. Unzip it somewhere permanent. In Chrome, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and choose the extracted folder containing `manifest.json`. From a source checkout, choose `extension/`.
3. Pin **KOBO Brain** and open it. Create a brain or explore the example company.

For help installing, updating, moving to a new browser, restoring a backup or uninstalling, paste the [KOBO setup prompt](docs/claude-setup-prompt.txt) into Claude.

**Updating a test install** — Check **Settings** for the edition and version. Save a backup, download the matching [beta ZIP](https://github.com/kobo-ai/kobo-extension/releases), and replace the files inside the original extension folder. Reload KOBO on your browser’s Extensions page. Keep the same installation and browser profile so your notes and deals stay in place.

## Set up your Brain

Preview an example, then create your own Brain in three steps. Add your name or company, choose departments and teammates, then pick the tools you use. Each choice adds a linked page. Picking a tool adds it to the map without connecting an account.

Drag a dot onto another dot to move the whole branch. Release when you see **Move under**. Drop on the center Brain to move back to the top level. Press **Esc** to cancel or choose **Undo** after dropping. This works in both layouts and keeps your other links intact.

Select a dot and choose **+ Add child** to build a branch like Company → Website → Pricing. Repeat at any level. **Link existing** connects several dots at once, including topics, deals, and sources. Check **Move selected dots under…** to make them children without losing other links. The full backup ZIP preserves the map. A plain Markdown export only carries links written in the pages. **People → Add teammate** creates a linked profile. **Open in Wiki** opens the full page. New Brains start in **Locked** layout. Choose **Organic** for a moving map with draggable dots.

[See the Brain](store/screenshots/01-brain.png) · [Setup](store/screenshots/02-setup.png) · [Wiki](store/screenshots/03-wiki.png) · [Pipeline](store/screenshots/04-pipeline.png) · [Deal](store/screenshots/05-deal.png)

## Save a passage

In KOBO, choose **Settings → Capture shortcut → Set shortcut** to assign a key in your browser. The suggested shortcut is **Control Shift B** on Mac or **Ctrl Shift K** on Windows and Linux. On a web page, use it with a selection to review a quote, or without a selection to review the page’s visible text and URL. Choose the Brain or a deal, then save. Very long pages show a partial-capture notice. In Arc on Mac, choose **Global** beside the shortcut if **In Arc** doesn’t respond. If KOBO needs site access, it opens a setup tab. Choose **Enable on all websites** or **Only allow one website**, then approve the browser prompt to continue the same capture. In Arc, KOBO opens its own capture panel on the right of the page. Sites that block the panel open a separate review window.

Select text on a web page, right-click, and choose **Save to KOBO brain**. Clean passages open for editing immediately. Once saved, **Open Brain** takes you to the new dot. If KOBO flags anything, review the findings before saving. Web captures include a clickable HTTP or HTTPS source address with the page path, query, and fragment. This address also travels with the Markdown export. Consider the contents of source links before sharing your notes.

**Save under** sets where the new dot appears. KOBO suggests a matching person or company when the page title is clear. Search for another dot or choose **Brain** for the top level. Use **Also link to** to connect more dots without moving the capture. Earlier captures stay in place.

To group passages by subject, enter or pick a **Topic** when saving to the company brain. After saving, choose **Link more dots**, select existing note dots, and click **Link dots**. You can also start from **Brain → Link to topic**. Topics are Markdown pages under `topics/` and travel with a brain export.

In the capture panel, use **Type → New folder…** to create a category such as Customers. That folder becomes available for later captures and typed notes. Brains with an existing investors folder continue to show Investor.

Chrome keeps the brain and its scan history in the extension’s local storage for this profile. Capturing a selection uses a temporary active-tab grant. The Chrome extension has no backend or account. A pending selection is staged locally during review. Cancelling or discarding it removes that selection without adding an entry to the scan history. Completed scans can include excerpts in their local history.

## Deal review and next-call prep

Select a deal in **Brain** to see its stage and sources. Open any source or stage citation to read the evidence. Above each source, the deal name opens its editable page. **Show in Brain** highlights the source in the graph. Use your browser’s Back button to retrace your steps. On smaller screens, **Library** opens search and saved pages.

Open **Deals** for a pipeline grouped by stage. Select a card to review its sources, or choose **New deal** to add a company. Use **Add source** for call notes or a deck excerpt. Give it a source name and date, plus an optional URL and a question for the founder. **Copy from brain** lets you review and trim one saved page. To capture a web quote directly, select the passage, choose **Save to KOBO brain**, then pick the deal in **Save under** in the side panel.

Each deal starts in **Screening**. Drag a deal card into another pipeline lane to change its stage, or open the deal and use the **Stage** dropdown. Expand another stage to inspect or edit its fields. Use **Edit fields** to record what you know and optionally cite a saved source. Earlier answers stay with the deal. In the Brain, every saved source has its own node linked to its deal. Open a source to read the excerpt, follow the original URL, and see which stage fields cite it. Choose **Open deal** to change its stage or fields. **Show in Brain** highlights the selected deal or source. Source numbers stay assigned after edits or deletions, including in exported briefs. On regular Wiki pages, **Show in brain** highlights the page and its connections.

KOBO looks for explicit field labels and figures such as “€240k ARR” and “14 months of runway” in saved source text. Review the quote and click **Use** to save a suggestion with its citation. These local rules can miss context or figures. Confirm each value against the original. Each stage also has a different opening question for the next call.

Use **Connect Claude** in the sidebar to share the Brain and your deals with Claude Desktop. In Claude, ask “Use KOBO to prepare my next founder call for this deal.”

**Export call brief** downloads one deal’s saved evidence and questions. For selected Brain notes, use **Settings → Export for ChatGPT or Copilot**. Only checked pages go into the text file. Review any links and private information before attaching it in a chat. These exports are one-time copies. See [ChatGPT file formats](https://help.openai.com/en/articles/8555545-uploading-files-audio-and-videos-to-chatgpt) and [Copilot file formats](https://support.microsoft.com/en-us/microsoft-365-copilot/file-formats-supported-by-microsoft-365-copilot). The workspace backup includes deal records. The Claude Brain snapshot and Google Drive sync include only Brain pages.

## Import from Google Drive

In the [Mac app](macos/Brain/README.md#connect-dia) or a connected Dia window, choose **Import from Google Drive** on the welcome screen or under **Import**. Sign in with an invited Google test account, select individual documents and return to KOBO. Review the suggested branches, change any that look wrong and select **Add to Brain**. Each copy links to the original. Repeat imports skip files already in your Brain.

This beta supports up to 25 files per import. It reads Google Docs, Word, text PDFs, Slides, the first sheet of a spreadsheet, CSV, text and Markdown. [Limits and setup](macos/Brain/README.md#import-from-google-drive). The standalone browser extension can group documents you download yourself. Drive import never changes the originals or syncs later edits.

## Optional Google Drive sync

In a Drive-enabled build, open **Google Drive sync → Connect Google Drive** and authorize Google. KOBO creates one native Google Doc named **KOBO Brain** from your saved pages. It groups notes by folder and preserves clickable web source URLs. **Open KOBO Brain in Google Drive** opens the same document after each update. Add it from Drive to a private Claude project once to read the current copy there.

Edit in Chrome. The next sync replaces the document contents, including edits made directly in Google Docs or Claude. Offline changes stay in Chrome and retry while Chrome is running. **Saved to Drive** means Google acknowledged the upload. A brain that exceeds the document size limit stays local with a visible error. **Disconnect** or **Start over** stops updates and leaves the existing Doc in Drive. Reconnecting after disconnect creates a new copy. The local snapshot, Markdown ZIP and editable folder connector work independently.

## Share branches

In **Brain → Share**, choose dots or open a saved draft. Review each highlight, excerpt and source, then choose **Export .kobo**. You can leave out branches, individual dots or your byline. Choose **Preview import** to check the selection before downloading. **Social card** saves a separate PNG. The file contains the selected draft content, branch labels and links between included dots. Anyone with the file can read it. Local drafts stay in this browser and are separate from workspace backups.

To receive a file, choose **Import → Import .kobo** or drop the file on the Brain. Expand a title to review its contents. Choose **Add to Brain** to add the checked dots as notes. KOBO scans the file, keeps your existing notes and deals, and skips unchanged dots from earlier imports. The byline is supplied by the sender. Imported notes follow your existing Brain sync settings.

## Backup and restore

Choose **Settings → Export backup** to download `kobo-backup.zip`. It includes your Brain pages and topics, pipeline stages, deal fields, saved source text, URLs and follow-up questions. **Settings → Restore backup** restores them together. A fresh install also offers **Restore backup** on the welcome screen. KOBO scans imported text and asks before replacing an existing workspace. Older Markdown ZIPs replace only the Brain pages and preserve your deals. Browser settings, connection permissions and the scan log stay in the profile.

## Connect Claude Desktop

1. Click **Connect Claude** in the sidebar. Setup selects **Brain pages** and **All deals, including new ones** by default. You can limit sharing before connecting.
2. Click **Connect and download**, allow downloads, then open **KOBO Workspace.mcpb** in Claude Desktop and click **Install**.

KOBO creates one local workspace file under **Downloads → KOBO**. While the browser is running, edits update that file. Claude reads it on each call. Try “List my KOBO deals” or “What changed in my Brain notes?”

Use **Manage Claude** to change sharing without reinstalling. **Advanced → Choose a custom folder** is available during setup. If you choose it, select the same folder when installing the connector in Claude. **Disconnect** stops updates and clears the shared file if it is accessible. KOBO reports if you need to delete the last copy yourself.

If you used **KOBO Deal Review** or **KOBO Brain Snapshot**, install **KOBO Workspace** once, then disable the older connectors in Claude. The old deal file and snapshots retain their last copy. A one-time Brain snapshot remains available under **Advanced → Export Brain snapshot**.

Claude Desktop requires local UV extension support. First launch needs internet access to install the Python dependencies.

### Let Claude edit a folder

For editable Markdown files, choose **Settings → Export backup** in Chrome and unzip it. The Markdown pages are in the **KOBO Brain** folder. Open **kobo-brain.mcpb** from the [beta release assets](https://github.com/kobo-ai/kobo-extension/releases), choose the folder containing `README.md`, and turn on **Allow writing notes**. This optional connector supports up to 200 pages and 64 MB of text. To bring edits back into Chrome, zip just the **KOBO Brain** folder and import it. If both copies changed, reconcile the files before replacing either copy.

## Import and remove pages

Drop TXT, Markdown, HTML or DOCX files into Brain, or choose **Import → Choose files** or **Choose folder**. KOBO checks readable files before you add them. It skips common system files and lists unreadable or unsupported items separately. If your browser blocks a folder, select a subfolder or individual files. Download cloud-only files to your device first. **Import → Scan history and checks** includes the full Brain scan.

To delete one Brain page, open its dot and choose **Delete**. To remove pages from a folder import, open **Import → Scanned folders → Review pages**, check the files, and confirm. KOBO removes its copies and their Brain links. Your original files stay on disk. Pages from older imports appear under **Earlier folder scans** when the original folder name is unavailable.

## Scanner coverage

KOBO checks rendered selections, text, HTML, and Word documents for specific forms of hidden text, invisible characters, and wording addressed to an AI. If Chrome prevents page inspection, the capture form identifies the text-only fallback. On a folder scan, PDF and Excel files are listed without content inspection. The bundled held-out wording set flags 12 of 20 instruction-like examples and 1 of 20 ordinary sentences. Review the findings in context.

## Mac beta

[KOBO Brain for Mac](macos/Brain/README.md) runs Brain, Wiki, Deals and sharing on Apple silicon with macOS 15 or later. This beta is not notarized. The Mac app keeps the ten most recent workspace backups.

1. Download **KOBO-Brain-0.5.0-arm64.dmg** and **kobo-extension.zip** from the [same release](https://github.com/kobo-ai/kobo-extension/releases/tag/v0.14.0). [Install or update the extension](#install-in-chrome) in Dia. Quit any running copy of KOBO Brain, drag the app into Applications and open it there.
2. On the Mac welcome screen or in **Settings**, choose **Connect browser**. In Dia, open KOBO and choose **Connect Mac**.
3. If both codes match, choose **Allow connection** on your Mac. To bring your browser Brain to an empty Mac, choose **Copy and connect** in Dia.

Already connected? Keep working, or [check the connection](macos/Brain/README.md#connect-dia). If both workspaces contain data, **Use Mac Brain** switches Dia to the Mac workspace. Disconnecting returns you to your original browser copy. The two copies stay separate.

## Mac capture prototype

Build with `npm run package:mac` on macOS with the Swift toolchain. Unzip `dist/kobo-capture-mac.zip` in a local folder. Open **KOBO Capture**, paste a selection, and choose **Save for KOBO**. Drag the saved text file into Brain and approve the import. The app also declares a **Capture in KOBO** service for apps that share selected text. The prototype is signed locally for testing. It has no automatic clipboard monitoring or background sync. [Details](macos/README.md)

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

Use the [Chrome extension OAuth guide](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth) to register the client. Set `KOBO_GOOGLE_CLIENT_ID` to that public client ID and run `npm run package`. When creating an unpacked build with a Web Store identity, also set `KOBO_EXTENSION_PUBLIC_KEY` to its public manifest key. The output is `dist/kobo-extension.zip`. A different extension ID has separate Chrome storage, so export your brain before moving between IDs. Builds without an OAuth registration keep the local features and omit the separate Drive sync permissions and UI.

### Chrome Web Store submission

Use the [submission guide](store/submission-guide.md) for the Store ZIPs, OAuth setup, listing, privacy policy and reviewer checks.
