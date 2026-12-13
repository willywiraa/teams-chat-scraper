// Makes the store's images from the extension's own pages:
//   store/screenshot-1-history.png … screenshot-5-archive.png   1280 × 800
//   store/tile-1400x560.png, store/tile-440x280.png              the promotional tiles
//   store/video-thumbnail.png                                    1920 × 1080, for the YouTube video
// The logo comes from `npm run icons`. The made-up chats, the server, Edge and the grounds come from
// scripts/store/studio.mjs.
// Usage: npm run store-images   (EDGE_PATH=<msedge.exe> if Edge is installed elsewhere)
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LOGO, toSvg } from './logo.ts';
import { archiveWindow, chatWindow, escapeHtml, galleryWindow, groundCss, GROUNDS, lit, openStudio, popupWindow, root, saveDialogWindow } from './store/studio.mjs';

const out = path.join(root, 'store');
const SHOT = { width: 1280, height: 800 };

/**
 * The four formats the save dialog offers, with the extension's own icon for each (src/ui/save-form.ts)
 * and a restrained colour of their own, so they can be told apart at a glance. They are equals, so
 * their cards share one size and layout.
 */
const FORMATS = [
  { name: 'PDF', label: 'Ready to share', icon: 'printer', color: '#ff9f93' },
  { name: 'TXT', label: 'Plain text', icon: 'file-text', color: '#c9d7ee' },
  { name: 'JSON', label: 'Structured data', icon: 'file-braces', color: '#ffd27a' },
  { name: 'ZIP', label: 'Markdown and images', icon: 'file-archive', color: '#86e0cb' },
];

/**
 * Each image: one benefit in a headline (its *starred* part lit) and a line under it, on one of
 * the grounds with its light where the eye should go, beside or above the extension's real pages,
 * shown as windows. The words sit in `copy`: a column at `x`, `width` wide, centred in the height
 * or at `y`, aligned left or centred. Each image is composed around its one focal point, so no two
 * share a layout or a light.
 */
