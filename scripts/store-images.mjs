// Makes the store screenshots and the large promotional tile from the extension's own pages:
//   store/screenshot-1-history.png … screenshot-5-archive.png   1280 × 800
//   store/tile-1400x560.png                                      large promotional tile
// The logo and the small tile come from `npm run icons`. The made-up chats, the server and Edge
// come from scripts/store/studio.mjs.
// Usage: npm run store-images   (EDGE_PATH=<msedge.exe> if Edge is installed elsewhere)
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LOGO, toSvg } from './logo.ts';
import { archiveWindow, chatWindow, escapeHtml, GROUNDS, lit, openStudio, popupWindow, root, saveDialogWindow } from './store/studio.mjs';

const out = path.join(root, 'store');
const SHOT = { width: 1280, height: 800 };
const TILE = { width: 1400, height: 560 };

/**
 * Each image: one benefit in a headline (its *starred* part lit) and a line under it, on one of
 * the grounds, beside or above the extension's real pages, shown as windows. The words sit in
 * `copy`: a column at `x`, `width` wide, centred in the height or at `y`, aligned left or centred.
 * Each image is composed around its one focal point, so no two share a layout.
 */
const SCENES = [
  {
    // The core job: a capture running, the popup whole beside the words.
    file: 'screenshot-1-history.png',
    ground: 'blue',
    copy: { x: 72, width: 520 },
    headline: ['Capture the whole chat.', '*Not just the screen.*'],
    text: 'Archive the entire conversation, or only a recent period.',
    windows: [popupWindow('capture', { zoom: 1.55, x: 636, width: 589 })],
  },
  {
    // The difference from other exporters: the picture in the chat, large, under a centred line.
    file: 'screenshot-2-images.png',
    ground: 'light',
    copy: { x: 72, y: 76, width: 1136, align: 'center' },
    headline: ['Keep the conversation. *And its images.*'],
    text: 'Screenshots and photos are saved with the messages they belong to.',
    windows: [chatWindow({ zoom: 1.4, x: 101, y: 236, width: 1078, height: 640 })],
  },
  {
    // What comes out: the formats, in the dialog that saves a chat, with the words on the right.
    file: 'screenshot-3-export.png',
    ground: 'deep',
    copy: { x: 840, width: 368 },
    headline: ['Your chats.', '*Your format.*'],
    text: 'A PDF, plain text, JSON, or a ZIP with Markdown and the images.',
    windows: [saveDialogWindow({ zoom: 1.3, x: 88, y: 'middle', width: 728, height: 700 })],
  },
  {
    // Recovery: the popup close up and cut by the top edge, so the end of what it says (the gap it
    // will fill) and the large Resume button lead; the words under it, centred.
    file: 'screenshot-4-resume.png',
    ground: 'blue',
    copy: { x: 72, y: 548, width: 1136, align: 'center' },
    headline: ['Interrupted? *Pick up where you left off.*'],
    text: 'Resume fills the gap and stores each message only once.',
    windows: [popupWindow('resume', { zoom: 2.4, x: 184, width: 912, height: 1200, y: undefined, cut: { selector: '#resume-text', lines: 3, margin: 4 } })],
  },
  {
    // The archive: the list of chats running off the right and bottom edges, the words beside it.
    file: 'screenshot-5-archive.png',
    ground: 'light',
    copy: { x: 72, width: 400 },
    headline: ['All your chats.', '*One local archive.*'],
    text: 'Search every chat, see which are complete, and back them all up in one file.',
    windows: [archiveWindow({ zoom: 1.1, x: 520, y: 96, width: 880, height: 760 })],
  },
];

/** The large promotional tile: the name, what it is for, and the archive with the save dialog. */
const TILE_SCENE = {
  file: 'tile-1400x560.png',
  ground: 'blue',
  lockup: true,
  copy: { x: 88, width: 480 },
  headline: ['Your Teams chats.', '*Yours to keep.*'],
  text: 'Capture, archive and export your conversations. Stored on your own computer.',
  windows: [
    archiveWindow({ zoom: 0.95, x: 680, y: 48, width: 800, height: 560 }),
    saveDialogWindow({ zoom: 0.9, x: 930, y: 212, width: 504, height: 600 }),
  ],
};

/** An image's page: the words, and each window as a frame of the extension's page. */
function stagePage(scene, size, frameSrc) {
  const ground = GROUNDS[scene.ground];
  const copy = scene.copy;
  const center = copy.align === 'center';
  const lockup = scene.lockup ? `<div class="lockup">${toSvg(128, 128, LOGO.shapes.slice(1), 'Logo')}<span>Teams Chat Scraper</span></div>` : '';
  const headline = scene.headline.map(lit).join('<br>');
  const windows = scene.windows
    .map((w, i) => {
      const place = `left: ${w.x}px; top: ${typeof w.y === 'number' ? w.y : 0}px; width: ${w.width}px; height: ${w.height ?? size.height}px; border-radius: ${Math.round(8 * w.zoom)}px;`;
      return `<iframe id="w${i}" class="window" style="${place}" src="${frameSrc(w)}"></iframe>`;
    })
    .join('');
  const column = copy.y === undefined ? 'top: 0; bottom: 0; justify-content: center;' : `top: ${copy.y}px;`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    html, body { margin: 0; width: ${size.width}px; height: ${size.height}px; overflow: clip; }
    body { position: relative; background: ${ground.background}; color: ${ground.ink}; font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
    .copy { position: absolute; left: ${copy.x}px; width: ${copy.width}px; ${column} display: flex; flex-direction: column; align-items: ${center ? 'center' : 'flex-start'}; text-align: ${center ? 'center' : 'left'}; }
    h1 { margin: 0; font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; font-weight: 600; font-size: ${scene.lockup ? 56 : 46}px; line-height: ${scene.lockup ? 64 : 54}px; }
    .accent { color: ${ground.accent}; }
    p { margin: 16px 0 0; font-size: 20px; line-height: 30px; color: ${ground.muted}; }
    .lockup { display: flex; align-items: center; gap: 12px; margin-bottom: 32px; font-size: 21px; line-height: 28px; font-weight: 600; }
    .lockup svg { width: 40px; height: 40px; display: block; margin: -4px; }
    .window { position: absolute; display: block; border: 0; background: #f5f5f7; box-shadow: ${ground.shadow}; }
    .window.isolated { background: transparent; }
  </style></head><body>
    <div class="copy">${lockup}<h1>${headline}</h1><p>${escapeHtml(scene.text)}</p></div>
    ${windows}
  </body></html>`;
}

const images = [...SCENES.map((scene) => [scene, SHOT]), [TILE_SCENE, TILE]];
const studio = await openStudio(images.flatMap(([scene]) => scene.windows));
try {
  for (const [scene, size] of images) {
    await studio.stage(`/store/${scene.file.replace('.png', '.html')}`, stagePage(scene, size, studio.frameSrc), size, scene.windows);
    await writeFile(path.join(out, scene.file), await studio.page.screenshot());
    console.log(`Wrote store/${scene.file}`);
  }
} finally {
  await studio.close();
}
