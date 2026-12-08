# KOBO Brain

KOBO Brain turns a passage you select in Chrome into a linked Markdown note. Open the graph to explore relationships or use the wiki to search, edit, and follow a quote back to its source. The optional Claude Desktop connector reads an exported brain from a folder you choose.

## Install in Chrome

1. Download the [Chrome extension ZIP](https://github.com/verun-ai/kobo-extension/releases/latest/download/kobo-extension.zip) while signed in to GitHub with access to this private repository.
2. Unzip it somewhere permanent. In Chrome, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and choose the extracted folder containing `manifest.json`. From a source checkout, choose `extension/`.
3. Pin **KOBO Brain** and open it. Start your own brain or explore the example company. When updating an unpacked installation, export your brain, update the files in the same folder and click **Reload** in Chrome.

## Save a passage

Select text on a web page, right-click, and choose **Save to KOBO brain**. Review the findings and save. Web captures include a clickable HTTP or HTTPS source address with the page path, query, and fragment. This address also travels with the Markdown export. Consider the contents of source links before sharing your notes.

Use **File under → New folder…** to create a category such as Customers. That folder becomes available for later captures and typed notes. Brains with an existing investors folder continue to show Investor.

Chrome keeps the brain and its scan history in the extension’s local storage for this profile. Capturing a selection uses a temporary active-tab grant. The Chrome extension has no backend or account. A pending selection is staged locally during review. Cancelling or discarding it removes that selection without adding an entry to the scan history. Completed scans can include excerpts in their local history.

## Backup and restore

Choose **Export .zip** for a portable copy of the Markdown pages. Open it in an editor or restore it using **Import**. Import rebuilds the index, rechecks the text, and gives you a choice when it flags wording. Importing into a populated brain shows the file counts and lets you export the current brain before confirming replacement. The ZIP contains the pages and their written source tags. Scan history and browser preferences stay in your profile. The brain supports up to 200 files including its index.

## Connect Claude Desktop

1. In KOBO, choose **Connect Claude Desktop → Export brain**. Unzip the export somewhere permanent, for example in Documents.
2. Download the [Claude Desktop installer](https://github.com/verun-ai/kobo-extension/releases/latest/download/kobo-brain.mcpb) and open the `.mcpb` in Claude Desktop. Use a Claude Desktop version that supports local extensions with the UV runtime. Your organization may manage local extensions. The first launch needs internet access to install the locked Python dependencies.
3. In the installer, choose the extracted **KOBO Brain** folder containing `README.md`. Leave **Allow writing notes** off for read-only access. Enable the connector.
4. In a new Claude chat, ask **“List the files in my KOBO brain and read its README.”** The connector exposes overview, read, write, export, text scan, and source-read tools. Claude receives the content returned by the tools it calls. The connector supports up to 200 Markdown files and 64 MB of text in the selected folder.

Chrome and the connector use separate copies. To bring Claude’s edits back into Chrome, zip the folder and import it. To move newer Chrome notes to Claude, export again. If both copies changed, reconcile the Markdown files before replacing either copy. If Claude lists an empty brain, check that you selected the folder containing the Markdown files.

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
