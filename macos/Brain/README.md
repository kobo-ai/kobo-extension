# KOBO Brain for Mac · 0.6.1 beta

Local Apple silicon build for macOS 15 or later. Open the DMG and drag **KOBO Brain** to Applications. Use just one installed copy. This build has an ad hoc signature and has not been notarized for external distribution.

## Connect Dia

Install or update [KOBO Brain for Dia](../../README.md#install-in-chrome) from the same build. You can eject the DMG after installing the app.

1. If your Mac finds KOBO data, choose **Connect browser** and then **Open Dia**. Otherwise choose **Already using KOBO in your browser?**. You can also start from **Settings → Connect browser**.
2. In KOBO in Dia, choose **Connect Mac** under **Already using KOBO?** or **Settings**. Allow communication with native apps if Dia asks.
3. Check that the codes match, then choose **Allow connection** on your Mac.

If your Mac is empty, choose **Copy and connect** in Dia to bring over your Brain, deals and sources. If both have data, compare the counts and choose **Use Mac Brain** to keep using the Mac workspace. Your original browser copy stays intact. If Dia is empty, it connects immediately. If both are empty, create a Brain on the Mac.

Already connected? You can keep working. To repeat setup, choose **Connect browser** on the Mac and **Settings → Check connection** in Dia. The connection request expires after two minutes. KOBO listens only on this computer during setup. The browser sends its extension ID and a comparison code. Workspace data travels through native messaging.

To move data manually, export a full backup and select **File → Open Branch or Backup…** on the Mac. Restoring replaces the destination workspace. Browser settings, scan history, sharing drafts and permissions stay in the original profile.

## Import from Google Drive

Choose **Import → Import from Google Drive**. In Dia, connect the Mac app first. Select up to 25 files in your browser and return to KOBO. Review each copy, change its suggested branch or uncheck it, then choose **Add to Brain**. Suggestions use existing dot titles and local keyword rules. Each new dot links back to its original. Reimport skips files already in your Brain.

This is a one-time copy. Google Docs and Word documents import as text, Slides as plain text and Sheets as the first sheet only. Text PDFs up to 200 pages, plain text, Markdown and CSV are supported. The beta limits downloads to 5 MB each and 16 MB combined, and labels excerpts beyond 60,000 characters. Scanned images have no OCR. Only individually chosen files are read. The separate Drive export pilot is unchanged.

Google sign-in is limited to invited beta accounts. Sign in with the invited address and allow the browser to reopen KOBO Brain. The app uses a public Apple client ID, a custom callback scheme and PKCE. It requests online access only and discards the token after import. There is no client secret or configuration file to install.

## Save from Dia

The toolbar opens your Mac Brain in Dia. Choose **Open app** to switch to the desktop window. Use **⌃⇧B** with a selection to capture a quote or without one for a full page. Right-clicking a selection also works. Choose **Save under**, select a dot or deal, then **Save to Mac**.

After you quit KOBO, the next connected capture or workspace request starts the app in the menu bar. Dia keeps focus. Choose **Open app** in Dia or **Open KOBO Brain** in the menu bar to show the window.

While connected, both windows use the Mac workspace. Brain, Wiki, Deals, sources, scan history and backups use the same data. The browser holds the current view in memory. Settings and share drafts stay local to each app. The Mac app handles writes, backups and any enabled Claude sharing. It remembers the last 256 successful capture IDs to prevent duplicates.

An open editor delays refresh. If another window saves first, copy your draft and reopen the latest version before retrying. If the connection drops, open the Mac app and retry. KOBO never silently switches to the browser copy.

Choose **Disconnect Mac** in extension settings to return to the original browser copy. Connecting and disconnecting never merge or overwrite the two copies. To transfer later Mac edits back, export a full backup on the Mac and restore it in the disconnected browser. To remove the registration, delete only `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.kobonow.brain.json`. If you move the app or change the extension ID, repeat **Connect browser**. Approving a different extension replaces the previous registration for this macOS account.

## Try it

- **⌘1 / ⌘2 / ⌘3** switch between Brain, Wiki and Deals. **⌘F** searches the sidebar.
- Use the brain in the menu bar, **⌘N** in KOBO or **⌃⌥N** while KOBO is running for a note. Paste or type your text. In supporting apps, select text and use **Services → Save Selection to KOBO** for up to 4,000 characters. Webpage URLs and browser selections are still handled by the browser extension.
- **⌘O** opens a KOBO backup or .kobo file. Double-clicking a .kobo file in Finder opens the import review. Check the contents before adding anything. The Share button is hidden in this beta.
- **Connect Claude** makes a separate read-only connector for the Mac workspace. Review its scope before enabling it. Save the connector and install it in Claude Desktop. Existing installation and permissions in Claude may need updating. Disconnect from KOBO to remove the shared copy.
- **⌘E** exports a workspace ZIP. **File → Show Automatic Backups** opens the last ten saved versions. Closing the window keeps the app running. **⌘Q** quits.

## Local data

The application writes a version-checked JSON workspace under `~/Library/Application Support/KOBO Brain Beta/` and keeps portable ZIP snapshots in `Backups/`. These files contain readable data. Deletions can remain in older backups. On the welcome screen and in Settings, KOBO checks for known KOBO extension directories in standard Dia, Arc and Chrome profiles. It checks common unpacked locations, the Drive pilot ID and the extension previously approved on this Mac. It reads no profile files, notes or history. Custom install paths may be missed, and a disabled extension may leave a folder behind. A match only changes the setup suggestion. You approve the connection separately. Share drafts use the app's local WebKit storage. The optional Claude reading copy lives separately under `Claude/`. The Mac beta has no background browser sync, Drive pilot or automatic app updates.

## Build and verify

With the macOS Swift toolchain, Node and npm, run the following in this folder.

```sh
npm ci
npm run package
```

The build bundles the shared extension code and fonts locally, signs the app, runs a temporary WebKit workspace test and verifies the disk image in the repository's dist folder. To test an existing full backup without changing live data, run the installed binary with a ZIP path.

```sh
"/Applications/KOBO Brain.app/Contents/MacOS/KOBOBrain" --self-test "$HOME/Downloads/kobo-backup.zip"
```

The self-test uses an isolated folder and ephemeral WebKit storage. It exercises editing, retention, stale-write rejection, a WebKit reload, sharing, branch import, Claude file creation and disconnect, and the ZIP round trip. It does not install a connector or send data to Claude.

For the browser integration check, run this from the repository root with the installed beta. It uses a disposable Chromium profile, a temporary host registration inside that profile and a separate Mac test workspace.

```sh
node tests/mac-capture.test.js "$HOME/Applications/KOBO Brain.app" --pair
node tests/mac-capture.test.js "$HOME/Applications/KOBO Brain.app"
```

To check background launch, run the following in a logged-in Mac session. The test starts an isolated copy through the native host, sends concurrent quote and page saves, checks focus and window visibility, then briefly opens the test window.

```sh
python3 tests/mac-background.py "$HOME/Applications/KOBO Brain.app"
```
