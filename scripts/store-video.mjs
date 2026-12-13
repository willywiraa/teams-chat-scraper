// Makes a short video of the extension for the store listing, from its own pages:
//   store/video-1920x1080.mp4   about 35 seconds, no sound, for YouTube
//   store/video-thumbnail.png   a still of it, for the video's thumbnail
// The same made-up chats, windows and grounds as the store images (scripts/store/studio.mjs). Each
// frame is posed by the page itself (pose(t)) and photographed, so the video does not depend on how
// fast the computer is; ffmpeg turns the frames into H.264.
// Usage: npm run store-video   (FFMPEG_PATH=<ffmpeg.exe> if ffmpeg is not found; EDGE_PATH as for the images)
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LOGO, toSvg } from './logo.ts';
import { archiveWindow, chatWindow, escapeHtml, GROUNDS, lit, openStudio, popupWindow, root, saveDialogWindow } from './store/studio.mjs';

const out = path.join(root, 'store');
/** CSS pixels; each is 1.5 video pixels, so the video is 1920 × 1080. */
const SIZE = { width: 1280, height: 720 };
const SCALE = 1.5;
const FPS = 30;
/** Seconds a scene takes to leave, and the next one's ground to take over. */
const EXIT = 0.35;

/** The popup stops asking its tab for news, so its counters can be moved frame by frame. */
const HOLD_STILL = `chrome.tabs.sendMessage = () => new Promise(() => {})`;

/**
 * The scenes, in the order of the screenshots, between a title and an end card. The words come in
 * line by line; windows come in at `at` seconds from `from` (right, up or pop). `motion` runs in the
 * scene's page on each frame, with the time and the windows' pages, and shows the extension doing
 * what the scene says: counters climbing, a chat scrolling to its picture, formats being chosen, a
 * search narrowing the list. The motion is the pages' own, driven the way a person would.
 */
const SCENES = [
  {
    name: 'title',
    ground: 'blue',
    duration: 3.4,
    lockup: true,
    copy: { x: 0, width: 1280, align: 'center' },
    headline: ['Your Teams chats.', '*Yours to keep.*'],
    text: 'Capture, archive and export your conversations. Stored on your own computer.',
    windows: [],
  },
  {
    name: 'history',
    ground: 'blue',
    duration: 5.0,
    copy: { x: 64, width: 540 },
    headline: ['Capture the whole chat.', '*Not just the screen.*'],
    text: 'Archive the entire conversation, or only a recent period.',
    windows: [{ ...popupWindow('capture', { zoom: 1.45, x: 660, width: 551 }), prepare: HOLD_STILL, at: 0.35, from: 'right' }],
    motion: `(t, [popup]) => {
      const e = ease.out(span(t, 0.9, 4.4));
      const n = (from, to) => Math.round(from + (to - from) * e).toLocaleString('en-GB');
      const text = (id) => popup.document.getElementById(id);
      popup.storeFirst ??= { detail: text('run-detail').textContent, count: text('status-count').textContent };
      text('run-seen').textContent = n(6388, 6915);
      text('run-new').textContent = n(6388, 6915);
      text('status-count').textContent = popup.storeFirst.count.replace('6,915', n(6388, 6915));
      text('run-detail').textContent = popup.storeFirst.detail.replace('1,284', n(1203, 1284)).replace('1,042', n(981, 1042));
    }`,
  },
  {
    name: 'images',
    ground: 'light',
    duration: 5.2,
    thumbnail: true,
    copy: { x: 64, y: 52, width: 1152, align: 'center' },
    headline: ['Keep the conversation. *And its images.*'],
    text: 'Screenshots and photos are saved with the messages they belong to.',
    windows: [{ ...chatWindow({ zoom: 1.3, x: 140, y: 196, width: 1000, height: 600 }), at: 0.35, from: 'up', dist: 56 }],
    motion: `(t, [chat]) => chat.scrollTo(0, chat.storeTop - 240 * (1 - ease.inOut(span(t, 0.6, 3.0))))`,
  },
  {
    name: 'export',
    ground: 'deep',
    duration: 5.0,
    copy: { x: 800, width: 400 },
    headline: ['Your chats.', '*Your format.*'],
    text: 'A PDF, plain text, JSON, or a ZIP with Markdown and the images.',
    windows: [{ ...saveDialogWindow({ zoom: 1.2, x: 72, y: 'middle', width: 672, height: 700 }), at: 0.3, from: 'pop', dist: 16 }],
    // Each format chosen in turn; the dialog's window follows its height, which the line under the formats changes.
    motion: `(t, [page]) => {
      const names = ['PDF', 'Text', 'JSON', 'ZIP package'];
      const index = t < 1.5 ? 0 : t < 2.3 ? 1 : t < 3.1 ? 2 : 3;
      const dialog = page.document.getElementById('save-dialog');
      if (page.storeFormat !== index) {
        page.storeFormat = index;
        [...dialog.querySelectorAll('label.segment')].find((label) => label.textContent.trim() === names[index]).click();
      }
      document.getElementById('w0').style.height = Math.ceil(Math.max(dialog.getBoundingClientRect().height, dialog.scrollHeight + 2)) + 'px';
    }`,
  },
  {
    name: 'resume',
    ground: 'blue',
    duration: 4.8,
    copy: { x: 64, y: 488, width: 1152, align: 'center' },
    headline: ['Interrupted? *Pick up where you left off.*'],
    text: 'Resume fills the gap and stores each message only once.',
    windows: [{ ...popupWindow('resume', { zoom: 2.2, x: 222, width: 836, height: 1200, y: undefined, cut: { selector: '#resume-text', lines: 3, margin: 4 } }), at: 0.3, from: 'up', dist: 40 }],
  },
  {
    name: 'archive',
    ground: 'light',
    duration: 5.4,
    copy: { x: 64, width: 400 },
    headline: ['All your chats.', '*One local archive.*'],
    text: 'Search every chat, see which are complete, and back them all up in one file.',
    windows: [{ ...archiveWindow({ zoom: 1.05, x: 500, y: 72, width: 880, height: 720 }), at: 0.35, from: 'right' }],
    // A search typed letter by letter; the list narrows as it would.
    motion: `(t, [archive]) => {
      const word = 'Alpha';
      const typed = word.slice(0, Math.max(0, Math.min(word.length, Math.floor((t - 2.0) / 0.14) + 1)));
      const field = archive.document.getElementById('conv-search');
      if (field.value !== typed) {
        field.value = typed;
        field.dispatchEvent(new archive.Event('input', { bubbles: true }));
      }
    }`,
  },
  {
    name: 'end',
    ground: 'blue',
    duration: 4.0,
    last: true,
    mark: true,
    copy: { x: 0, width: 1280, align: 'center' },
    headline: ['Teams Chat Scraper'],
    text: 'For Teams Web in Microsoft Edge.',
    note: 'Not affiliated with Microsoft.',
    windows: [],
  },
];