const IMAGES = [
  {
    // The core job: a capture running, the popup whole beside the words, in a pool of light.
    file: 'screenshot-1-history.png',
    size: SHOT,
    ground: 'ambient',
    lights: [{ x: 930, y: 400, w: 1320, h: 1120 }, { x: 180, y: 160, w: 900, h: 640, strength: 0.2 }],
    copy: { x: 72, width: 520 },
    headline: ['Capture the whole chat.', '*Not just the screen.*'],
    text: 'Archive the entire conversation, or only a recent period.',
    windows: [popupWindow('capture', { zoom: 1.55, x: 636, width: 589 })],
  },
  {
    // The difference from other exporters: a picture in its place in the chat, and the chat's
    // saved images, browsed in their own window beside it.
    file: 'screenshot-2-images.png',
    size: SHOT,
    ground: 'light',
    lights: [{ x: 720, y: 560, w: 1300, h: 760 }],
    copy: { x: 72, y: 60, width: 1136, align: 'center' },
    headline: ['Keep the conversation. *And its images.*'],
    text: 'Screenshots and photos are saved with the messages they belong to.',
    windows: [
      chatWindow({ zoom: 1.1, x: 56, y: 204, width: 768, height: 640 }),
      galleryWindow({ zoom: 0.9, x: 744, y: 250, width: 520, height: 700 }),
    ],
  },
  {
    // What comes out: the four formats as cards, on the deep ground, the words beside them.
    file: 'screenshot-3-export.png',
    size: SHOT,
    ground: 'deep',
    lights: [{ x: 904, y: 400, w: 900, h: 760 }, { x: 160, y: 120, w: 700, h: 500, strength: 0.5 }],
    copy: { x: 72, width: 420 },
    headline: ['Your chats.', '*Your format.*'],
    text: 'Four formats, from a PDF to share to data you can import again.',
    cards: { x: 600, y: 190, width: 296, height: 200, gap: 16 },
    windows: [],
  },
  {
    // Recovery: the popup whole, under a centred line, with the light on its Resume button.
    file: 'screenshot-4-resume.png',
    size: SHOT,
    ground: 'ambient',
    lights: [{ x: 640, y: 490, w: 1500, h: 1080 }, { x: 640, y: 40, w: 1100, h: 320, strength: 0.2 }],
    copy: { x: 72, y: 52, width: 1136, align: 'center' },
    headline: ['Interrupted? *Pick up where you left off.*'],
    text: 'Resume fills the gap and stores each message only once.',
    windows: [popupWindow('resume', { zoom: 1.4, x: 374, width: 532, y: undefined, bottom: 40 })],
  },
  {
    // The archive: the whole width of the chat list beside the words, running off the bottom only.
    file: 'screenshot-5-archive.png',
    size: SHOT,
    ground: 'light',
    lights: [{ x: 860, y: 430, w: 1100, h: 820 }],
    copy: { x: 72, width: 370 },
    headline: ['All your chats.', '*One local archive.*'],
    text: 'Search every chat, see which are complete, and back them up in one file.',
    windows: [archiveWindow({ zoom: 0.95, x: 470, y: 96, width: 770, height: 760 })],
  },
  {
    // The large tile: the name, what it is for, and the archive with the save dialog over its right
    // side, so the names and counts stay in view and nothing is cut mid-column.
    file: 'tile-1400x560.png',
    size: { width: 1400, height: 560 },
    ground: 'ambient',
    lights: [{ x: 1000, y: 280, w: 1400, h: 960 }, { x: 160, y: 120, w: 900, h: 520, strength: 0.2 }],
    lockup: true,
    copy: { x: 88, width: 480 },
    headline: ['Your Teams chats.', '*Yours to keep.*'],
    text: 'Capture, archive and export your conversations. Stored on your own computer.',
    windows: [
      archiveWindow({ zoom: 0.9, x: 600, y: 60, width: 772, height: 560 }),
      saveDialogWindow({ zoom: 0.85, x: 950, y: 168, width: 476, height: 600 }),
    ],
  },
  {
    // The small tile: the mark alone, in a pool of light. No words, so it holds whatever the name.
    file: 'tile-440x280.png',
    size: { width: 440, height: 280 },
    ground: 'blue',
    lights: [{ x: 220, y: 138, w: 460, h: 340 }],
    mark: true,
    windows: [],
  },
  {
    // The video's thumbnail: what the video shows, the popup capturing over the archive.
    file: 'video-thumbnail.png',
    size: { width: 1280, height: 720 },
    scale: 1.5,
    ground: 'ambient',
    lights: [{ x: 880, y: 420, w: 1360, h: 1060 }, { x: 160, y: 140, w: 860, h: 560, strength: 0.2 }],
    lockup: true,
    big: true,
    copy: { x: 80, width: 470 },
    headline: ['Capture.', 'Archive.', '*Export.*'],
    windows: [
      archiveWindow({ zoom: 0.85, x: 600, y: 64, width: 800, height: 720 }),
      popupWindow('capture', { zoom: 1.12, x: 520, width: 426, y: undefined, bottom: 40 }),
    ],
  },
];

/** The four format cards, two by two, at `cards`. */
function cardsHtml(cards, icons) {
  return FORMATS.map((format, i) => {
    const left = cards.x + (i % 2) * (cards.width + cards.gap);
    const top = cards.y + Math.floor(i / 2) * (cards.height + cards.gap);
    return `<div class="card" style="left: ${left}px; top: ${top}px; width: ${cards.width}px; height: ${cards.height}px; --tint: ${format.color};">
      <div class="glyph">${icons[format.icon]}</div>
      <div class="name">${escapeHtml(format.name)}</div>
      <div class="label">${escapeHtml(format.label)}</div>
    </div>`;
  }).join('');
}

