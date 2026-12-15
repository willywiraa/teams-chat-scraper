// Makes the store's images from the extension's own pages:
//   store/screenshot-1-history.png … screenshot-5-archive.png   1280 × 800
//   store/tile-1400x560.png, store/tile-440x280.png              the promotional tiles
//   store/tile-440x280-spotlight.png                             another version of the small tile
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
 * The four formats the save dialog offers (src/ui/save-form.ts), each drawn as a sheet of paper with
 * a folded corner: a pale tint of its own running into a stronger one, a line drawing of what it
 * holds (a printer for the PDF, which the browser prints; lines of text; braces for JSON; a zip for
 * the ZIP package) and its name in the deep shade of the same tint, so each can be told apart at a
 * glance. The sheets lean a few degrees either way and cast their shadows down and to the right.
 * Their names are large text, 3.6:1 or more on their paper.
 */
const DOCUMENTS = [
  {
    name: 'PDF',
    paper: ['#fff6f3', '#f9d6ce', '#efafa5'],
    ink: '#a5303b',
    glyph: '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
    place: { x: 640, y: 118, turn: -7 },
  },
  {
    name: 'TXT',
    paper: ['#ffffff', '#eef2f8', '#d6dfec'],
    ink: '#46566f',
    glyph: '<path d="M4 5h16"/><path d="M4 10h16"/><path d="M4 15h16"/><path d="M4 20h10"/>',
    place: { x: 922, y: 92, turn: 6 },
  },
  {
    name: 'JSON',
    paper: ['#f7f3ff', '#ded3fb', '#c4b2f2'],
    ink: '#5c36b0',
    glyph: '<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1"/><path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>',
    place: { x: 648, y: 432, turn: -4 },
  },
  {
    name: 'ZIP',
    paper: ['#f2fbf8', '#cbefe4', '#9fdbca'],
    ink: '#156653',
    glyph: '<path d="M12 1.5v2.5"/><path d="M12 6.5v2.5"/><rect x="8.75" y="11.5" width="6.5" height="10" rx="1.5"/><path d="M12 15v3"/>',
    place: { x: 930, y: 410, turn: 7 },
  },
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
    ground: 'blue',
    lights: [{ x: 930, y: 400, w: 980, h: 820 }],
    copy: { x: 72, width: 520 },
    headline: ['Capture the whole chat.', '*Not just the screen.*'],
    text: 'Archive the entire conversation, or only a recent period. Turn on one setting to keep it going while you use other tabs or minimise Edge.',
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
    // What comes out: the four formats as sheets of paper, two by two, the words beside them.
    file: 'screenshot-3-export.png',
    size: SHOT,
    // The brand blue of the full-history and Resume images, its pool of light behind the sheets.
    ground: 'blue',
    lights: [{ x: 884, y: 390, w: 980, h: 820 }],
    copy: { x: 72, width: 460 },
    // A short headline beside a large group of sheets: set larger than the others, so the two weigh alike.
    type: { h1: [56, 64], p: [21, 32] },
    headline: ['Your chats.', '*Your format.*'],
    text: 'From shareable documents\nto structured conversation data.',
    documents: true,
    windows: [],
  },
  {
    // Recovery, before and after: the run that stopped, offering Resume, and the same chat resumed,
    // past what was archived and into its gap. The arrow between them is the click.
    file: 'screenshot-4-resume.png',
    size: SHOT,
    ground: 'blue',
    lights: [{ x: 640, y: 640, w: 1000, h: 520 }, { x: 1180, y: 60, w: 700, h: 420, strength: 0.45 }],
    copy: { x: 72, y: 52, width: 1136, align: 'center' },
    headline: ['Interrupted? *Pick up where you left off.*'],
    text: 'Continue unfinished captures without starting over.',
    windows: [popupWindow('resume', { zoom: 1.1, x: 128, width: 418, y: 192 }), popupWindow('resuming', { zoom: 1.1, x: 734, width: 418, y: 192 })],
    captions: ['Before resuming', 'After resuming'],
    arrow: true,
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
    // The large tile: the name, what it is for, and the extension's three surfaces in layers: the
    // archive behind for context (its header, filters and column names in view), the save dialog over
    // its rows on the right, and the capture popup in front on the left, the eye's first stop. The two
    // meet over the table, so no row shows in pieces, and reach a little below the archive's foot.
    file: 'tile-1400x560.png',
    size: { width: 1400, height: 560 },
    ground: 'blue',
    lights: [{ x: 1030, y: 300, w: 1100, h: 760 }],
    lockup: true,
    copy: { x: 88, width: 480 },
    headline: ['Your Teams chats.', '*Yours to keep.*'],
    text: 'Capture, archive and export your conversations. Stored on your own computer.',
    windows: [
      archiveWindow({ zoom: 0.8, x: 580, y: 18, width: 772, height: 488 }),
      // Side by side, the popup and the dialog are as wide as the archive's table (600 to 1332), so
      // together they cover its rows; the popup only touches the dialog's empty edge. The dialog is as
      // wide as its window less 32 pixels: 444 here, where its formats sit two by two.
      saveDialogWindow({ zoom: 0.85, x: 944, y: 168, width: 476, height: 600 }),
      popupWindow('capture', { zoom: 0.92, x: 596, width: 350, y: 158 }),
    ],
  },
  {
    // The small tile: the logo as an app icon resting on a pale ground. No words, so it holds whatever the name.
    file: 'tile-440x280.png',
    size: { width: 440, height: 280 },
    ground: 'mist',
    lights: [{ x: 196, y: 112, w: 420, h: 320 }],
    icon: true,
    windows: [],
  },
  {
    // The small tile's other version, kept to choose from: the mark alone, in a spotlight. No words, so it holds whatever the name.
    file: 'tile-440x280-spotlight.png',
    size: { width: 440, height: 280 },
    ground: 'spotlight',
    // Two pools on one centre, a wide faint one and a tighter one, so the light falls off as light does.
    lights: [{ x: 220, y: 136, w: 250, h: 210, strength: 0.6 }, { x: 220, y: 136, w: 430, h: 340, strength: 0.7 }],
    mark: true,
    windows: [],
  },
  {
    // The video's thumbnail: what the video shows, the popup capturing over the archive.
    file: 'video-thumbnail.png',
    size: { width: 1280, height: 720 },
    scale: 1.5,
    ground: 'blue',
    lights: [{ x: 920, y: 380, w: 1000, h: 760 }],
    lockup: true,
    big: true,
    copy: { x: 80, width: 470 },
    headline: ['Capture.', 'Archive.', '*Export.*'],
    windows: [
      archiveWindow({ zoom: 0.85, x: 600, y: 64, width: 800, height: 720 }),
      popupWindow('capture', { zoom: 1.12, x: 520, width: 426, y: undefined, bottom: 22 }),
    ],
  },
];

