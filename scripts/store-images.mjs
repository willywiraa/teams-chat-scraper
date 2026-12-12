// Makes the store screenshots and the large promotional tile from the extension's own pages:
//   store/screenshot-1-pictures.png … screenshot-5-archive.png   1280 × 800
//   store/tile-1400x560.png                                       large promotional tile
// It builds the extension, serves dist/ on 127.0.0.1 with the browser APIs stubbed
// (scripts/store/stub.js), fills that origin's archive with made-up chats through the extension's
// own repository (scripts/store/harness.ts), and photographs the pages in Edge without a window
// over the DevTools protocol. Nothing is sent anywhere; the browser profile is a temporary folder.
// Usage: npm run store-images   (EDGE_PATH=<msedge.exe> if Edge is installed elsewhere)
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND_BLUE, LOGO, toSvg } from './logo.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const out = path.join(root, 'store');
const SHOT = { width: 1280, height: 800 };
const TILE = { width: 1400, height: 560 };
/** Light blue for the words a headline leans on: 4:1 on the brand blue, for text of 46 px and more. */
const ACCENT_TEXT = '#bcd5ff';
/** The badges' fill, a darker brand blue: white text on it is 8:1. */
const BADGE_FILL = '#17498f';

// ---------------------------------------------------------------- scenes

/**
 * Each image: the words on the brand blue (a headline whose *starred* part is lit, a line, and
 * badges with facts), and the extension's pages placed on it like windows. A window shows a page
 * at a zoom; `ready` and `prepare` run in it, `isolate` keeps one element of it (a dialog, a card)
 * and sizes the window to that element, and `fit` sizes a popup to its own height.
 */
const until = `const until = async (test) => { for (let i = 0; i < 150 && !test(); i++) await new Promise((r) => setTimeout(r, 100)); };`;

const PICTURES_READY = `(() => {
  const imgs = [...document.querySelectorAll('img[data-image-id]')];
  imgs.forEach((img) => { img.loading = 'eager'; });
  return imgs.length >= 4 && imgs.every((img) => img.complete && img.naturalWidth > 0);
})()`;

/** The chat with the pictures, from the day the pictures were posted. */
const chatWindow = (place) => ({
  page: (h) => h.pages.conversation(h.chats.design.conversationKey),
  zoom: 1.35,
  ...place,
  ready: PICTURES_READY,
  prepare: `(() => {
    const target = [...document.querySelectorAll('.msg')].find((m) => m.textContent.includes('Here is the new checkout layout'));
    scrollTo(0, target.getBoundingClientRect().top + scrollY - 48);
  })()`,
});

/** The archive's "saved images" window of that chat. */
const galleryWindow = (place) => ({
  page: (h) => h.pages.conversations(),
  zoom: 1,
  ...place,
  ready: `document.querySelectorAll('#conversations tbody tr').length >= 6`,
  prepare: `(async () => {
    ${until}
    const open = [...document.querySelectorAll('button')].find((b) => /saved images? of Design review/.test(b.getAttribute('aria-label') ?? ''));
    open.click();
    await until(() => document.getElementById('image-dialog').open && [...document.querySelectorAll('#image-grid img')].every((img) => img.complete && img.naturalWidth > 0));
  })()`,
  isolate: '#image-dialog',
});