/** An image's page: the ground, the words, any cards, and each window as a frame of the extension's page. */
function stagePage(scene, frameSrc, icons) {
  const { size, copy } = scene;
  const ground = GROUNDS[scene.ground];
  const logo = toSvg(128, 128, LOGO.shapes.slice(1), 'Logo');
  const windows = scene.windows
    .map((w, i) => {
      const place = `left: ${w.x}px; top: ${typeof w.y === 'number' ? w.y : 0}px; width: ${w.width}px; height: ${w.height ?? size.height}px; border-radius: ${Math.round(8 * w.zoom)}px;`;
      return `<iframe id="w${i}" class="window" style="${place}" src="${frameSrc(w)}"></iframe>`;
    })
    .join('');
  let words = '';
  if (copy) {
    const center = copy.align === 'center';
    const column = copy.y === undefined ? 'top: 0; bottom: 0; justify-content: center;' : `top: ${copy.y}px;`;
    const lockup = scene.lockup ? `<div class="lockup">${logo}<span>Teams Chat Scraper</span></div>` : '';
    const text = scene.text ? `<p>${escapeHtml(scene.text)}</p>` : '';
    words = `<div class="copy" style="left: ${copy.x}px; width: ${copy.width}px; ${column} align-items: ${center ? 'center' : 'flex-start'}; text-align: ${center ? 'center' : 'left'};">${lockup}<h1>${scene.headline.map(lit).join('<br>')}</h1>${text}</div>`;
  }
  const h1 = scene.big ? [84, 88] : scene.lockup ? [56, 64] : [46, 54];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    html, body { margin: 0; width: ${size.width}px; height: ${size.height}px; overflow: clip; }
    body { position: relative; font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
    ${groundCss(ground, scene.lights)}
    .copy { position: absolute; display: flex; flex-direction: column; }
    h1 { margin: 0; font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; font-weight: 600; font-size: ${h1[0]}px; line-height: ${h1[1]}px; }
    .accent { color: ${ground.accent}; }
    p { margin: 16px 0 0; font-size: 20px; line-height: 30px; color: ${ground.muted}; }
    .lockup { display: flex; align-items: center; gap: 12px; margin-bottom: ${scene.big ? 36 : 32}px; font-size: 21px; line-height: 28px; font-weight: 600; }
    .lockup svg { width: 40px; height: 40px; display: block; margin: -4px; }
    .mark svg { position: absolute; left: ${size.width / 2 - 112}px; top: ${size.height / 2 - 110}px; width: 224px; height: 224px; }
    .window { position: absolute; display: block; border: 0; background: #f5f5f7; box-shadow: ${ground.shadow}; }
    .window.isolated { background: transparent; }
    /* Cards: a faint lit surface with a hairline edge and a highlight along the top, the format's colour
       only in its icon and a soft wash in the top corner. */
    .card { position: absolute; box-sizing: border-box; padding: 28px 28px 0; border-radius: 14px;
      background: radial-gradient(260px 200px at 0 0, color-mix(in srgb, var(--tint) 13%, transparent), transparent), linear-gradient(180deg, rgb(255 255 255 / 8%), rgb(255 255 255 / 3.5%));
      box-shadow: inset 0 1px 0 rgb(255 255 255 / 12%), inset 0 0 0 1px rgb(255 255 255 / 9%), 0 2px 4px rgb(2 9 26 / 20%), 0 20px 44px rgb(2 9 26 / 32%); }
    .glyph { width: 56px; height: 56px; border-radius: 12px; display: grid; place-items: center; color: var(--tint); background: color-mix(in srgb, var(--tint) 14%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tint) 26%, transparent); }
    .glyph svg { width: 30px; height: 30px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
    .name { margin-top: 22px; font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; font-weight: 600; font-size: 30px; line-height: 36px; color: #ffffff; }
    .label { margin-top: 4px; font-size: 17px; line-height: 24px; color: ${ground.muted}; }
  </style></head><body>
    <div class="grain"></div>
    ${words}
    ${scene.mark ? `<div class="mark">${logo}</div>` : ''}
    ${scene.cards ? cardsHtml(scene.cards, icons) : ''}
    ${windows}
  </body></html>`;
}

const studio = await openStudio(IMAGES.flatMap((scene) => scene.windows), FORMATS.map((format) => format.icon));
try {
  for (const scene of IMAGES) {
    await studio.stage(`/store/${scene.file.replace('.png', '.html')}`, stagePage(scene, studio.frameSrc, studio.icons), scene.size, scene.windows, scene.scale ?? 1);
    await writeFile(path.join(out, scene.file), await studio.page.screenshot());
    console.log(`Wrote store/${scene.file}`);
  }
} finally {
  await studio.close();
}
