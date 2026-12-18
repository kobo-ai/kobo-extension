# KOBO Brain for Mac · 0.3.1 beta

Local Apple silicon build for macOS 15 or later. Open the DMG and drag **KOBO Brain** to Applications. Use just one installed copy. This build has an ad hoc signature and has not been notarized for external distribution.

## Bring your workspace

1. In your preferred extension profile choose **Settings → Export backup**.
2. On the Mac welcome screen choose **Open a KOBO backup…** and select the ZIP. Leave it zipped.
3. Check the Brain counts and open **Deals**. If the Mac already has data, KOBO offers a backup before replacing it.

Restoring a ZIP is a one-time transfer. Save a separate backup of the destination first. Restoring replaces the destination workspace. Browser settings, scan history, sharing drafts and permissions stay in the original profile.

## Connect Dia

Install the app in Applications, launch it once and restore your backup before connecting. In Dia, open `chrome://extensions`, enable Developer mode and copy the 32-letter ID on the KOBO Brain card. Use the ID of the installation you actually use.

The beta requires Python 3 for one-time registration. The DMG includes `register.py` next to the app. In Terminal, replace EXTENSION_ID with your ID and run this while the disk image is mounted. Adjust the second path if you installed the app elsewhere.

```sh
python3 "/Volumes/KOBO Brain Beta/register.py" EXTENSION_ID "/Applications/KOBO Brain.app"
```

Open the extension’s **Settings → Connect Mac** and allow communication with native apps. The toolbar opens your Mac Brain in Dia. Choose **Open app** to switch to the desktop window. Use **⌃⇧B** with a selection to capture a quote or without one for a full page. Right-clicking a selection also works. Choose **Save under**, select a dot or deal, then **Save to Mac**.

After you quit KOBO, the next connected capture or workspace request starts the app in the menu bar. Dia keeps focus. Choose **Open app** in Dia or **Open KOBO Brain** in the menu bar to show the window.

While connected, both windows use the Mac workspace. Brain, Wiki, Deals, sources, scan history and backups use the same data. The browser holds the current view in memory. Settings and share drafts stay local to each app. The Mac app handles writes, backups and any enabled Claude sharing. It remembers the last 256 successful capture IDs to prevent duplicates.

An open editor delays refresh. If another window saves first, copy your draft and reopen the latest version before retrying. If the connection drops, open the Mac app and retry. KOBO never silently switches to the browser copy.

Choose **Disconnect Mac** in extension settings to return to the original browser copy. Connecting and disconnecting never merge or overwrite the two copies. To transfer later Mac edits back, export a full backup on the Mac and restore it in the disconnected browser. To remove the registration, delete only `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.kobonow.brain.json`. Moving the app or changing the extension ID requires running registration again. Registration permits one extension ID per macOS account.

## Try it

- **⌘1 / ⌘2 / ⌘3** switch between Brain, Wiki and Deals. **⌘F** searches the sidebar.
- Use the brain in the menu bar, **⌘N** in KOBO or **⌃⌥N** while KOBO is running for a note. Paste or type your text. In supporting apps, select text and use **Services → Save Selection to KOBO** for up to 4,000 characters. Webpage URLs and browser selections are still handled by the browser extension.
- **⌘O** opens a KOBO backup or .kobo file. Double-clicking a .kobo file in Finder opens the import review. Check the contents before adding anything. **Share** makes a local draft and can export a branch or social card.
- **Connect Claude** makes a separate read-only connector for the Mac workspace. Review its scope before enabling it. Save the connector and install it in Claude Desktop. Existing installation and permissions in Claude may need updating. Disconnect from KOBO to remove the shared copy.
- **⌘E** exports a workspace ZIP. **File → Show Automatic Backups** opens the last ten saved versions. Closing the window keeps the app running. **⌘Q** quits.

## Local data

The application writes a version-checked JSON workspace under `~/Library/Application Support/KOBO Brain Beta/` and keeps portable ZIP snapshots in `Backups/`. These files contain readable data. Deletions can remain in older backups. No browser profile files are read. Share drafts use the app's local WebKit storage. The optional Claude reading copy lives separately under `Claude/`. The Mac beta has no background browser sync, Drive pilot or automatic app updates.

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
node tests/mac-capture.test.js "$HOME/Applications/KOBO Brain.app"
```

To check background launch, run the following in a logged-in Mac session. The test starts an isolated copy through the native host, sends concurrent quote and page saves, checks focus and window visibility, then briefly opens the test window.

```sh
python3 tests/mac-background.py "$HOME/Applications/KOBO Brain.app"
```