const SCENES = [
  {
    file: 'screenshot-1-pictures.png',
    headline: ['Your chats, with', 'their *pictures*'],
    text: 'Screenshots and photos people post are saved with the message they belong to and shown in place.',
    badges: ['Pictures included', 'Shown in place', 'Each picture stored once'],
    windows: [chatWindow({ x: 560, y: 64, width: 780, height: 780 }), galleryWindow({ x: 600, y: 452, width: 600, height: 700 })],
  },
  {
    file: 'screenshot-2-capture.png',
    headline: ['The whole history,', '*not only the screen*'],
    text: 'It scrolls the chat back the way you would, reads each message once and keeps the computer awake until the capture ends.',
    badges: ['Full history or a period', 'Runs for hours', 'Pictures saved as it goes'],
    windows: [
      {
        page: '/popup.html?scene=capture',
        zoom: 1.6,
        x: 592,
        width: 608,
        fit: true,
        ready: `document.getElementById('run-seen')?.textContent === '6,915' && document.getElementById('status-count')?.textContent !== ''`,
      },
    ],
  },
  {
    file: 'screenshot-3-resume.png',
    headline: ['Stopped? It *picks up*', 'where it left off'],
    text: 'If the tab was closed, Resume passes what is archived quickly, captures the gap it names, then carries on.',
    badges: ['Resume', 'Gaps named', 'No message stored twice'],
    windows: [
      {
        page: '/popup.html?scene=resume',
        zoom: 1.6,
        x: 592,
        width: 608,
        fit: true,
        ready: `!document.getElementById('resume-box')?.hidden && document.getElementById('resume-text')?.textContent.length > 0`,
      },
    ],
  },
  {
    file: 'screenshot-4-pdf.png',
    headline: ['Save it as a *PDF*,', 'or as data'],
    text: 'A PDF with the pictures in place, plain text, JSON, or a ZIP with a Markdown transcript and the pictures as files.',
    badges: ['PDF', 'Text', 'JSON', 'ZIP with Markdown'],
    windows: [
      {
        page: (h) => h.pages.pdf(h.chats.design.conversationKey),
        zoom: 1.25,
        x: 600,
        y: 56,
        width: 740,
        height: 800,
        ready: `(() => {
          const frame = document.getElementById('save-preview');
          if (!frame || frame.hidden) return false;
          const imgs = [...frame.contentDocument.images];
          return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
        })()`,
        prepare: `(() => {
          const preview = document.getElementById('save-preview');
          const doc = preview.contentDocument;
          const target = [...doc.querySelectorAll('*')].find((e) => e.childElementCount === 0 && e.textContent.includes('Here is the new checkout layout'));
          preview.scrollIntoView({ block: 'start' });
          scrollBy(0, -16);
          preview.contentWindow.scrollTo(0, target.getBoundingClientRect().top + preview.contentWindow.scrollY - 64);
        })()`,
      },
      {
        page: (h) => h.pages.conversation(h.chats.design.conversationKey),
        zoom: 1,
        x: 568,
        y: 330,
        width: 560,
        height: 700,
        ready: `[...document.querySelectorAll('#conv-view-actions button')].some((b) => b.textContent.includes('Save a file'))`,
        prepare: `(async () => {
          ${until}
          [...document.querySelectorAll('#conv-view-actions button')].find((b) => b.textContent.includes('Save a file')).click();
          await until(() => document.getElementById('save-dialog').open);
        })()`,
        isolate: '#save-dialog',
      },
    ],
  },
  {
    file: 'screenshot-5-archive.png',
    layout: 'top',
    headline: ['Every chat in one archive, *on your computer*'],
    text: 'Search your chats, see which are complete or have gaps, and back them all up in one file.',
    badges: ['Nothing sent anywhere', 'No admin rights needed', 'One-file backup'],
    windows: [
      {
        page: (h) => h.pages.conversations(),
        zoom: 1.25,
        x: 64,
        y: 248,
        width: 1152,
        height: 640,
        ready: `document.querySelectorAll('#conversations tbody tr').length >= 6`,
      },
    ],
  },
];

/** The large promotional tile: the mark and the name, and the chat with its pictures. */
const TILE_SCENE = {
  file: 'tile-1400x560.png',
  brand: true,
  headline: ['Teams Chat Scraper'],
  text: 'Save your Teams Web chats with their pictures, on your own computer.',
  badges: ['Pictures included', 'Nothing sent anywhere'],
  windows: [chatWindow({ x: 780, y: 56, width: 700, height: 560 }), galleryWindow({ x: 742, y: 300, width: 520, height: 600 })],
};

