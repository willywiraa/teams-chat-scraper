// Makes the store's video from the extension's own pages, used the way a person would:
//   store/video-1920x1080.mp4   about 40 seconds, no sound, for YouTube
// A pointer clicks the real controls of the real pages (stub.js stands in for the Teams tab), so
// what the video shows is what the extension does. The capture's counters are shown sped up, and
// say so. The grounds and windows are the store images' (scripts/store/studio.mjs). Each frame is
// posed by the page itself (pose(t)) and photographed, so the video does not depend on how fast the
// computer is; ffmpeg turns the frames into H.264. The thumbnail comes from npm run store-images.
// Usage: npm run store-video   (FFMPEG_PATH=<ffmpeg.exe> if ffmpeg is not found; EDGE_PATH as for the images)
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { LOGO, toSvg } from './logo.ts';
import { archiveWindow, chatWindow, escapeHtml, groundCss, GROUNDS, lit, openStudio, popupWindow, root } from './store/studio.mjs';

const out = path.join(root, 'store');
/** CSS pixels; each is 1.5 video pixels, so the video is 1920 × 1080. */
const SIZE = { width: 1280, height: 720 };
const SCALE = 1.5;
const FPS = 30;
/** Seconds a scene takes to leave, and the next one's ground to take over. */
const EXIT = 0.35;

/** The popup stops asking its tab for news, so the counters can be moved frame by frame. */
const HOLD_STILL = `chrome.tabs.sendMessage = () => new Promise(() => {})`;

/** A popup window that keeps its top where it is and takes its own height on every frame. */
const popup = (scene, place) => ({ ...popupWindow(scene, { zoom: 1.15, width: 437, height: 1400, ...place, fit: false }), autoHeight: true });

/** The Design review chat at its top, where its actions are. */
const chatTop = (place) => ({
  page: (h) => h.pages.conversation(h.chats.design.conversationKey),
  zoom: 1,
  ...place,
  ready: `[...document.querySelectorAll('#conv-view-actions button')].some((b) => b.textContent.includes('Save a file'))`,
  prepare: `scrollTo(0, 0)`,
});

/**
 * The scenes. Words come in line by line and windows at `at` seconds from `from`. `pointer` is the
 * pointer's path: [seconds, where] pairs, a place being { x, y } on the stage or { w, el } (an
 * element of window \`w\`, found by the expression \`el\` in its page). `clicks` click elements at
 * those times and `typing` types into one, letter by letter. `motion` runs in the scene's page on
 * every frame with the time and the windows' pages. `camera` moves in on a point: [seconds,
 * scale, x, y] keys. A `note` sits under window `under`.
 */