/** The four sheets. The shadow is on the outer box, so it follows the sheet's cut corner. */
function documentsHtml() {
  return DOCUMENTS.map(({ name, paper, ink, glyph, place }) => `<div class="sheet" style="left: ${place.x}px; top: ${place.y}px; rotate: ${place.turn}deg;">
      <div class="paper" style="background: linear-gradient(160deg, ${paper[0]} 0%, ${paper[1]} 55%, ${paper[2]} 100%); color: ${ink};">
        <div class="fold-shade"></div>
        <div class="fold" style="background: linear-gradient(225deg, ${paper[0]} 30%, ${paper[2]} 100%);"></div>
        <svg viewBox="0 0 24 24" aria-hidden="true">${glyph}</svg>
        <div class="format">${escapeHtml(name)}</div>
      </div>
    </div>`).join('');
}

/** An image's page: the ground, the words, any sheets, and each window as a frame of the extension's page. */
function stagePage(scene, frameSrc) {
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
    const text = scene.text ? `<p>${scene.text.split('\n').map(escapeHtml).join('<br>')}</p>` : '';
    words = `<div class="copy" style="left: ${copy.x}px; width: ${copy.width}px; ${column} align-items: ${center ? 'center' : 'flex-start'}; text-align: ${center ? 'center' : 'left'};">${lockup}<h1>${scene.headline.map(lit).join('<br>')}</h1>${text}</div>`;
  }
  const h1 = scene.type?.h1 ?? (scene.big ? [84, 88] : scene.lockup ? [56, 64] : [46, 54]);
  const p = scene.type?.p ?? [20, 30];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    html, body { margin: 0; width: ${size.width}px; height: ${size.height}px; overflow: clip; }
    body { position: relative; font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
    ${groundCss(ground, scene.lights)}
    .copy { position: absolute; display: flex; flex-direction: column; }
    h1 { margin: 0; font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; font-weight: 600; font-size: ${h1[0]}px; line-height: ${h1[1]}px; }
    .accent { color: ${ground.accent}; }
    p { margin: 16px 0 0; font-size: ${p[0]}px; line-height: ${p[1]}px; color: ${ground.muted}; }
    .lockup { display: flex; align-items: center; gap: 12px; margin-bottom: ${scene.big ? 36 : 32}px; font-size: 21px; line-height: 28px; font-weight: 600; }
    .lockup svg { width: 40px; height: 40px; display: block; margin: -4px; }
    .mark svg { position: absolute; left: ${size.width / 2 - 112}px; top: ${size.height / 2 - 110}px; width: 224px; height: 224px; }
    /* The logo's own tile (120 of its 128 units, corners of 26) at 150 pixels, shaded from its top left. */
    .icon { position: absolute; left: ${size.width / 2 - 75}px; top: ${size.height / 2 - 79}px; width: 150px; height: 150px; border-radius: 32.5px; background: linear-gradient(145deg, #3475cf 0%, #1f5fbf 48%, #194a95 100%); box-shadow: inset 0 1px 0 rgb(255 255 255 / 22%), ${ground.shadow}; }
    .icon svg { position: absolute; left: -5px; top: -5px; width: 160px; height: 160px; }
    .window { position: absolute; display: block; border: 0; background: #f5f5f7; box-shadow: ${ground.shadow}; }
    .window.isolated { background: transparent; }
    .caption { position: absolute; transform: translateX(-50%); white-space: nowrap; font-size: 18px; line-height: 24px; font-weight: 600; color: ${ground.muted}; }
    /* The arrow: a quiet ring of light with a line arrow, the step from one state to the next. */
    .arrow { position: absolute; width: 64px; height: 64px; margin: -32px 0 0 -32px; border-radius: 50%; display: grid; place-items: center; background: rgb(255 255 255 / 12%); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 28%), 0 8px 20px rgb(4 18 46 / 20%); color: #ffffff; }
    .arrow svg { width: 28px; height: 28px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    /* A sheet: 200 by 248, its top right corner folded over. */
    .sheet { position: absolute; width: 200px; height: 248px; filter: drop-shadow(12px 16px 12px rgb(4 14 40 / 42%)) drop-shadow(2px 3px 3px rgb(4 14 40 / 22%)); }
    .paper { position: relative; width: 100%; height: 100%; border-radius: 6px; clip-path: polygon(0 0, calc(100% - 48px) 0, 100% 48px, 100% 100%, 0 100%); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 55%); }
    .fold, .fold-shade { position: absolute; top: 0; right: 0; width: 48px; height: 48px; clip-path: polygon(0 0, 0 100%, 100% 100%); border-bottom-left-radius: 4px; }
    .fold-shade { background: rgb(4 14 40 / 14%); translate: -3px 3px; }
    .paper svg { position: absolute; left: 68px; top: 58px; width: 64px; height: 64px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
    .format { position: absolute; left: 0; right: 0; top: 150px; text-align: center; font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; font-weight: 700; font-size: 38px; line-height: 44px; letter-spacing: 0.02em; }
  </style></head><body>
    <div class="grain"></div>
    ${words}
    ${scene.mark ? `<div class="mark">${logo}</div>` : ''}
    ${scene.icon ? `<div class="icon">${logo}</div>` : ''}
    ${scene.documents ? documentsHtml() : ''}
    ${windows}
    ${(scene.captions ?? []).map((caption, i) => `<div class="caption" data-under="${i}">${escapeHtml(caption)}</div>`).join('')}
    ${scene.arrow ? `<div class="arrow"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg></div>` : ''}
    <script>
      // Captions centred under their windows, below the taller one; the arrow centred between the first two.
      window.placeParts = () => {
        const frames = [...document.querySelectorAll('iframe.window')];
        const bottom = Math.max(...frames.map((f) => f.offsetTop + f.offsetHeight));
        for (const caption of document.querySelectorAll('.caption')) {
          const f = frames[Number(caption.dataset.under)];
          caption.style.left = f.offsetLeft + f.offsetWidth / 2 + 'px';
          caption.style.top = bottom + 22 + 'px';
        }
        const arrow = document.querySelector('.arrow');
        if (arrow) {
          const [a, b] = frames;
          arrow.style.left = (a.offsetLeft + a.offsetWidth + b.offsetLeft) / 2 + 'px';
          arrow.style.top = (Math.min(a.offsetTop, b.offsetTop) + bottom) / 2 + 'px';
        }
      };
    </script>
  </body></html>`;
}

const studio = await openStudio(IMAGES.flatMap((scene) => scene.windows));
try {
  for (const scene of IMAGES) {
    await studio.stage(`/store/${scene.file.replace('.png', '.html')}`, stagePage(scene, studio.frameSrc), scene.size, scene.windows, scene.scale ?? 1);
    await studio.page.evaluate('window.placeParts?.()');
    await writeFile(path.join(out, scene.file), await studio.page.screenshot());
    console.log(`Wrote store/${scene.file}`);
  }
} finally {
  await studio.close();
}
