// What the store images and the store video share: the extension built and served on 127.0.0.1
// with the browser APIs stubbed (stub.js), an archive of made-up chats (harness.ts), Edge without
// a window driven over the DevTools protocol, and the extension's pages placed as windows on a
// page of our own. Nothing is sent anywhere; the browser profile is a temporary folder.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND_BLUE } from '../logo.ts';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'dist');

// ---------------------------------------------------------------- windows

/**
 * A window shows one of the extension's pages at a zoom, at `x` and `y` (`'middle'` centres it
 * once its height is known; `bottom` puts its foot that far above the image's; `cut` raises it until
 * only the last `lines` lines of `selector` show under the image's top edge). `ready` and
 * `prepare` run in it, `isolate` keeps one element of it (a dialog, a card) and sizes the window to
 * that element, and `fit` sizes a popup to its own height.
 */
const until = `const until = async (test) => { for (let i = 0; i < 150 && !test(); i++) await new Promise((r) => setTimeout(r, 100)); };`;

const PICTURES_READY = `(() => {
  const imgs = [...document.querySelectorAll('img[data-image-id]')];
  imgs.forEach((img) => { img.loading = 'eager'; });
  return imgs.length >= 4 && imgs.every((img) => img.complete && img.naturalWidth > 0);
})()`;

const LIST_READY = `document.querySelectorAll('#conversations tbody tr').length >= 6`;

/** The chat with the pictures, from the day they were posted. Keeps that place as `storeTop`. */
export const chatWindow = (place) => ({
  page: (h) => h.pages.conversation(h.chats.design.conversationKey),
  zoom: 1.35,
  ...place,
  ready: PICTURES_READY,
  prepare: `(() => {
    const target = [...document.querySelectorAll('.msg')].find((m) => m.textContent.includes('Here is the new checkout layout'));
    window.storeTop = target.getBoundingClientRect().top + scrollY - 48;
    scrollTo(0, window.storeTop);
  })()`,
});

/** The archive's "saved images" window of that chat. */
export const galleryWindow = (place) => ({
  page: (h) => h.pages.conversations(),
  zoom: 1,
  ...place,
  ready: LIST_READY,
  prepare: `(async () => {
    ${until}
    const open = [...document.querySelectorAll('button')].find((b) => /saved images? of Design review/.test(b.getAttribute('aria-label') ?? ''));
    open.click();
    await until(() => document.getElementById('image-dialog').open && [...document.querySelectorAll('#image-grid img')].every((img) => img.complete && img.naturalWidth > 0));
  })()`,
  isolate: '#image-dialog',
});

const POPUP_READY = {
  start: `!document.getElementById('capture-box')?.hidden && Boolean(document.getElementById('btn-start'))`,
  capture: `document.getElementById('run-seen')?.textContent === '1,186' && document.getElementById('status-count')?.textContent !== ''`,
  resume: `!document.getElementById('resume-box')?.hidden && document.getElementById('resume-text')?.textContent.length > 0`,
};

/** The popup in one of stub.js's scenes: before a capture, a capture running, or Resume offered. */
export const popupWindow = (scene, place) => ({ page: `/popup.html?scene=${scene}`, fit: true, y: 'middle', ...place, ready: POPUP_READY[scene] });