// ------------------------------------------------------------ the pages

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}

/** A page address with the zoom the stub applies (`?zoom=`), before any `#` part. */
function withZoom(src, zoom) {
  const [base, hash] = src.split('#');
  return `${base}${base.includes('?') ? '&' : '?'}zoom=${zoom}${hash === undefined ? '' : `#${hash}`}`;
}

/** An image's page: the words, and each window as a frame of the extension's page. */
function stagePage(scene, size, sources) {
  const top = scene.layout === 'top';
  const headline = scene.headline.map((line) => escapeHtml(line).replace(/\*(.+?)\*/g, '<span class="accent">$1</span>')).join('<br>');
  const mark = scene.brand ? `<div class="mark">${toSvg(128, 128, LOGO.shapes.slice(1), 'Logo')}</div>` : '';
  const badges = scene.badges.map((badge) => `<span class="badge">${escapeHtml(badge)}</span>`).join('');
  const windows = scene.windows
    .map((w, i) => {
      const radius = Math.round(8 * w.zoom);
      const place = `left: ${w.x}px; top: ${w.y ?? 0}px; width: ${w.width}px; height: ${w.height ?? size.height}px; border-radius: ${radius}px;`;
      return `<iframe id="w${i}" class="window" style="${place}" src="${withZoom(sources[i], w.zoom)}"></iframe>`;
    })
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    /* clip, not hidden: scrolling inside a window must not scroll the image's page. */
    html, body { margin: 0; width: ${size.width}px; height: ${size.height}px; overflow: clip; }
    body { position: relative; background: ${BRAND_BLUE}; color: #ffffff; font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
    .copy { position: absolute; left: ${scene.brand ? 80 : 64}px; top: 0; bottom: 0; width: ${scene.brand ? 600 : 480}px; display: flex; flex-direction: column; justify-content: center; }
    .copy.top { top: 52px; bottom: auto; width: 1152px; display: block; }
    h1 { margin: 0; font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; font-weight: 700; font-size: ${scene.brand ? 60 : 48}px; line-height: ${scene.brand ? 68 : 56}px; }
    .top h1 { font-size: 46px; line-height: 56px; }
    .accent { color: ${ACCENT_TEXT}; }
    p { margin: 18px 0 0; font-size: ${scene.brand ? 24 : 20}px; line-height: ${scene.brand ? 34 : 30}px; color: #eaf1ff; }
    .top p { margin-top: 10px; }
    .badges { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 28px; }
    .top .badges { margin-top: 20px; }
    .badge { background: ${BADGE_FILL}; padding: 7px 14px; border-radius: 999px; font-size: 15px; line-height: 20px; font-weight: 600; }
    .mark svg { width: 88px; height: 88px; display: block; margin: 0 0 20px -9px; }
    .window { position: absolute; display: block; border: 0; background: #f5f5f7; box-shadow: 0 24px 56px rgb(6 24 58 / 45%), 0 2px 8px rgb(6 24 58 / 25%); }
    .window.isolated { background: transparent; }
  </style></head><body>
    <div class="copy${top ? ' top' : ''}">${mark}<h1>${headline}</h1><p>${escapeHtml(scene.text)}</p><div class="badges">${badges}</div></div>
    ${windows}
  </body></html>`;
}

/**
 * Run in a window's page: keeps only `selector` on show, at the window's top left, and returns its
 * size, so the window can take that size. A dialog keeps its look; the page behind it is hidden.
 */
const ISOLATE = (selector) => `(() => {
  const element = document.querySelector(${JSON.stringify(selector)});
  // Its width as now, kept when the window narrows to it (a dialog's width follows the window's).
  element.style.setProperty('width', element.offsetWidth + 'px', 'important');
  element.style.setProperty('box-sizing', 'border-box', 'important');
  element.setAttribute('data-isolated', '');
  const style = document.createElement('style');
  style.textContent = \`html, body { background: transparent !important; overflow: hidden !important; }
    body * { visibility: hidden !important; }
    [data-isolated], [data-isolated] * { visibility: visible !important; }
    [data-isolated] { position: fixed !important; inset: 0 auto auto 0 !important; margin: 0 !important; height: auto !important; max-width: none !important; max-height: none !important; overflow: visible !important; box-shadow: none !important; }
    dialog::backdrop { background: transparent !important; }\`;
  document.head.append(style);
  const box = element.getBoundingClientRect();
  // Its content may reach below its box (a dialog sized for the window it was opened in).
  return { width: Math.ceil(box.width), height: Math.ceil(Math.max(box.height, element.scrollHeight + 2)) };
})()`;

// ---------------------------------------------------------------- server

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
/** Pages made here, by address. */
const virtual = new Map();

async function serve(request, response) {
  const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
  try {
    let body = virtual.get(pathname);
    let ext = path.extname(pathname) || '.html';
    if (body === undefined) {
      const base = pathname.startsWith('/store/') ? path.join(root, 'scripts') : dist;
      const file = path.join(base, pathname);
      if (!file.startsWith(base)) throw new Error('outside');
      body = await readFile(file);
      // The extension's pages get the stand-in browser APIs before their own scripts.
      if (ext === '.html' && base === dist) body = String(body).replace('<meta charset="utf-8" />', '<meta charset="utf-8" /><script src="/store/stub.js"></script>');
    }
    response.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end();
  }
}

// -------------------------------------------------------- DevTools protocol

class Page {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.waiters = [];
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(`${message.error.message}`));
        else resolve(message.result);
      } else if (message.method) {
        this.waiters = this.waiters.filter((waiter) => !(waiter.method === message.method && (waiter.resolve(message.params), true)));
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  once(method) {
    return new Promise((resolve) => this.waiters.push({ method, resolve }));
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  async open(url, size) {
    await this.send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false });
    const loaded = this.once('Page.loadEventFired');
    await this.send('Page.navigate', { url });
    await loaded;
  }
  async waitFor(expression, label, timeoutMs = 30_000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (await this.evaluate(`(() => { try { return Boolean(${expression}); } catch { return false; } })()`)) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`Timed out waiting for ${label}`);
  }
  async screenshot(clip, scale = 1) {
    const result = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: Boolean(clip), ...(clip ? { clip: { ...clip, scale } } : {}) });
    return Buffer.from(result.data, 'base64');
  }
}

function edgePath() {
  const candidates = [
    process.env.EDGE_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/microsoft-edge',
  ].filter(Boolean);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('Microsoft Edge was not found. Set EDGE_PATH to msedge.exe.');
  return found;
}

async function launch(profile) {
  const child = spawn(edgePath(), [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--force-color-profile=srgb',
    '--lang=en-GB',
    'about:blank',
  ], { stdio: 'ignore', env: { ...process.env, TZ: 'Europe/London' } });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  const [port] = (await readFile(portFile, 'utf8')).split('\n');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find((t) => t.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  return { child, page: new Page(socket) };
}

// ------------------------------------------------------------------ run

function runNode(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${args.join(' ')} exited with ${code}`))));
  });
}

await runNode(['scripts/build.mjs', '--release']);
const harness = await build({ entryPoints: [path.join(root, 'scripts/store/harness.ts')], bundle: true, format: 'iife', target: ['chrome116'], write: false, logLevel: 'warning' });
virtual.set('/store/harness.js', harness.outputFiles[0].text);
virtual.set('/store/seed.html', '<!doctype html><meta charset="utf-8"><script src="/store/stub.js"></script><script src="/store/harness.js"></script>');

const server = createServer((request, response) => void serve(request, response));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = await mkdtemp(path.join(os.tmpdir(), 'store-images-'));
const { child, page } = await launch(profile);

try {
  await page.send('Page.enable');
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });

  // The pictures people post in the made-up chat.
  await page.open(`${origin}/store/pictures.html`, { width: 1000, height: 800 });
  const boxes = await page.evaluate(`[...document.querySelectorAll('[data-picture]')].map((el) => {
    const r = el.getBoundingClientRect();
    return { name: el.dataset.picture, x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
  })`);
  const pictures = [];
  for (const box of boxes) {
    const png = await page.screenshot({ x: box.x, y: box.y, width: box.width, height: box.height });
    pictures.push({ name: box.name, base64: png.toString('base64'), width: box.width, height: box.height });
  }

  // The archive of the made-up chats, at the pages' origin.
  await page.open(`${origin}/store/seed.html`, SHOT);
  const counts = await page.evaluate(`storeHarness.seed(${JSON.stringify(pictures)})`);
  console.log('Archived', Object.entries(counts).map(([title, n]) => `${title} (${n})`).join(', '));
  // Each window's page, while the harness is loaded.
  const sourcesOf = new Map();
  for (const scene of [...SCENES, TILE_SCENE]) {
    const sources = [];
    for (const w of scene.windows) sources.push(typeof w.page === 'string' ? w.page : await page.evaluate(`(${w.page.toString()})(storeHarness)`));
    sourcesOf.set(scene, sources);
  }

  for (const [scene, size] of [...SCENES.map((s) => [s, SHOT]), [TILE_SCENE, TILE]]) {
    const name = `/store/${scene.file.replace('.png', '.html')}`;
    virtual.set(name, stagePage(scene, size, sourcesOf.get(scene)));
    await page.open(`${origin}${name}`, size);
    for (const [i, w] of scene.windows.entries()) {
      const frame = `document.getElementById('w${i}')`;
      const inWindow = (expression) => `${frame}.contentWindow.eval(${JSON.stringify(expression)})`;
      await page.waitFor(inWindow(w.ready), `${scene.file}, window ${i + 1}`).catch(async (error) => {
        // What the page showed instead, to see why.
        const shown = path.join(os.tmpdir(), `failed-${scene.file}`);
        await writeFile(shown, await page.screenshot());
        console.error(`The page as it was: ${shown}`);
        throw error;
      });
      if (w.prepare) await page.evaluate(inWindow(w.prepare));
      if (w.isolate) {
        // The element's size can change with the window's, under a zoom: size the window until it holds.
        let box = await page.evaluate(inWindow(ISOLATE(w.isolate)));
        for (let pass = 0; pass < 4; pass++) {
          await page.evaluate(`(() => { const f = ${frame}; f.classList.add('isolated'); f.style.width = '${box.width}px'; f.style.height = '${box.height}px'; })()`);
          const next = await page.evaluate(inWindow(`(() => { const e = document.querySelector('[data-isolated]'); const r = e.getBoundingClientRect(); return { width: Math.ceil(r.width), height: Math.ceil(Math.max(r.height, e.scrollHeight + 2)) }; })()`));
          if (next.width === box.width && next.height === box.height) break;
          box = next;
        }
      }
      if (w.fit) {
        // A popup at its own height, centred.
        const height = await page.evaluate(inWindow(`Math.ceil(document.getElementById('status-bar').getBoundingClientRect().bottom)`));
        await page.evaluate(`(() => { const f = ${frame}; f.style.height = '${height}px'; f.style.top = '${Math.round((size.height - height) / 2)}px'; })()`);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
    await writeFile(path.join(out, scene.file), await page.screenshot());
    console.log(`Wrote store/${scene.file}`);
  }
} finally {
  await page.send('Browser.close').catch(() => undefined);
  child.kill();
  server.close();
  await new Promise((resolve) => setTimeout(resolve, 500));
  await rm(profile, { recursive: true, force: true }).catch(() => undefined);
}
