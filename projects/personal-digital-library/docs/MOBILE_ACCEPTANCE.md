# Real-device PWA launch acceptance

Run on physical Android Chrome and iOS Safari (also installed Home Screen app). Record device model, OS, browser, app build, result, screenshots and failures. Repeat with a small selectable-text licensed PDF and a large PDF near the supported limit. Use approved HTTPS staging and synthetic accounts. Confirm service worker activation by reloading while online first.

| # | Action and expected result | Android | iOS |
|---|---|---|---|
| 1 | Save to My Library without download. Saved, but not offline. | Pending | Pending |
| 2 | Download an unsaved book. Byte progress moves and saved flag remains false. | Pending | Pending |
| 3 | Pause mid-transfer when supported, then resume via Range or safe full restart; final hash passes. | Pending | Pending |
| 4 | Cancel a transfer, no playable partial; retry succeeds. | Pending | Pending |
| 5 | Airplane mode: open Offline Downloads and read PDF including navigation/zoom. | Pending | Pending |
| 6 | While offline, read pages, create/edit bookmarks and notes, and highlight selectable text. | Pending | Pending |
| 7 | Close/force-close browser or Home Screen app, reopen offline; file and records persist. | Pending | Pending |
| 8 | Save/unsave online; My Library and Offline Downloads remain independent. | Pending | Pending |
| 9 | Remove download; records remain. Redownload and verify records. | Pending | Pending |
| 10 | Interrupt/corrupt response via approved staging proxy; no completed record or prior version corruption; quota failure visible. | Pending | Pending |
| 11 | Admin replaces/re-publishes PDF; reconnect, notice Update available, verified update replaces old copy. | Pending | Pending |

Also test offline annotation edits/deletes and progress, reconnect and verify pending status clears only after acknowledgement; verify on second device. Edit same note offline on both devices and verify both revisions recoverable. Check personal documents/notes absent from server. Test Google sign-up, returning account, logout, expiry, suspension and restoration. Suspended sessions must fail APIs; already granted offline copies can still be read. Verify accessibility and mobile navigation.

Not executed on physical devices here. Desktop service/unit tests do not substitute.
