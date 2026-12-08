# KOBO Brain — Privacy policy (draft)

Last updated: 8 December 2026. Draft for review by counsel before publication. Items in [brackets] must be filled in.

**Who is responsible:** [legal entity, address], contact: [e-mail].

**Summary:** KOBO stores your brain on your device by default. If you connect Google Drive, the extension sends a reading copy directly to your Google account. KOBO operates no server for this transfer.

**What is stored, and where:** Your notes ("the brain"), their scan status and the scan log are stored by your Chrome browser on your device, in the extension's local storage. Optional Drive sync sends saved page contents, categories and source links. Pending selections, scan history and browser preferences stay in your profile.

**What is read from web pages:** Only when you choose "Save to KOBO brain": the text you marked in the active tab, and how that text is styled, in order to separate visible text from hidden text. The page address and title are stored with the note as its source. Web captures retain the full HTTP(S) source address including its query and fragment, with embedded login credentials removed. A pending selection is staged in local storage during review. Cancelling it clears the staged selection. Completed scans can record excerpts in the local scan history.

**Folders and files:** "Scan a folder" and "Import" read only the folder or file you pick in the browser's own dialog. Files are read on your device and are not changed or uploaded.

**Google Drive:** After you connect your Google account, the extension uses the drive.file permission to create and update one Google Doc. That document inherits your Google Drive access controls. Disconnect stops future updates and leaves the existing copy in Drive. You may delete it there.

**Optional Claude Desktop connector:** “Download for Claude” creates a personal installer on the device containing your saved Markdown pages. Anyone who receives this file can read the pages. The snapshot connector can list and read the included pages, and Claude receives the content returned by those tools. The separate folder connector can read files in the folder you select and can write when you enable that option.

**Feedback:** "Give feedback" opens your own e-mail program with a draft. What you send is your decision and reaches us as ordinary e-mail.

**Deleting your data:** "Start over" deletes the brain and the log. Removing the extension deletes the browser’s local copy. A previously synced Google Doc remains in Drive until you delete it. "Export .zip" gives you a copy first.

**Changes:** If a later version connects to other services (for example an AI tool or cloud storage), this will be optional, switched on by you, and described here before it ships.
