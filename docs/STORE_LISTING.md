# Store listing (Edge Add-ons)

What to enter in Microsoft Partner Center when submitting the extension, and how to build the file to upload. The texts below are ready to paste.

## Build the upload

1. Set the new version in `package.json` (the build copies it into the manifest).
2. Run `npm run check`, and the parts of [MANUAL_CHECKLIST.md](MANUAL_CHECKLIST.md) the release touches.
3. Run `npm run package`. It builds `dist/` without source maps and writes `release/teams-chat-scraper-<version>.zip`. It refuses a build whose manifest version differs from `package.json`, or one with source maps or files missing.
4. Upload that ZIP. `release/` is not committed.

## Listing

| Field | Value |
| --- | --- |
| Name | Teams Chat Scraper (from the manifest) |
| Short description | Saves the Microsoft Teams Web chats you can already see to this browser and exports them. Not affiliated with Microsoft. (from the manifest, 132 characters at most) |
| Category | Productivity |
| Privacy policy URL | The public address of [PRIVACY.md](PRIVACY.md), for example `https://github.com/willywiraa/teams-chat-scraper/blob/main/docs/PRIVACY.md`. That address works only while the repository is public; otherwise publish the policy somewhere public and use that address. |
| Logo (300 × 300) | `store/logo-300.png` |
| Small promotional tile (440 × 280) | `store/tile-440x280.png` |
| Screenshots (1280 × 800) | `store/screenshot-1-history.png` to `store/screenshot-5-archive.png`, in that order: a capture of the whole chat running, the images in a chat with its saved-images window, the four formats, an interrupted run beside the same run resumed, the archive's chat list. |
| Large promotional tile (1400 × 560) | `store/tile-1400x560.png` |
| YouTube video URL | Optional. The address of `store/video-1920x1080.mp4` once it is on YouTube (Public or Unlisted); see [The video](#the-video). |
| Search terms | Teams chat export · Teams chat with images · Teams chat backup · save Teams chat as PDF · Teams chat history · chat archive · Teams Web |

The screenshots and tiles set the extension's real pages, enlarged and filled with made-up chats (every name, message and picture in them is invented), beside one headline and one line each. Each is composed around its own focal point (the popup during a capture, a picture in a chat and the chat's saved images, the formats, a run before and after Resume, the chat list; on the large tile, the capture popup in front of the archive with the save dialog beside it) on the brand blue running to navy (the full history, the formats, Resume and the large tile) or an off-white with a blue cast (images, archive); the video also uses a deep navy. The small tile, which the store shows beside the extension's name in its lists, is the logo as an app icon on a pale blue ground; `store/tile-440x280-spotlight.png` is another version to upload in its place, the logo alone in a spotlight on a darker blue. Each ground has a soft pool of light behind the product, placed per image, and a fine grain under the windows; the windows have layered shadows. The formats image shows the four formats the save dialog offers as sheets of paper with a folded corner, each in a tint of its own with a drawing of what it holds (a printer for the PDF the browser prints, lines of text, braces for JSON, a zip for the ZIP package), rather than the dialog itself: the store asks that screenshots describe the extension's functionality accurately, not that they show its pages (Microsoft's [publishing guide](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension) and [developer policies](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked December 2026: screenshots 1280 × 800 or 640 × 480, at most six; the large tile a PNG; no file-size limit given). The capture shown is a modest chat (1,186 messages in 18 minutes), at the same pace as earlier sets, not a speed claim. Its popup is the one shown with **Background capture** turned on; the images were made with version 1.13.0. The video is still the one made with 1.12.0, when the popup said *Keeps going while you use other tabs.* Run `npm run store-video` before uploading it. The setting is off at first, so the words beside it say that it has to be turned on. The words are set in Segoe UI Variable, the face of Windows and of the extension's own pages; Inter was considered and left out, as a bundled display face made the pages read as a web product when Geist was tried in 1.10 (see [DESIGN.md](../DESIGN.md)). `npm run store-images` photographs them in Edge without a window and writes the five screenshots, both tiles and the video's thumbnail. Run it again after a change to the pages. Earlier sets are kept in `store/previous/` for comparison: `v1` the first, `v2` the second, `v3` the formats image, Resume and both tiles as they were before a later change, `v4` the full history, Resume, the large tile, the video and its thumbnail from before captures could go on in the background (1.12.0), and `v5` the full history, Resume, the archive, the large tile and the thumbnail from before the popup and the archive page were reworded (1.13.0). The pages' clock is set to 12 December 2026, so "yesterday" and "20 hours ago" in them stay the same. The logo comes from `npm run icons`.

### The video

`npm run store-video` makes `store/video-1920x1080.mp4` (1920 × 1080, 40 seconds, no sound) from the same pages and chats as the screenshots. A pointer uses the real pages: it starts a capture of the full history, scrolls a chat to its pictures, opens a chat's saved images, chooses each format in the save dialog, resumes an interrupted run and searches the archive. The capture's counters are shown sped up, and the video says so; the resumed run's clock runs at the video's own pace. Opening the popup from the toolbar is not shown, since that would mean drawing the browser's own interface. It needs ffmpeg (`winget install Gyan.FFmpeg`, or set `FFMPEG_PATH`). Upload the video to YouTube yourself, as Public or Unlisted (a private video does not play in the store), and paste its address in Partner Center.

| YouTube field | Value |
| --- | --- |
| Title | Teams Chat Scraper: save Teams Web chats with their pictures |
| Description | Teams Chat Scraper is an extension for Microsoft Edge that saves the Teams Web chats you can already see to your own computer, with the pictures in them. Capture the whole history, resume a capture that stopped, and save a chat as a PDF, text, JSON or a ZIP with Markdown. With one setting on, a capture goes on while you use other tabs or minimise Edge; the Teams tab itself stays open. Nothing is sent anywhere. The chats in this video are made up. Not affiliated with Microsoft. |
| Thumbnail | `store/video-thumbnail.png` (a custom thumbnail needs a verified YouTube account; without one, pick a frame) |
| Audience | Not made for kids |

### Screenshot captions

Optional in Partner Center. One per screenshot, in order:

1. A full-history capture: it scrolls back through the chat and saves the pictures as it goes. With one setting on, it keeps going while you use other tabs or minimise Edge.
2. Pictures people post are saved with their messages, shown in place, and gathered for each chat.
3. Save a chat as a PDF with its pictures, or as text, JSON or a ZIP with Markdown.
4. Teams tab or Edge closed too early? Resume names the gap and picks up where the run ended.
5. Every saved chat in one place, with how complete its history is and how many pictures it holds.

### Description

It leaves out what the screenshots already show.

```text
Teams Chat Scraper saves the Microsoft Teams chats you can already open in Teams Web to your own computer, so you can read, search and export them later.

More than the message text
Each message keeps its sender, exact time, replies, mentions, reactions and edits. Attachments are saved as names and links, not as the files themselves.

Keep working while it runs
An optional setting lets a capture continue while you use other tabs or minimise Edge. With it off, the capture pauses until you return to the Teams tab.

Easy to keep up to date
Come back to a chat later and capture only the messages that are new since last time.

Private by design
It works in your existing Teams session, with no extra account, admin approval or Microsoft Graph access. Nothing is sent to a server, and there is no tracking or analytics.

Good to know
• Works with Teams Web in Microsoft Edge, not the desktop app.
• Keep the Teams tab open during a capture, even when you work elsewhere. Closing the tab or Edge interrupts it; Resume continues it later.
• Long chats can take a while.
• While a capture runs in the background, Teams may mark new messages in that chat as read.
• Removing the extension deletes its archive, so make a backup first.
• Changes Microsoft makes to Teams may affect capturing until an update is released.

Teams Chat Scraper is an independent extension, not affiliated with or endorsed by Microsoft.
```

## Single purpose

Archive the Microsoft Teams Web chats the user opens into local browser storage, and save them as files.

## Permissions

| Permission | Why it is needed |
| --- | --- |
| Host access to `teams.microsoft.com`, `teams.cloud.microsoft`, `teams.live.com` | The content script runs only on Teams Web. It reads the messages of the open chat as the page displays them and scrolls that chat so Teams loads older messages. No other site is accessed. |
| `storage` | Keeps the settings, the choices for saved files, the name of the last file saved after a capture and the time of the last full backup in local extension storage. |
| `unlimitedStorage` | A long chat history with its pictures can be larger than the default storage quota. The archive is kept in the extension's IndexedDB database on this computer. |
| `scripting` | **Connect to this tab** adds the extension's own content script to a Teams tab that was already open when the extension was installed or updated, so the user does not have to reload Teams. Only the bundled `content.js` is injected, and only into Teams tabs. |
| `sidePanel` | Shows the capture controls in the side panel, which stays open during a long capture while the popup would close. |
| `power` | Keeps the screen and the computer awake while a capture is running, so a long capture is not cut off by sleep. The request is released when the capture ends or is paused. |
| `alarms` | Checks once a minute, only while the computer is kept awake, that a capture is still running, and lets the computer sleep again if its tab was closed or reloaded. |
| `offscreen` | Opens one hidden extension page during a capture, only when **Background capture** is on. It holds the tab capture below, which a service worker cannot. |
| `tabCapture` (optional) | Not granted on installation. Requested only when the user turns on **Background capture**. A browser does not draw a hidden tab, so Teams stops loading messages; a tab being captured is still drawn. The Teams tab is captured only while a run is in progress, at the smallest size and one frame a second, without sound. The stream is not displayed, read, recorded or sent. Turning the setting off removes the permission. |

No remote code is loaded or run. All scripts are part of the package.

## Data disclosures

| Question | Answer |
| --- | --- |
| Personal data handled | Personal communications (message text, pictures and attachment names and links), and names and Teams user ids of the people in the chats, as Teams shows them. |
| Where it goes | Only into the extension's storage in the user's browser profile, and into files the user saves. Nothing is sent to the developer or to third parties. |
| Sold or transferred | No. |
| Used for anything else | No: no advertising, analytics, profiling or creditworthiness. |
| Network requests | Only to save a picture that the open chat displays, when neither the page's copy nor the browser cache can be read: the same address the page loaded it from. The user can turn picture saving off. |

## Notes for certification

> Testing needs a Microsoft account with Teams (a free personal account works on teams.live.com). Open a chat with a few messages in Teams Web, click the extension, keep **Full history** and click **Capture the full history and save a PDF** at the bottom. When the capture ends, a tab opens with the print dialog. Then click the archive button at the top of the popup to see the chat on the archive page, and try **Save a file…** on the chat's page.
>
> To test background capture (the optional `tabCapture` permission): on the archive page, under **Settings**, tick **Background capture**, allow it when Edge asks, and click **Save settings**. Start a capture from the toolbar button on the Teams tab, then open another tab or minimise Edge. The capture goes on, and the popup on the Teams tab says *Background capture is on: you can use other tabs or minimise Edge. Keep this tab open.* Closing the Teams tab interrupts it, and the popup then offers **Resume extraction** in that chat.
>
> The extension reads only the rendered page of the chat the user opens. It does not use any Microsoft API, does not read tokens or cookies, and sends no data anywhere. It is not affiliated with Microsoft; "for Microsoft Teams" describes what it works with. The logo is its own (a white archive box shaped like a speech bubble, on a blue tile), not a Microsoft logo or colour.
