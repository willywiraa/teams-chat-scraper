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
const POPUP_ZOOM = 1.5;

// --------------------------------------------------------------- captions

/** Each screenshot: what it says, and the page it shows. */
const SCENES = [
  {
    file: 'screenshot-1-pictures.png',
    title: 'Pictures stay with the messages',
    text: 'Screenshots and photos people post are saved in the archive and shown where they were posted.',
    layout: 'wide',
    page: (h) => h.pages.conversation(h.chats.design.conversationKey),
    ready: `(() => {
      const imgs = [...document.querySelectorAll('img[data-image-id]')];
      imgs.forEach((img) => { img.loading = 'eager'; });
      return imgs.length >= 4 && imgs.every((img) => img.complete && img.naturalWidth > 0);
    })()`,
    prepare: `(() => {
      const target = [...document.querySelectorAll('.msg')].find((m) => m.textContent.includes('Here is the new checkout layout'));
      target.scrollIntoView({ block: 'start' });
      scrollBy(0, -40);
    })()`,
  },
  {
    file: 'screenshot-2-capture.png',
    title: 'Captures the whole history',
    text: 'It scrolls the chat back the way you would, reads each message once, saves the pictures it shows and keeps the computer awake until it is done.',
    layout: 'side',
    page: `/popup.html?scene=capture&zoom=${POPUP_ZOOM}`,
    ready: `document.getElementById('run-seen')?.textContent === '6,915' && document.getElementById('status-count')?.textContent !== ''`,
  },
  {
    file: 'screenshot-3-resume.png',
    title: 'Picks up where it stopped',
    text: 'If the tab was closed, Resume passes the archived messages quickly and fills the gap it names.',
    layout: 'side',
    page: `/popup.html?scene=resume&zoom=${POPUP_ZOOM}`,
    ready: `!document.getElementById('resume-box')?.hidden && document.getElementById('resume-text')?.textContent.length > 0`,
  },
  {
    file: 'screenshot-4-pdf.png',
    title: 'Save a PDF with the pictures in place',
    text: 'Or plain text, JSON, or a ZIP package with a Markdown transcript and the pictures as files.',
    layout: 'wide',
    page: (h) => h.pages.pdf(h.chats.design.conversationKey),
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
      // The day heading above the message starts the view.
      preview.contentWindow.scrollTo(0, target.getBoundingClientRect().top + preview.contentWindow.scrollY - 72);
    })()`,
  },
  {
    file: 'screenshot-5-archive.png',
    title: 'Every chat in one archive on your computer',
    text: 'Search your chats, see which ones are complete or have gaps, and back them all up in one file.',
    layout: 'wide',
    page: (h) => h.pages.conversations(),
    ready: `document.querySelectorAll('#conversations tbody tr').length >= 6`,
  },
];

// ------------------------------------------------------------ the pages

const FRAME_CSS = `
  html, body { margin: 0; width: ${SHOT.width}px; height: ${SHOT.height}px; overflow: hidden; }
  body { position: relative; background: ${BRAND_BLUE}; color: #ffffff; font-family: "Segoe UI", system-ui, sans-serif; }
  h1 { margin: 0; font-size: 36px; line-height: 44px; font-weight: 600; }
  p { margin: 10px 0 0; font-size: 20px; line-height: 28px; }
  iframe { position: absolute; display: block; border: 0; background: #f5f5f7; }
`;

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}

/** A screenshot's page: the caption on the brand blue, and the extension's page in a frame. */
function framePage(scene, src) {
  const caption = `<h1>${escapeHtml(scene.title)}</h1><p>${escapeHtml(scene.text)}</p>`;
  if (scene.layout === 'wide') {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${FRAME_CSS}
      .caption { position: absolute; left: 64px; top: 40px; width: 1152px; }
      iframe { left: 64px; top: 164px; width: 1152px; height: 636px; border-radius: 8px 8px 0 0; }
    </style></head><body><div class="caption">${caption}</div><iframe src="${src}"></iframe></body></html>`;
  }
  const width = 380 * POPUP_ZOOM;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${FRAME_CSS}
    .caption { position: absolute; left: 64px; top: 0; bottom: 0; width: 480px; display: flex; flex-direction: column; justify-content: center; }
    iframe { right: 80px; top: 0; width: ${width}px; height: ${SHOT.height}px; border-radius: 8px; }
  </style></head><body><div class="caption">${caption}</div><iframe src="${src}"></iframe>
  <script>
    // The popup at its own height, centred like the caption.
    function fit(height) {
      const frame = document.querySelector('iframe');
      frame.style.height = height + 'px';
      frame.style.top = Math.round((${SHOT.height} - height) / 2) + 'px';
    }
  </script></body></html>`;
}

/** The large promotional tile: the mark, the name, one line, and a message from the archive page. */
function tilePage(messagePng) {
  const mark = toSvg(128, 128, LOGO.shapes.slice(1), 'Logo');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    html, body { margin: 0; width: ${TILE.width}px; height: ${TILE.height}px; overflow: hidden; }
    body { position: relative; background: ${BRAND_BLUE}; color: #ffffff; font-family: "Segoe UI", system-ui, sans-serif; }
    body { display: flex; align-items: center; justify-content: space-between; padding: 0 80px; box-sizing: border-box; }
    .mark svg { width: 112px; height: 112px; display: block; margin: 0 0 24px -12px; }
    .text { width: 600px; }
    h1 { margin: 0; font-size: 52px; line-height: 60px; font-weight: 600; }
    p { margin: 16px 0 0; font-size: 24px; line-height: 34px; }
    img { width: 600px; border-radius: 8px; display: block; }
  </style></head><body>
    <div class="text"><div class="mark">${mark}</div><h1>Teams Chat Scraper</h1><p>Save your Teams Web chats with their pictures, on your own computer.</p></div>
    <img src="${messagePng}" alt="">
  </body></html>`;
}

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
  const pageOf = {};
  for (const scene of SCENES) {
    pageOf[scene.file] = typeof scene.page === 'string' ? scene.page : await page.evaluate(`(${scene.page.toString()})(storeHarness)`);
  }

  for (const scene of SCENES) {
    const name = `/store/${scene.file.replace('.png', '.html')}`;
    virtual.set(name, framePage(scene, pageOf[scene.file]));
    await page.open(`${origin}${name}`, SHOT);
    const inFrame = (expression) => `(() => { const w = document.querySelector('iframe').contentWindow; return w.eval(${JSON.stringify(expression)}); })()`;
    await page.waitFor(inFrame(scene.ready), scene.file).catch(async (error) => {
      // What the page showed instead, to see why.
      const shown = path.join(os.tmpdir(), `failed-${scene.file}`);
      await writeFile(shown, await page.screenshot());
      console.error(`The page as it was: ${shown}`);
      throw error;
    });
    if (scene.prepare) await page.evaluate(inFrame(scene.prepare));
    if (scene.layout === 'side') {
      const height = await page.evaluate(inFrame(`Math.ceil(document.getElementById('status-bar').getBoundingClientRect().bottom)`));
      await page.evaluate(`fit(${height})`);
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
    await writeFile(path.join(out, scene.file), await page.screenshot());
    console.log(`Wrote store/${scene.file}`);
  }

  // A message with its picture, as the archive page shows it, for the large tile.
  await page.open(`${origin}${pageOf[SCENES[0].file]}`, { width: 900, height: 900 });
  await page.waitFor(SCENES[0].ready, 'the chat for the tile');
  const box = await page.evaluate(`(() => {
    const target = [...document.querySelectorAll('.msg')].find((m) => m.textContent.includes('Here is the new checkout layout'));
    target.scrollIntoView({ block: 'center' });
    const r = target.getBoundingClientRect();
    const picture = target.querySelector('img').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(target.querySelector('.msg-text'));
    const text = range.getBoundingClientRect();
    const right = Math.max(picture.right, text.right);
    return { x: r.left - 12, y: r.top + scrollY - 6, width: right - r.left + 24, height: r.height + 18 };
  })()`);
  await new Promise((resolve) => setTimeout(resolve, 400));
  // Twice the pixels, so the message stays sharp at the tile's size.
  const message = await page.screenshot(box, 2);
  virtual.set('/store/tile.html', tilePage(`data:image/png;base64,${message.toString('base64')}`));
  await page.open(`${origin}/store/tile.html`, TILE);
  await writeFile(path.join(out, 'tile-1400x560.png'), await page.screenshot());
  console.log('Wrote store/tile-1400x560.png');
} finally {
  await page.send('Browser.close').catch(() => undefined);
  child.kill();
  server.close();
  await new Promise((resolve) => setTimeout(resolve, 500));
  await rm(profile, { recursive: true, force: true }).catch(() => undefined);
}