const SCENES = [
  {
    name: 'title',
    ground: 'blue',
    lights: [{ x: 640, y: 330, w: 1100, h: 640 }],
    duration: 3.0,
    lockup: true,
    copy: { x: 0, width: 1280, align: 'center' },
    headline: ['Your Teams chats.', '*Yours to keep.*'],
    text: 'Capture, archive and export your conversations. Stored on your own computer.',
    windows: [],
  },
  {
    name: 'capture',
    ground: 'blue',
    lights: [{ x: 920, y: 320, w: 900, h: 760 }],
    duration: 7.5,
    copy: { x: 64, width: 520 },
    headline: ['Capture the whole chat.', '*Not just the screen.*'],
    text: 'Choose the full history and start. It scrolls back through the chat for you, and with one setting on it keeps going while you use other tabs.',
    windows: [{ ...popup('start', { zoom: 0.95, width: 361, x: 740, y: 26 }), at: 0.3, from: 'right' }],
    pointer: [
      [0.7, { x: 1190, y: 690 }],
      [1.5, { w: 0, el: `document.getElementById('capture-everything').closest('label') ?? document.getElementById('capture-everything')` }],
      [1.9, { w: 0, el: `document.getElementById('capture-everything').closest('label') ?? document.getElementById('capture-everything')` }],
      [2.6, { w: 0, el: `document.getElementById('btn-start')` }],
      [3.0, { w: 0, el: `document.getElementById('btn-start')` }],
      [3.8, { x: 1200, y: 680 }],
    ],
    clicks: [
      [1.7, { w: 0, el: `document.getElementById('capture-everything')` }],
      [2.8, { w: 0, el: `document.getElementById('btn-start')` }],
    ],
    camera: [[3.1, 1, 920, 260], [7.2, 1.06, 920, 260]],
    note: { at: 3.3, text: 'Counts shown sped up', under: 0 },
    // Once the run shows, its counters climb at the pace of the screenshots (about 66 messages a
    // minute, waits for Teams included), with the time and the date reached moving with them.
    motion: `(t, [popup]) => {
      const d = popup.document;
      const panel = d.getElementById('run-panel');
      if (!panel || panel.hidden) return;
      if (!popup.storeHeld) {
        popup.storeHeld = true;
        ${HOLD_STILL.replace('chrome', 'popup.chrome')};
        popup.storeText = Object.fromEntries(['run-elapsed', 'status-text', 'status-detail', 'run-detail', 'status-count'].map((id) => [id, d.getElementById(id)?.textContent ?? '']));
        popup.storeStart = t;
      }
      const seconds = Math.round(390 * ease.inOut(span(t, popup.storeStart + 0.2, 7.1)));
      const time = seconds >= 60 ? Math.floor(seconds / 60) + 'm ' + String(seconds % 60).padStart(2, '0') + 's' : seconds + 's';
      const seen = Math.round((seconds / 60) * 66);
      const n = (value) => value.toLocaleString('en-GB');
      const duration = /\\d+h \\d{2}m|\\d+m \\d{2}s|\\d+s/;
      for (const id of ['run-elapsed', 'status-text', 'status-detail']) if (d.getElementById(id)) d.getElementById(id).textContent = popup.storeText[id].replace(duration, time);
      d.getElementById('run-seen').textContent = n(seen);
      d.getElementById('run-new').textContent = n(seen);
      d.getElementById('status-count').textContent = popup.storeText['status-count'].replace(/[\\d,]+/, n(seen));
      d.getElementById('run-detail').textContent = n(Math.round(seen / 5.4)) + ' scroll steps · ' + (seconds > 200 ? 1 : 0) + ' gap checks · ' + n(Math.round(seen * 0.147)) + ' images saved';
      // 1,186 messages reach back to 3 Feb 2026, as in the screenshot: about a quarter of a day each.
      const reached = new Date(Date.UTC(2026, 11, 12, 9, 40) - seen * 0.263 * 86400000);
      d.getElementById('run-reach').textContent = 'Reached back to ' + new popup.Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(reached);
    }`,
  },
  {
    name: 'images',
    ground: 'light',
    lights: [{ x: 640, y: 470, w: 1300, h: 600 }],
    duration: 5.0,
    copy: { x: 64, y: 40, width: 1152, align: 'center' },
    headline: ['Keep the conversation. *And its images.*'],
    text: 'Screenshots and photos are saved with the messages they belong to.',
    windows: [{ ...chatWindow({ zoom: 1.1, x: 120, y: 160, width: 1040, height: 620 }), at: 0.3, from: 'up', dist: 48 }],
    pointer: [[0.9, { x: 980, y: 640 }], [3.4, { x: 960, y: 560 }]],
    motion: `(t, [chat]) => chat.scrollTo(0, chat.storeTop - 300 * (1 - ease.inOut(span(t, 0.7, 3.3))))`,
  },
  {
    name: 'gallery',
    ground: 'deep',
    lights: [{ x: 640, y: 450, w: 1300, h: 640 }],
    duration: 5.0,
    copy: { x: 64, y: 40, width: 1152, align: 'center' },
    headline: ['Every saved image, *one click away.*'],
    text: 'Each chat keeps its pictures, with who posted them and when.',
    windows: [{ ...archiveWindow({ zoom: 1, x: 140, y: 150, width: 1000, height: 640 }), at: 0.3, from: 'up', dist: 48 }],
    pointer: [
      [0.8, { x: 1180, y: 690 }],
      [1.9, { w: 0, el: `[...document.querySelectorAll('button')].find((b) => /saved images? of Design review/.test(b.getAttribute('aria-label') ?? ''))` }],
      [2.3, { w: 0, el: `[...document.querySelectorAll('button')].find((b) => /saved images? of Design review/.test(b.getAttribute('aria-label') ?? ''))` }],
      [3.1, { x: 1210, y: 700 }],
    ],
    clicks: [[2.1, { w: 0, el: `[...document.querySelectorAll('button')].find((b) => /saved images? of Design review/.test(b.getAttribute('aria-label') ?? ''))` }]],
  },
  {
    name: 'export',
    ground: 'light',
    lights: [{ x: 640, y: 470, w: 1200, h: 600 }],
    duration: 5.5,
    copy: { x: 64, y: 40, width: 1152, align: 'center' },
    headline: ['Your chats. *Your format.*'],
    text: 'A PDF, plain text, JSON, or a ZIP with Markdown and the images.',
    windows: [{ ...chatTop({ x: 180, y: 150, width: 920, height: 620 }), at: 0.3, from: 'up', dist: 48 }],
    pointer: [
      [0.7, { x: 1150, y: 690 }],
      [1.3, { w: 0, el: `[...document.querySelectorAll('#conv-view-actions button')].find((b) => b.textContent.includes('Save a file'))` }],
      [1.6, { w: 0, el: `[...document.querySelectorAll('#conv-view-actions button')].find((b) => b.textContent.includes('Save a file'))` }],
      [2.3, { w: 0, el: `[...document.querySelectorAll('#save-dialog label.segment')].find((l) => l.textContent.trim() === 'Text')` }],
      [2.6, { w: 0, el: `[...document.querySelectorAll('#save-dialog label.segment')].find((l) => l.textContent.trim() === 'Text')` }],
      [3.2, { w: 0, el: `[...document.querySelectorAll('#save-dialog label.segment')].find((l) => l.textContent.trim() === 'JSON')` }],
      [3.5, { w: 0, el: `[...document.querySelectorAll('#save-dialog label.segment')].find((l) => l.textContent.trim() === 'JSON')` }],
      [4.1, { w: 0, el: `[...document.querySelectorAll('#save-dialog label.segment')].find((l) => l.textContent.trim() === 'ZIP package')` }],
    ],
    clicks: [
      [1.45, { w: 0, el: `[...document.querySelectorAll('#conv-view-actions button')].find((b) => b.textContent.includes('Save a file'))` }],
      [2.45, { w: 0, el: `[...document.querySelectorAll('#save-dialog label.segment')].find((l) => l.textContent.trim() === 'Text')` }],
      [3.35, { w: 0, el: `[...document.querySelectorAll('#save-dialog label.segment')].find((l) => l.textContent.trim() === 'JSON')` }],
      [4.25, { w: 0, el: `[...document.querySelectorAll('#save-dialog label.segment')].find((l) => l.textContent.trim() === 'ZIP package')` }],
    ],
  },
  {
    name: 'resume',
    ground: 'blue',
    lights: [{ x: 918, y: 520, w: 900, h: 620 }],
    duration: 5.5,
    copy: { x: 64, width: 520 },
    headline: ['Interrupted?', '*Pick up where you left off.*'],
    text: 'Resume fills the gap and stores each message only once.',
    windows: [{ ...popup('resume', { x: 700, y: 52 }), at: 0.3, from: 'right' }],
    pointer: [
      [0.7, { x: 1190, y: 700 }],
      [1.8, { w: 0, el: `document.getElementById('btn-resume-session')` }],
      [2.4, { w: 0, el: `document.getElementById('btn-resume-session')` }],
      [3.3, { x: 1200, y: 690 }],
    ],
    clicks: [[2.1, { w: 0, el: `document.getElementById('btn-resume-session')` }]],
    // Once the resumed run shows, its clock runs at the video's own pace: no counts are made up.
    motion: `(t, [popup]) => {
      const d = popup.document;
      const panel = d.getElementById('run-panel');
      if (!panel || panel.hidden) return;
      if (!popup.storeHeld) {
        popup.storeHeld = true;
        ${HOLD_STILL.replace('chrome', 'popup.chrome')};
        popup.storeText = Object.fromEntries(['run-elapsed', 'status-text', 'status-detail'].map((id) => [id, d.getElementById(id)?.textContent ?? '']));
        popup.storeStart = t;
      }
      const time = Math.round(2 + t - popup.storeStart) + 's';
      for (const id of ['run-elapsed', 'status-text', 'status-detail']) if (d.getElementById(id)) d.getElementById(id).textContent = popup.storeText[id].replace(/\\d+h \\d{2}m|\\d+m \\d{2}s|\\d+s/, time);
    }`,
  },
  {
    name: 'archive',
    ground: 'light',
    lights: [{ x: 870, y: 420, w: 1000, h: 700 }],
    duration: 5.0,
    copy: { x: 64, width: 380 },
    headline: ['All your chats.', '*One local archive.*'],
    text: 'Search every chat, see which are complete, and back them up in one file.',
    windows: [{ ...archiveWindow({ zoom: 1, x: 470, y: 110, width: 780, height: 640 }), at: 0.3, from: 'right' }],
    pointer: [
      [0.7, { x: 1180, y: 690 }],
      [1.6, { w: 0, el: `document.getElementById('conv-search')` }],
      [3.6, { w: 0, el: `document.getElementById('conv-search')` }],
      [4.4, { x: 1180, y: 690 }],
    ],
    clicks: [[1.8, { w: 0, el: `document.getElementById('conv-search')` }]],
    typing: { at: 2.1, every: 0.14, w: 0, el: `document.getElementById('conv-search')`, text: 'Alpha' },
  },
  {
    name: 'end',
    ground: 'blue',
    lights: [{ x: 640, y: 330, w: 1000, h: 600 }],
    duration: 3.5,
    last: true,
    mark: true,
    copy: { x: 0, width: 1280, align: 'center' },
    headline: ['Teams Chat Scraper'],
    text: 'For Teams Web in Microsoft Edge.',
    footnote: 'Not affiliated with Microsoft.',
    windows: [],
  },
];

