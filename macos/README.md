# KOBO Capture for Mac

Run `npm run package:mac` from the repository root on a Mac with the Swift toolchain. Unzip `dist/kobo-capture-mac.zip` in a local folder outside iCloud Drive. The app is signed locally for the build machine’s architecture and has no distribution notarization.

1. Open **KOBO Capture**. Paste text or use **Paste text** to append what you copied.
2. Check the selection and add a title. **Save for KOBO** opens the standard macOS save dialog.
3. Drag the saved TXT file from Finder into **Brain**, check the scan and choose **Add 1 file to the brain**.

Apps that expose selected text through macOS Services can also offer **Capture in KOBO** after the system registers the app. If the service is missing, use the paste button.

The app reads the clipboard only when you paste. It does not record an originating URL, send content over the network, or write directly into the browser profile. Include source details in your text if needed. The saved file remains on disk after import. A synced save location can copy it to a cloud provider.
