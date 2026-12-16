/**
 * Background service worker: the single writer of the archive database.
 * Content scripts cannot use the extension's IndexedDB directly (they run in the page origin),
 * so every captured batch is sent here.
 */
import { saveTargetHash } from '../export/options';
import { isHolderEnded, type HolderCommand, type HolderReply } from '../offscreen/messages';
import { newId } from '../shared/ids';
import { HELD_TABS_KEY, isBackgroundRequest, STALE_SESSION_MS, TEAMS_URL_PATTERN, type Response } from '../shared/protocol';
import { normalizeSettings, SETTINGS_STORAGE_KEY } from '../shared/settings';
import { ArchiveRepository } from '../storage/repository';
import { createTabHolder } from './held-tabs';
import { handleBackgroundRequest, syncHeldTabs, syncKeepAwake, type RouterDeps } from './router';

/** While the computer is kept awake, this alarm checks every minute that a capture still runs. */
const KEEP_AWAKE_ALARM = 'keep-awake-check';

let repositoryPromise: Promise<ArchiveRepository> | null = null;

function getRepository(): Promise<ArchiveRepository> {
  if (!repositoryPromise) {
    repositoryPromise = ArchiveRepository.open().catch((error: unknown) => {
      repositoryPromise = null;
      throw error;
    });
  }
  return repositoryPromise;
}

/** The offscreen page that holds the captured tabs; it is open only while it holds one. */
const HOLDER_PAGE = 'offscreen.html';

async function holderOpen(): Promise<boolean> {
  return (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] })).length > 0;
}

async function askHolder(command: HolderCommand): Promise<number[]> {
  const reply = (await chrome.runtime.sendMessage(command)) as HolderReply | undefined;
  if (!reply?.ok) throw new Error(reply?.error ?? 'No response from the offscreen page');
  return reply.tabs;
}

const holdTabs = createTabHolder({
  allowed: async () => {
    const stored = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    return normalizeSettings(stored[SETTINGS_STORAGE_KEY]).captureInBackground && (await chrome.permissions.contains({ permissions: ['tabCapture'] }));
  },
  held: async () => ((await holderOpen()) ? askHolder({ target: 'offscreen', type: 'list' }) : []),
  hold: async (tabId) => {
    // First the capture, which Edge may refuse: the page is only opened for one it allows.
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    if (!(await holderOpen())) {
      await chrome.offscreen.createDocument({
        url: HOLDER_PAGE,
        reasons: ['USER_MEDIA' as chrome.offscreen.Reason],
        justification: 'Keeps the Teams tab drawn while it is hidden, so a running capture goes on. The picture is not read.',
      });
    }
    await askHolder({ target: 'offscreen', type: 'hold', tabId, streamId });
  },
  release: async (tabId) => void (await askHolder({ target: 'offscreen', type: 'release', tabId })),
  changed: async (tabs) => {
    if (tabs.length === 0 && (await holderOpen())) await chrome.offscreen.closeDocument();
    await chrome.storage.session.set({ [HELD_TABS_KEY]: tabs });
  },
});

const deps: RouterDeps = {
  getRepository,
  now: () => new Date(),
  newId,
  staleSessionMs: STALE_SESSION_MS,
  openSaveTab: async (sessionId, openerTabId) => {
    await chrome.tabs.create({
      url: chrome.runtime.getURL(`save.html${saveTargetHash({ kind: 'session', sessionId })}`),
      ...(openerTabId === null ? {} : { openerTabId }),
    });
  },
  // 'display' keeps the screen on too: with the screen off, Edge treats the Teams tab as hidden,
  // and the run pauses until it is shown again.
  keepAwake: (awake) => {
    if (awake) {
      chrome.power.requestKeepAwake('display');
      // Recreated with every heartbeat, so it only fires once heartbeats stop (a reloaded tab).
      void chrome.alarms.create(KEEP_AWAKE_ALARM, { periodInMinutes: 1 });
    } else {
      chrome.power.releaseKeepAwake();
      void chrome.alarms.clear(KEEP_AWAKE_ALARM);
    }
  },
  holdTabs: (tabIds) => void holdTabs(tabIds),
};

function isTrustedSender(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id) return false;
  if (sender.tab) return TEAMS_URL_PATTERN.test(sender.url ?? sender.tab.url ?? '');
  return (sender.url ?? '').startsWith(`chrome-extension://${chrome.runtime.id}/`) || (sender.url ?? '').startsWith(`extension://${chrome.runtime.id}/`);
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse: (response: Response<unknown>) => void) => {
  // Edge ended a capture: the popup is told, and the next heartbeat tries again.
  if (isHolderEnded(message) && sender.id === chrome.runtime.id && !sender.tab) {
    void chrome.storage.session.set({ [HELD_TABS_KEY]: message.tabs });
    return false;
  }
  if (!isBackgroundRequest(message)) return false;
  if (!isTrustedSender(sender)) {
    sendResponse({ ok: false, error: 'Request rejected: untrusted sender' });
    return false;
  }
  handleBackgroundRequest(message, { tabId: sender.tab?.id ?? null }, deps).then(
    (data) => sendResponse({ ok: true, data }),
    (error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }),
  );
  return true; // keep the channel open for the async response
});

function markStale(): void {
  getRepository()
    .then(async (repository) => {
      await repository.markStaleSessions(Date.now(), STALE_SESSION_MS);
      await syncKeepAwake(repository, deps, Date.now());
      await syncHeldTabs(repository, deps, Date.now());
    })
    .catch((error: unknown) => console.warn('[teams-chat-extractor] could not check stale sessions', error));
}

function removeStandIns(): void {
  getRepository()
    .then((repository) => repository.removeStandIns())
    .catch((error: unknown) => console.warn('[teams-chat-extractor] could not remove the stand-ins saved as pictures', error));
}

chrome.tabs.onRemoved.addListener((tabId) => {
  getRepository()
    .then(async (repository) => {
      await repository.markStaleSessions(Date.now(), 0, tabId);
      await syncKeepAwake(repository, deps, Date.now());
      await syncHeldTabs(repository, deps, Date.now());
    })
    .catch((error: unknown) => console.warn('[teams-chat-extractor] could not close sessions of a removed tab', error));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEP_AWAKE_ALARM) markStale();
});

for (const started of [chrome.runtime.onStartup, chrome.runtime.onInstalled]) {
  started.addListener(() => {
    markStale();
    removeStandIns();
  });
}