/** The pointer: an arrow, white with a dark edge, its tip at its top left. */
const POINTER = `<svg id="pointer" width="24" height="30" viewBox="0 0 24 30" aria-hidden="true"><path d="M2 2 L2 23 L7.5 17.8 L11.2 26.5 L15 24.9 L11.3 16.4 L18.6 16.4 Z" fill="#ffffff" stroke="#0d1b33" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

/** A scene's page: its ground, words and windows, the pointer, and pose(t), which sets them `t` seconds in. */
function stagePage(scene, before, frameSrc) {
  const ground = GROUNDS[scene.ground];
  const copy = scene.copy;
  const center = copy.align === 'center';
  const enter = (at, from = 'up', dist = 16, dur = 0.6) => `data-at="${at.toFixed(2)}" data-from="${from}" data-dist="${dist}" data-dur="${dur}"`;
  const lineAt = (i) => 0.12 + 0.12 * i;
  const textAt = lineAt(scene.headline.length) + 0.08;
  const logo = toSvg(128, 128, LOGO.shapes.slice(1), 'Logo');
  const lockup = scene.lockup ? `<div class="lockup" ${enter(0.04)}>${logo}<span>Teams Chat Scraper</span></div>` : '';
  const mark = scene.mark ? `<div class="mark" ${enter(0.04, 'pop', 12)}>${logo}</div>` : '';
  const headline = scene.headline.map((line, i) => `<span class="line" ${enter(lineAt(i))}>${lit(line)}</span>`).join('');
  const footnote = scene.footnote ? `<p class="footnote" ${enter(textAt + 0.4)}>${escapeHtml(scene.footnote)}</p>` : '';
  const note = scene.note ? `<div class="note" data-under="${scene.note.under}" ${enter(scene.note.at, 'up', 8)}>${escapeHtml(scene.note.text)}</div>` : '';
  const windows = scene.windows
    .map((w, i) => {
      const place = `left: ${w.x}px; top: ${typeof w.y === 'number' ? w.y : 0}px; width: ${w.width}px; height: ${w.height ?? SIZE.height}px; border-radius: ${Math.round(8 * w.zoom)}px;`;
      return `<iframe id="w${i}" class="window" style="${place}" src="${frameSrc(w)}" ${w.autoHeight ? 'data-auto-height' : ''} ${enter(w.at, w.from, w.dist ?? 48, 0.7)}></iframe>`;
    })
    .join('');
  const column = copy.y === undefined ? 'top: 0; bottom: 0; justify-content: center;' : `top: ${copy.y}px;`;
  const big = scene.lockup || scene.mark;
  const plan = { pointer: scene.pointer ?? [], clicks: scene.clicks ?? [], typing: scene.typing ?? null, camera: scene.camera ?? [] };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    html, body { margin: 0; width: ${SIZE.width}px; height: ${SIZE.height}px; overflow: clip; }
    body { font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
    ${groundCss(ground, scene.lights)}
    #stage, #before { position: absolute; inset: 0; }
    #before { background: ${GROUNDS[before ?? scene.ground].base}; }
    .copy { position: absolute; left: ${copy.x}px; width: ${copy.width}px; ${column} display: flex; flex-direction: column; align-items: ${center ? 'center' : 'flex-start'}; text-align: ${center ? 'center' : 'left'}; }
    h1 { margin: 0; font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; font-weight: 600; font-size: ${big ? 64 : copy.y === undefined ? 42 : 38}px; line-height: ${big ? 72 : copy.y === undefined ? 50 : 46}px; }
    .line { display: block; }
    .accent { color: ${ground.accent}; }
    p { margin: 14px 0 0; font-size: ${big ? 24 : 19}px; line-height: ${big ? 34 : 28}px; color: ${ground.muted}; }
    p.footnote { margin-top: 32px; font-size: 16px; line-height: 24px; }
    .lockup { display: flex; align-items: center; gap: 12px; margin-bottom: 28px; font-size: 22px; line-height: 28px; font-weight: 600; }
    .lockup svg { width: 44px; height: 44px; display: block; margin: -4px; }
    .mark svg { width: 104px; height: 104px; display: block; margin: 0 0 20px; }
    .window { position: absolute; display: block; border: 0; background: #f5f5f7; box-shadow: ${ground.shadow}; }
    .note { position: absolute; transform: translateX(-50%); font-size: 15px; line-height: 20px; color: ${ground.muted}; white-space: nowrap; }
    #pointer { position: absolute; left: 0; top: 0; filter: drop-shadow(0 2px 3px rgb(0 0 0 / 30%)); }
    #ring { position: absolute; left: 0; top: 0; width: 40px; height: 40px; margin: -20px 0 0 -20px; border-radius: 50%; border: 2px solid rgb(255 255 255 / 85%); box-shadow: 0 0 0 1px rgb(13 27 51 / 25%); opacity: 0; }
  </style></head><body>
    <div class="grain"></div>
    <div id="stage">
      <div class="copy">${lockup}${mark}<h1>${headline}</h1><p ${enter(textAt)}>${escapeHtml(scene.text)}</p>${footnote}</div>
      ${windows}
      ${note}
    </div>
    <div id="ring"></div>
    ${POINTER}
    <div id="before"></div>
    <script>
      const clamp = (v) => Math.min(1, Math.max(0, v));
      const span = (t, from, to) => clamp((t - from) / (to - from));
      const ease = { out: (p) => 1 - (1 - p) ** 3, in: (p) => p ** 3, inOut: (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2) };
      const motion = ${scene.motion ?? '() => undefined'};
      const plan = ${JSON.stringify(plan)};
      const stage = document.getElementById('stage');
      const before = document.getElementById('before');
      const pointer = document.getElementById('pointer');
      const ring = document.getElementById('ring');
      const frames = () => [...document.querySelectorAll('iframe.window')];
      const element = (place) => frames()[place.w].contentWindow.eval(place.el);
      /**
       * Where a place is on the stage now: an element's middle, through any zoom and movement. An
       * element that a click has hidden (the capture button, once the run shows) keeps its last place.
       */
      const seen = new Map();
      const where = (place) => {
        if (!('w' in place)) return place;
        const key = place.w + place.el;
        const box = element(place)?.getBoundingClientRect();
        const frame = frames()[place.w].getBoundingClientRect();
        const scale = frame.width / frames()[place.w].offsetWidth;
        if (box && box.width > 0) seen.set(key, { x: frame.left + (box.left + box.width / 2) * scale, y: frame.top + (box.top + box.height / 2) * scale });
        return seen.get(key) ?? { x: frame.left, y: frame.top };
      };
      const done = new Set();
      window.pose = (t) => {
        // A page in a window can scroll this one (scrollIntoView reaches the frames around it): undo that.
        scrollTo(0, 0);
        before.style.opacity = String(1 - ease.inOut(span(t, 0, ${EXIT})));
        for (const el of document.querySelectorAll('[data-at]')) {
          const e = ease.out(span(t, Number(el.dataset.at), Number(el.dataset.at) + Number(el.dataset.dur)));
          const d = (1 - e) * Number(el.dataset.dist);
          el.style.opacity = String(e);
          const base = el.classList.contains('note') ? 'translateX(-50%) ' : '';
          el.style.transform = base + (el.dataset.from === 'right' ? \`translateX(\${d}px)\` : el.dataset.from === 'pop' ? \`translateY(\${d}px) scale(\${0.97 + 0.03 * e})\` : \`translateY(\${d}px)\`);
        }
        // A popup takes its own height, as the real one does when what it shows changes.
        for (const frame of document.querySelectorAll('[data-auto-height]')) {
          frame.style.height = '1400px';
          const bar = frame.contentDocument?.getElementById('status-bar');
          if (bar) frame.style.height = Math.ceil(bar.getBoundingClientRect().bottom) + 'px';
        }
        // A note sits centred under the window it is about.
        for (const note of document.querySelectorAll('.note')) {
          const frame = frames()[Number(note.dataset.under)];
          note.style.left = frame.offsetLeft + frame.offsetWidth / 2 + 'px';
          note.style.top = frame.offsetTop + frame.offsetHeight + 16 + 'px';
        }
        // The camera: a slow move in on a point.
        const keys = plan.camera;
        if (keys.length > 1) {
          let [, s, x, y] = keys[0];
          for (let i = 0; i < keys.length - 1; i++) {
            const [t0, s0, x0, y0] = keys[i];
            const [t1, s1, x1, y1] = keys[i + 1];
            if (t >= t0) { const p = ease.inOut(span(t, t0, t1)); s = s0 + (s1 - s0) * p; x = x0 + (x1 - x0) * p; y = y0 + (y1 - y0) * p; }
          }
          stage.style.transformOrigin = x + 'px ' + y + 'px';
          stage.style.scale = String(s);
        }
        for (const [at, place] of plan.clicks) if (t >= at && !done.has('click' + at)) { done.add('click' + at); element(place)?.click(); }
        if (plan.typing) {
          const typed = plan.typing.text.slice(0, Math.max(0, Math.min(plan.typing.text.length, Math.floor((t - plan.typing.at) / plan.typing.every) + 1)));
          const field = element(plan.typing);
          if (field && field.value !== typed) { field.value = typed; field.dispatchEvent(new (frames()[plan.typing.w].contentWindow.Event)('input', { bubbles: true })); }
        }
        motion(t, frames().map((frame) => frame.contentWindow));
        // The pointer glides between its places, and dips on a click with a ring that opens and fades.
        const path = plan.pointer;
        if (path.length === 0 || t < path[0][0] - 0.3) { pointer.style.opacity = '0'; ring.style.opacity = '0'; }
        else {
          let at = where(path[0][1]);
          for (let i = 0; i < path.length - 1; i++) {
            if (t >= path[i][0]) { const a = where(path[i][1]); const b = where(path[i + 1][1]); const p = ease.inOut(span(t, path[i][0], path[i + 1][0])); at = { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p }; }
          }
          const click = plan.clicks.map(([c]) => c).find((c) => t >= c - 0.12 && t <= c + 0.4);
          const dip = click !== undefined && t <= click + 0.12 ? 0.86 : 1;
          pointer.style.opacity = String(span(t, path[0][0] - 0.3, path[0][0]) * (1 - span(t, ${scene.duration - EXIT - 0.2}, ${scene.duration - EXIT})));
          pointer.style.transform = \`translate(\${at.x - 2}px, \${at.y - 2}px) scale(\${dip})\`;
          const r = click === undefined ? 0 : span(t, click, click + 0.4);
          ring.style.opacity = click === undefined ? '0' : String(0.9 * (1 - r));
          ring.style.transform = \`translate(\${at.x}px, \${at.y}px) scale(\${0.3 + 0.7 * ease.out(r)})\`;
        }
        const q = ${scene.last ? '0' : `ease.in(span(t, ${scene.duration - EXIT}, ${scene.duration}))`};
        stage.style.opacity = String(1 - q);
        stage.style.translate = \`0 \${-12 * q}px\`;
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
      // Twice: what a click set off in a page may draw just after the first pose (pose is idempotent).
      await studio.page.evaluate(`pose(${f / FPS})`);
      await new Promise((resolve) => setTimeout(resolve, 30));
      await studio.page.evaluate(`pose(${f / FPS})`);
      const frame = await studio.page.screenshot();
      if (!ffmpeg.stdin.write(frame)) await Promise.race([once(ffmpeg.stdin, 'drain'), finished]);
    }
    frames += count;
    console.log(`Scene ${scene.name}: ${count} frames`);
  }
  ffmpeg.stdin.end();
  await finished;
  console.log(`Wrote store/video-1920x1080.mp4 (${frames} frames, ${(frames / FPS).toFixed(1)} s)`);
} finally {
  if (ffmpeg.exitCode === null) ffmpeg.stdin.end();
  await studio.close();
}