/** The PDF of that chat on the save page, at the checkout picture. Keeps that place as `storePreviewTop`. */
export const pdfWindow = (place) => ({
  page: (h) => h.pages.pdf(h.chats.design.conversationKey),
  zoom: 1.25,
  ...place,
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
    window.storePreviewTop = target.getBoundingClientRect().top + preview.contentWindow.scrollY - 64;
    preview.contentWindow.scrollTo(0, window.storePreviewTop);
  })()`,
});

/** The "Save a file" dialog, opened from that chat. */
export const saveDialogWindow = (place) => ({
  page: (h) => h.pages.conversation(h.chats.design.conversationKey),
  zoom: 1,
  ...place,
  ready: `[...document.querySelectorAll('#conv-view-actions button')].some((b) => b.textContent.includes('Save a file'))`,
  prepare: `(async () => {
    ${until}
    [...document.querySelectorAll('#conv-view-actions button')].find((b) => b.textContent.includes('Save a file')).click();
    await until(() => document.getElementById('save-dialog').open);
  })()`,
  isolate: '#save-dialog',
});

/** The archive's list of chats. */
export const archiveWindow = (place) => ({ page: (h) => h.pages.conversations(), zoom: 1.25, ...place, ready: LIST_READY });

// ------------------------------------------------------------ the pages

/**
 * Three grounds, so neighbouring images differ while staying one set: the brand blue running to
 * navy, a deep navy, and an off-white with a blue cast. Each is a gradient from a lighter top left,
 * where the light comes from, and a stage adds `lights`: soft pools of that light behind the
 * product, so the windows sit in light rather than on a flat fill and the eye goes there first. A
 * fine grain under the windows keeps the large gradients from looking machine-flat; the extension's
 * pages above it stay clean. Words take the ink; the lit part of a headline takes the accent; the
 * line under it the muted colour (contrast in docs/STORE_LISTING.md). Shadows come in layers, a
 * contact shadow and wider, softer ones, deeper on the blues; on off-white a hairline marks the
 * white window's edge.
 */
export const GROUNDS = {
  blue: {
    base: `linear-gradient(155deg, #2566c8 0%, ${BRAND_BLUE} 34%, #1a4fa5 68%, #143c82 100%)`,
    light: 'rgb(132 182 255 / 34%)',
    ink: '#ffffff',
    accent: '#bbd6ff',
    muted: '#e3ecfb',
    shadow: '0 1px 2px rgb(4 18 46 / 22%), 0 6px 14px rgb(4 18 46 / 14%), 0 22px 44px rgb(4 18 46 / 18%), 0 48px 96px rgb(4 18 46 / 22%)',
    grain: 0.09,
  },
  deep: {
    base: 'linear-gradient(160deg, #1b4893 0%, #143a7b 40%, #0f2c62 75%, #0b2250 100%)',
    light: 'rgb(98 152 255 / 22%)',
    ink: '#ffffff',
    accent: '#bbd6ff',
    muted: '#d3e1f7',
    shadow: '0 1px 2px rgb(2 9 26 / 30%), 0 8px 18px rgb(2 9 26 / 22%), 0 26px 52px rgb(2 9 26 / 26%), 0 56px 110px rgb(2 9 26 / 30%)',
    grain: 0.11,
  },
  light: {
    base: 'linear-gradient(165deg, #fafcff 0%, #f3f7fd 45%, #e8eff9 100%)',
    light: 'rgb(56 116 214 / 13%)',
    ink: '#15243a',
    accent: BRAND_BLUE,
    muted: '#4a5b75',
    shadow: '0 0 0 1px rgb(21 36 58 / 8%), 0 1px 2px rgb(21 36 58 / 6%), 0 8px 18px rgb(26 52 100 / 7%), 0 24px 48px rgb(26 52 100 / 10%), 0 56px 100px rgb(26 52 100 / 12%)',
    grain: 0.05,
  },
  /**
   * The brand blue in a lit room: a deeper blue running to navy, a wide bloom of light behind the
   * product that falls off softly (`falloff`), the corners left in shadow (`vignette`), and longer,
   * darker shadows under the windows, offset down as if the light were above. No grain: the browser
   * dithers its gradients, and a texture here showed as faint lines.
   */
  ambient: {
    base: 'linear-gradient(135deg, #2757a9 0%, #214a97 30%, #183b7a 62%, #0e2452 100%)',
    light: 'rgb(128 170 240 / 64%)',
    falloff: true,
    vignette: 'radial-gradient(ellipse 85% 85% at 55% 45%, transparent 55%, rgb(4 13 38 / 42%) 100%)',
    ink: '#ffffff',
    accent: '#bbd6ff',
    muted: '#dbe6f8',
    shadow: '0 2px 4px rgb(3 10 30 / 24%), 0 12px 24px rgb(3 10 30 / 22%), 0 30px 60px rgb(3 10 30 / 30%), 0 60px 120px rgb(3 10 30 / 34%)',
    grain: 0,
  },
};

