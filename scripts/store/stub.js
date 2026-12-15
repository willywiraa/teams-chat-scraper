/*
 * Stands in for the browser's extension APIs when the extension's pages are served for the store
 * images and video (npm run store-images, npm run store-video). Loaded before the page's own scripts. The address chooses
 * what the popup's Teams tab reports (?scene=start, capture or resume) and a zoom (?zoom=1.25). Starting
 * a capture from the popup moves the tab on to a run that has just begun (start to started, resume to
 * resumed).
 * The chats named here are the made-up ones of scripts/store/harness.ts.
 */
(() => {
  const params = new URLSearchParams(location.search);
  const zoom = Number(params.get('zoom'));
  if (zoom > 0) document.documentElement.style.zoom = String(zoom);

  // Dates and numbers in British English whatever the computer's region (?locale= changes it):
  // the pages format with the browser's default locale.
  const locale = params.get('locale') ?? 'en-GB';
  const withLocale = (method) => function (locales, ...rest) { return method.call(this, locales ?? locale, ...rest); };
  Number.prototype.toLocaleString = withLocale(Number.prototype.toLocaleString);
  for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) Date.prototype[name] = withLocale(Date.prototype[name]);
  String.prototype.localeCompare = (() => {
    const compare = String.prototype.localeCompare;
    return function (other, locales, options) { return compare.call(this, other, locales ?? locale, options); };
  })();
  Object.defineProperty(Navigator.prototype, 'language', { get: () => locale });
  Object.defineProperty(Navigator.prototype, 'languages', { get: () => [locale] });
  for (const name of ['DateTimeFormat', 'NumberFormat', 'RelativeTimeFormat', 'PluralRules', 'ListFormat', 'Collator']) {
    Intl[name] = new Proxy(Intl[name], {
      construct: (target, [locales, options]) => new target(locales ?? locale, options),
      apply: (target, thisArg, [locales, options]) => target.call(thisArg, locales ?? locale, options),
    });
  }

  // The pages' clock starts on a fixed day (?now= changes it), so "yesterday" and "20 hours ago"
  // read the same whenever the images are made. It runs on from there.
  const RealDate = Date;
  const shift = RealDate.parse(params.get('now') ?? '2026-12-12T16:30:00Z') - RealDate.now();
  window.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length > 0 ? args : [target.now() + shift], newTarget),
    apply: () => new RealDate(RealDate.now() + shift).toString(),
    get: (target, key) => (key === 'now' ? () => target.now() + shift : Reflect.get(target, key)),
  });

  const chat = (id, title, type) => ({
    conversationKey: `teams:19:${id}@thread.v2`,
    threadId: `19:${id}@thread.v2`,
    title,
    type,
    keySource: 'dom',
    typeSource: 'thread-id',
  });
  const stores = chat('store-operations-a8f2', 'Store operations', 'group');
  const alpha = chat('project-alpha-9b27', 'Project Alpha', 'group');
  const full = { images: true, attachments: true, replies: true, reactions: true, systemMessages: true, editHistory: true };

  const counters = (values) => ({
    passes: 0, uniqueSeen: 0, inserted: 0, updated: 0, unchanged: 0, reobserved: 0, seekPasses: 0,
    gapsDetected: 0, gapsUnrecovered: 0, oldestSortKey: null, newestSortKey: null, imagesSaved: 0, imagesFailed: 0,
    ...values,
  });

  const running = (conversation, session, progress) => ({
    state: 'running',
    conversation,
    conversationError: null,
    visibleMessages: null,
    evidence: null,
    session: { sessionId: 'store-live', mode: 'full', rescan: false, captureFrom: null, save: { format: 'pdf', content: full }, conversation, ...session },
    progress: {
      phase: 'running',
      counters: counters({}),
      lastPassMessages: 9,
      inCoveredRange: false,
      waitingForOlder: false,
      fillingGap: false,
      stepRatio: 0.8,
      oldestReached: null,
      newestReached: null,
      warnings: [],
      ...progress,
    },
    lastResult: null,
  });

  const scenes = {
    // A chat not archived yet, before a capture.
    start: () => ({ state: 'idle', conversation: stores, conversationError: null, visibleMessages: 34, evidence: null, session: null, progress: null, lastResult: null }),
    // A capture of Store operations, begun a moment ago.
    started: () => running(stores, { startedAt: new Date(Date.now() - 1000).toISOString() }, {}),
    // Project Alpha's interrupted run, resumed 9 minutes ago: it has passed the 2,486 messages archived
    // since 19 Aug 2025 and is in the gap, with 184 of its messages captured so far.
    resuming: () =>
      running(alpha, { startedAt: new Date(Date.now() - (9 * 60 + 5) * 1000).toISOString(), resumeOf: 'store-alpha-run' }, {
        counters: counters({ passes: 412, uniqueSeen: 2670, inserted: 184, unchanged: 2486, gapsDetected: 2, imagesSaved: 21 }),
        oldestReached: new Date(2025, 6, 24, 15, 40).toISOString(),
        newestReached: new Date(2026, 11, 11, 17, 52).toISOString(),
      }),
    // Project Alpha's interrupted run, resumed a moment ago.
    resumed: () => running(alpha, { startedAt: new Date(Date.now() - 2000).toISOString() }, {}),
    // A capture of the full history 18 minutes in, at about 66 messages a minute (a scroll step
    // every 5 seconds or so, waits for Teams included): a modest chat, not a speed claim.
    capture: () => ({
      state: 'running',
      conversation: stores,
      conversationError: null,
      visibleMessages: null,
      evidence: null,
      session: {
        sessionId: 'store-live',
        mode: 'full',
        rescan: false,
        captureFrom: null,
        save: { format: 'pdf', content: full },
        startedAt: new Date(Date.now() - (18 * 60 + 4) * 1000).toISOString(),
        conversation: stores,
      },
      progress: {
        phase: 'running',
        counters: counters({ passes: 221, uniqueSeen: 1186, inserted: 1186, gapsDetected: 2, imagesSaved: 174 }),
        lastPassMessages: 9,
        inCoveredRange: false,
        waitingForOlder: false,
        fillingGap: false,
        stepRatio: 0.8,
        oldestReached: new Date(2026, 1, 3, 10, 22).toISOString(),
        newestReached: new Date(2026, 11, 12, 9, 40).toISOString(),
        warnings: [],
      },
      lastResult: null,
    }),
    resume: () => ({
      state: 'idle',
      conversation: alpha,
      conversationError: null,
      visibleMessages: 34,
      evidence: null,
      session: null,
      progress: null,
      lastResult: null,
    }),
  };
  let current = params.get('scene') in scenes ? params.get('scene') : 'resume';

  const local = {};
  const pick = (keys) => {
    if (keys === null || keys === undefined) return { ...local };
    const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    const out = {};
    for (const key of list) if (key in local) out[key] = local[key];
    return out;
  };
  const listener = { addListener() {}, removeListener() {} };

  window.chrome = {
    runtime: {
      id: 'store-screenshots',
      getURL: (path) => new URL(path, `${location.origin}/`).href,
      getManifest: () => ({ name: 'Teams Chat Scraper', version: params.get('version') ?? '1.12.0' }),
      openOptionsPage: async () => undefined,
      sendMessage: async () => ({ ok: false, error: 'Not available in a screenshot.' }),
      onMessage: listener,
      lastError: undefined,
    },
    storage: {
      local: {
        get: async (keys) => pick(keys),
        set: async (values) => void Object.assign(local, values),
        remove: async () => undefined,
      },
      // The Teams tab (7, below) is kept drawn: the popup says the run goes on in other tabs.
      session: { get: async () => ({ 'heldTabs.v1': [7] }) },
      onChanged: listener,
    },
    tabs: {
      query: async () => [{ id: 7, windowId: 1, active: true, url: 'https://teams.microsoft.com/v2/' }],
      sendMessage: async (_tabId, command) => {
        if (command?.type === 'content/status') return { ok: true, data: scenes[current]() };
        if (command?.type === 'content/start' && (current === 'start' || current === 'resume')) {
          current = current === 'start' ? 'started' : 'resumed';
          return { ok: true, data: { accepted: true } };
        }
        return { ok: true, data: { accepted: false } };
      },
      create: async () => ({ id: 8 }),
      onActivated: listener,
      onUpdated: listener,
    },
    scripting: { executeScript: async () => [] },
    sidePanel: { open: async () => undefined },
  };
})();
