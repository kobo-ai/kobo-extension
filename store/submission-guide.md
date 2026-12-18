# Submit KOBO Brain to the Chrome Web Store

The first upload creates a dashboard item and gives it a permanent extension ID. The second upload is the version to send to reviewers. The Google Drive pilot, local installer and Chrome Web Store packages serve different installations.

## 1. Register the publisher

Open the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole/) with the company-controlled Google account that should manage KOBO. Complete any registration, two-step verification, publisher identity, contact and trader fields Google shows. A first-time publisher pays the one-time registration fee. Use the company’s verified details for the publisher profile. [Registration instructions](https://developer.chrome.com/docs/webstore/register)

## 2. Create the draft and copy its ID

Choose **Add new item → Choose file → Upload** and select `dist/kobo-store-first-upload.zip`. Leave the item in Draft. Copy the 32-letter item ID shown by Google. This ZIP uses version 0.0.0.1 and works locally. Its purpose is to reserve the Store identity before configuring Drive.

To regenerate it from the repository, run `npm run package:store-draft`. The Store manifest is at the ZIP root. [Google’s upload instructions](https://developer.chrome.com/docs/webstore/publish)

## 3. Connect the Store identity to Google Drive

Create a **Chrome Extension** OAuth client for the exact Store item ID in Google Auth Platform. Use a production Google Cloud project and retain the existing test project for the pilot. In the production project, enable the Google Drive API, configure branding, support contact and privacy URL, and request only `https://www.googleapis.com/auth/drive.file`. Under Clients, enter the item ID and complete ownership verification if prompted. For a public release, set the OAuth audience to External / In production and complete any branding or domain checks Google requests. This allows reviewers and users to use their own eligible Google account. [Chrome OAuth instructions](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth) · [Google production guidance](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance)

Copy the **public client ID**. In the repository root, build the release (replace the quoted value below).

```sh
KOBO_GOOGLE_CLIENT_ID='YOUR_STORE_CLIENT_ID' npm run package:store-release
```

Upload `dist/kobo-store-release.zip` under **Package** on the **same draft item**. This build uses version 0.12.0, includes the optional Drive permissions and leaves signing to the Store. For a local test that exercises the same identity, obtain the Store public key from the Package tab and build an unpacked test copy using the steps in the [README](../README.md#package-a-drive-enabled-chrome-build). Confirm the ID in chrome://extensions matches the Store ID.

## 4. Publish the privacy page and complete the listing

Give the KOBO website maintainer the single file `extension/privacy.html`. Serve it on a stable HTTPS URL on the company domain, for example `https://kobonow.com/brain-privacy.html`. This is a proposed address until the page is deployed. Open the actual URL in a signed-out window and check the title “KOBO Brain privacy policy,” the Drive section and the support email. Link it from the website and enter that same URL in the Web Store Privacy practices tab and Google OAuth branding. The bundled copy is also available offline from the extension.

Use [the prepared listing](chrome-web-store.md) for Store listing, Privacy practices and Test instructions. Upload the 128 × 128 icon and the five screenshots named there. Select the distribution countries and the accurate pricing declaration for the version being released. Choose **Public** for a searchable launch, **Unlisted** for installation by link, or **Private** for a limited test group. Google reviews all three. [Listing fields](https://developer.chrome.com/docs/webstore/cws-dashboard-listing) · [Distribution options](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution)

## 5. Verify the release and send it for review

Follow the reviewer instructions on a fresh Chrome profile. With an eligible Google account, confirm one Doc is created, a second edit updates that same Doc, and disconnect stops later updates. Check that the release still supports local capture and export when Drive is declined. Test Claude separately with a sample note if you plan to demonstrate the integration. Record the version and result. A test account in the pilot project or a mocked sync test does not verify the production registration.

Select **Submit for review**. For control over launch timing, turn off automatic publishing in the confirmation dialog. Monitor the Dashboard and publisher email. If Google requests changes, use the stated issue to update the listing or package, increase the package version for a new upload, and resubmit. An approved deferred item can be published within 30 days. After publication, open the Store listing in a clean Chrome profile and verify **Add to Chrome** and the optional Drive connection. [Review process](https://developer.chrome.com/docs/webstore/review-process/) · [Deferred publishing](https://developer.chrome.com/docs/webstore/publish#deferred_publishing_option)