/** Fine grey noise, tiled. */
const NOISE = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n' x='0' y='0'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncA type='table' tableValues='1 1'/></feComponentTransfer></filter><rect width='220' height='220' filter='url(#n)'/></svg>",
)}")`;

/**
 * The CSS of a stage's ground (put `<div class="grain"></div>` first in its body): the gradient,
 * each light in `lights` ({ x, y, w, h } in pixels, an ellipse `w` by `h` centred there,
 * `strength` 0 to 1) over it, the ground's vignette over those, and the grain over all of them,
 * under everything else. A ground with `falloff` fades its lights as light does, bright at the
 * middle and long at the edge, rather than evenly.
 */
export function groundCss(ground, lights = []) {
  const pools = lights.map(({ x, y, w, h, strength = 1 }) => {
    const alpha = (share) => ground.light.replace(/\/ ([\d.]+)%\)/, (_, a) => `/ ${Math.round(Number(a) * strength * share * 10) / 10}%)`);
    const stops = ground.falloff ? `${alpha(1)} 0%, ${alpha(0.62)} 28%, ${alpha(0.28)} 55%, ${alpha(0.08)} 80%, transparent 100%` : `${alpha(1)}, transparent`;
    return `radial-gradient(ellipse ${w / 2}px ${h / 2}px at ${x}px ${y}px, ${stops})`;
  });
  return `body { background: ${[...(ground.vignette ? [ground.vignette] : []), ...pools, ground.base].join(', ')}; color: ${ground.ink}; }
    .grain { position: absolute; inset: 0; background: ${NOISE}; opacity: ${ground.grain}; mix-blend-mode: overlay; pointer-events: none; }`;
}

export function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}

/** A page address with the zoom the stub applies (`?zoom=`), before any `#` part. */
export function withZoom(src, zoom) {
  const [base, hash] = src.split('#');
  return `${base}${base.includes('?') ? '&' : '?'}zoom=${zoom}${hash === undefined ? '' : `#${hash}`}`;
}

/** A headline line with its *starred* part lit. */
export function lit(line) {
  return escapeHtml(line).replace(/\*(.+?)\*/g, '<span class="accent">$1</span>');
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
  return { width: Math.ceil(box.width), height: Math.ceil(box.height) };
})()`;

// ---------------------------------------------------------------- server

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

function server(virtual) {
  return createServer((request, response) => void (async () => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
    try {
      let body = virtual.get(pathname);
      const ext = path.extname(pathname) || '.html';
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
  })());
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
  /** Opens `url` in a viewport of `size` CSS pixels, `scale` device pixels to each. */
  async open(url, size, scale = 1) {
    await this.send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: scale, mobile: false });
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
  async screenshot({ clip, format = 'png', quality } = {}) {
    const result = await this.send('Page.captureScreenshot', { format, ...(quality ? { quality } : {}), ...(clip ? { clip, captureBeyondViewport: true } : {}) });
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

// ------------------------------------------------------------------ studio

function runNode(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${args.join(' ')} exited with ${code}`))));
  });
}

/**
 * Builds the extension, starts the server and Edge, and archives the made-up chats. `windows` are
 * all the windows that will be shown, so their pages can be worked out while the harness is loaded,
 * and `iconNames` the extension's icons to draw outside its pages.
 */