/**
 * A scene's page: its words and windows, and pose(t), which places them `t` seconds into the
 * scene. The ground of the scene before fades into this one's as it starts.
 */
function stagePage(scene, before, frameSrc) {
  const ground = GROUNDS[scene.ground];
  const copy = scene.copy;
  const center = copy.align === 'center';
  const enter = (at, from = 'up', dist = 16, dur = 0.6) => `data-at="${at.toFixed(2)}" data-from="${from}" data-dist="${dist}" data-dur="${dur}"`;
  const lineAt = (i) => 0.14 + 0.12 * i;
  const textAt = lineAt(scene.headline.length) + 0.1;
  const logo = toSvg(128, 128, LOGO.shapes.slice(1), 'Logo');
  const lockup = scene.lockup ? `<div class="lockup" ${enter(0.04)}>${logo}<span>Teams Chat Scraper</span></div>` : '';
  const mark = scene.mark ? `<div class="mark" ${enter(0.04, 'pop', 12)}>${logo}</div>` : '';
  const headline = scene.headline.map((line, i) => `<span class="line" ${enter(lineAt(i))}>${lit(line)}</span>`).join('');
  const note = scene.note ? `<p class="note" ${enter(textAt + 0.4)}>${escapeHtml(scene.note)}</p>` : '';
  const windows = scene.windows
    .map((w, i) => {
      const place = `left: ${w.x}px; top: ${typeof w.y === 'number' ? w.y : 0}px; width: ${w.width}px; height: ${w.height ?? SIZE.height}px; border-radius: ${Math.round(8 * w.zoom)}px;`;
      return `<iframe id="w${i}" class="window" style="${place}" src="${frameSrc(w)}" ${enter(w.at, w.from, w.dist ?? 48, 0.7)}></iframe>`;
    })
    .join('');
  const column = copy.y === undefined ? 'top: 0; bottom: 0; justify-content: center;' : `top: ${copy.y}px;`;
  const big = scene.lockup || scene.mark;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    html, body { margin: 0; width: ${SIZE.width}px; height: ${SIZE.height}px; overflow: clip; }
    body { background: ${ground.background}; color: ${ground.ink}; font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
    #stage, #before { position: absolute; inset: 0; }
    #before { background: ${GROUNDS[before ?? scene.ground].background}; }
    .copy { position: absolute; left: ${copy.x}px; width: ${copy.width}px; ${column} display: flex; flex-direction: column; align-items: ${center ? 'center' : 'flex-start'}; text-align: ${center ? 'center' : 'left'}; }
    h1 { margin: 0; font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; font-weight: 600; font-size: ${big ? 64 : 46}px; line-height: ${big ? 72 : 54}px; }
    .line { display: block; }
    .accent { color: ${ground.accent}; }
    p { margin: 16px 0 0; font-size: ${big ? 24 : 20}px; line-height: ${big ? 34 : 30}px; color: ${ground.muted}; }
    p.note { margin-top: 32px; font-size: 16px; line-height: 24px; }
    .lockup { display: flex; align-items: center; gap: 12px; margin-bottom: 28px; font-size: 22px; line-height: 28px; font-weight: 600; }
    .lockup svg { width: 44px; height: 44px; display: block; margin: -4px; }
    .mark svg { width: 104px; height: 104px; display: block; margin: 0 0 20px; }
    .window { position: absolute; display: block; border: 0; background: #f5f5f7; box-shadow: ${ground.shadow}; }
    .window.isolated { background: transparent; }
  </style></head><body>
    <div id="stage">
      <div class="copy">${lockup}${mark}<h1>${headline}</h1><p ${enter(textAt)}>${escapeHtml(scene.text)}</p>${note}</div>
      ${windows}
    </div>
    <div id="before"></div>
    <script>
      const clamp = (v) => Math.min(1, Math.max(0, v));
      const span = (t, from, to) => clamp((t - from) / (to - from));
      const ease = { out: (p) => 1 - (1 - p) ** 3, in: (p) => p ** 3, inOut: (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2) };
      const motion = ${scene.motion ?? '() => undefined'};
      const stage = document.getElementById('stage');
      const before = document.getElementById('before');
      window.pose = (t) => {
        // A page in a window can scroll this one (scrollIntoView reaches the frames around it): undo that.
        scrollTo(0, 0);
        before.style.opacity = String(1 - ease.inOut(span(t, 0, ${EXIT})));
        for (const el of document.querySelectorAll('[data-at]')) {
          const e = ease.out(span(t, Number(el.dataset.at), Number(el.dataset.at) + Number(el.dataset.dur)));
          const d = (1 - e) * Number(el.dataset.dist);
          el.style.opacity = String(e);
          el.style.transform = el.dataset.from === 'right' ? \`translateX(\${d}px)\` : el.dataset.from === 'pop' ? \`translateY(\${d}px) scale(\${0.97 + 0.03 * e})\` : \`translateY(\${d}px)\`;
        }
        const q = ${scene.last ? '0' : `ease.in(span(t, ${scene.duration - EXIT}, ${scene.duration}))`};
        stage.style.opacity = String(1 - q);
        stage.style.transform = \`translateY(\${-12 * q}px)\`;
        motion(t, [...document.querySelectorAll('iframe.window')].map((frame) => frame.contentWindow));
      };
    </script>
  </body></html>`;
}

/** ffmpeg: FFMPEG_PATH, else the copy winget installs (winget install Gyan.FFmpeg), else the one on PATH. */
function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const packages = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft/WinGet/Packages') : null;
  if (packages && existsSync(packages)) {
    for (const dir of readdirSync(packages).filter((name) => name.startsWith('Gyan.FFmpeg'))) {
      for (const build of readdirSync(path.join(packages, dir))) {
        const exe = path.join(packages, dir, build, 'bin', 'ffmpeg.exe');
        if (existsSync(exe)) return exe;
      }
    }
  }
  return 'ffmpeg';
}

const video = path.join(out, 'video-1920x1080.mp4');
const studio = await openStudio(SCENES.flatMap((scene) => scene.windows));
// PNG frames in, H.264 out, converted to the BT.709 colours HD video players expect.
const ffmpeg = spawn(ffmpegPath(), [
  '-y', '-loglevel', 'error',
  '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
  '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-tune', 'animation',
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
  '-movflags', '+faststart', video,
], { stdio: ['pipe', 'inherit', 'inherit'] });
const finished = new Promise((resolve, reject) => {
  ffmpeg.on('error', (error) => reject(new Error(`ffmpeg did not start (${error.message}). Install it with "winget install Gyan.FFmpeg" or set FFMPEG_PATH.`)));
  ffmpeg.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`))));
});
finished.catch(() => undefined);
// A closed pipe shows up as ffmpeg's own error, above.
ffmpeg.stdin.on('error', () => undefined);

try {
  let frames = 0;
  for (const [i, scene] of SCENES.entries()) {
    await studio.stage(`/store/video-${scene.name}.html`, stagePage(scene, SCENES[i - 1]?.ground, studio.frameSrc), SIZE, scene.windows, SCALE);
    const count = Math.round(scene.duration * FPS);
    for (let f = 0; f < count; f++) {
      await studio.page.evaluate(`pose(${f / FPS})`);
      const frame = await studio.page.screenshot();
      if (!ffmpeg.stdin.write(frame)) await Promise.race([once(ffmpeg.stdin, 'drain'), finished]);
    }
    if (scene.thumbnail) {
      await studio.page.evaluate(`pose(${scene.duration - EXIT - 0.1})`);
      await writeFile(path.join(out, 'video-thumbnail.png'), await studio.page.screenshot());
    }
    frames += count;
    console.log(`Scene ${scene.name}: ${count} frames`);
  }
  ffmpeg.stdin.end();
  await finished;
  console.log(`Wrote store/video-1920x1080.mp4 (${frames} frames, ${(frames / FPS).toFixed(1)} s) and store/video-thumbnail.png`);
} finally {
  if (ffmpeg.exitCode === null) ffmpeg.stdin.end();
  await studio.close();
}