export async function openStudio(windows, iconNames = []) {
  await runNode(['scripts/build.mjs', '--release']);
  const harness = await build({ entryPoints: [path.join(root, 'scripts/store/harness.ts')], bundle: true, format: 'iife', target: ['chrome116'], write: false, logLevel: 'warning' });
  const virtual = new Map([
    ['/store/harness.js', harness.outputFiles[0].text],
    ['/store/seed.html', '<!doctype html><meta charset="utf-8"><script src="/store/stub.js"></script><script src="/store/harness.js"></script>'],
  ]);
  const http = server(virtual);
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${http.address().port}`;
  const profile = await mkdtemp(path.join(os.tmpdir(), 'store-studio-'));
  const { child, page } = await launch(profile);

  const close = async () => {
    await page.send('Browser.close').catch(() => undefined);
    child.kill();
    http.close();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await rm(profile, { recursive: true, force: true }).catch(() => undefined);
  };

  const sources = new Map();
  let icons = {};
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
      const png = await page.screenshot({ clip: { ...box, scale: 1 } });
      pictures.push({ name: box.name, base64: png.toString('base64'), width: box.width, height: box.height });
    }

    // The archive of the made-up chats, at the pages' origin.
    await page.open(`${origin}/store/seed.html`, { width: 1280, height: 800 });
    const counts = await page.evaluate(`storeHarness.seed(${JSON.stringify(pictures)})`);
    console.log('Archived', Object.entries(counts).map(([title, n]) => `${title} (${n})`).join(', '));
    for (const w of windows) sources.set(w, typeof w.page === 'string' ? w.page : await page.evaluate(`(${w.page.toString()})(storeHarness)`));
    icons = await page.evaluate(`storeHarness.icons(${JSON.stringify(iconNames)})`);
  } catch (error) {
    await close();
    throw error;
  }

  return {
    page,
    close,
    /** The SVG of each icon named to openStudio, from the extension's own set (src/ui/icons.ts). */
    icons,
    /** The address of a window's page, at its zoom, for its iframe. */
    frameSrc: (w) => withZoom(sources.get(w), w.zoom ?? 1),
    /**
     * Opens `html` at `name` (a /store/… address) and gets its windows ready: each is the iframe
     * `w0`, `w1`, … of the page, in the order of `windows`.
     */
    async stage(name, html, size, windows, scale = 1) {
      virtual.set(name, html);
      await page.open(`${origin}${name}`, size, scale);
      for (const [i, w] of windows.entries()) {
        const frame = `document.getElementById('w${i}')`;
        const inWindow = (expression) => `${frame}.contentWindow.eval(${JSON.stringify(expression)})`;
        await page.waitFor(inWindow(w.ready), `${name}, window ${i + 1}`).catch(async (error) => {
          // What the page showed instead, to see why.
          const shown = path.join(os.tmpdir(), `failed-${path.basename(name, '.html')}.png`);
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
            const next = await page.evaluate(inWindow(`(() => { const r = document.querySelector('[data-isolated]').getBoundingClientRect(); return { width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()`));
            if (next.width === box.width && next.height === box.height) break;
            box = next;
          }
        }
        if (w.fit) {
          // Measured in a tall window, so the status bar sits at the foot of what the popup shows, and
          // again until two measures agree: the popup can still be drawing its last lines.
          await page.evaluate(`${frame}.style.height = '2000px'`);
          let height = 0;
          for (let pass = 0; pass < 10; pass++) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            const next = await page.evaluate(inWindow(`Math.ceil(document.getElementById('status-bar').getBoundingClientRect().bottom)`));
            if (next === height) break;
            height = next;
          }
          await page.evaluate(`${frame}.style.height = '${height}px'`);
        }
        if (w.cut) {
          // The top of the line `lines` from the end of the element, in the window.
          const line = await page.evaluate(inWindow(`(() => {
            const range = document.createRange();
            range.selectNodeContents(document.querySelector(${JSON.stringify(w.cut.selector)}));
            const tops = [...new Set([...range.getClientRects()].map((r) => Math.round(r.top)))].sort((a, b) => a - b);
            return tops[tops.length - ${w.cut.lines}];
          })()`));
          await page.evaluate(`${frame}.style.top = '${-(line - (w.cut.margin ?? 0))}px'`);
        }
        if (w.y === 'middle' || w.bottom !== undefined) {
          const height = await page.evaluate(`${frame}.getBoundingClientRect().height`);
          const top = w.bottom === undefined ? Math.round((size.height - height) / 2) : Math.round(size.height - w.bottom - height);
          await page.evaluate(`${frame}.style.top = '${top}px'`);
        }
      }
      // A page in a window can scroll the stage (scrollIntoView reaches the frames around it): undo that.
      await page.evaluate('scrollTo(0, 0)');
      await new Promise((resolve) => setTimeout(resolve, 600));
    },
  };
}
