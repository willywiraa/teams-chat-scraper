/**
 * Keeps the Teams tabs with a capture drawn while another tab is in front of them.
 *
 * Edge does not draw a hidden tab: it gets no frames, no scroll events and no intersection
 * events, so Teams never learns that its list was scrolled and loads nothing. A tab that is being
 * captured (chrome.tabCapture) is drawn as if it were shown, and reports itself as visible, so the
 * engine needs to know nothing of this. When a tab cannot be held, the engine pauses while it is
 * hidden, as it does without this.
 */
export interface TabHolderDeps {
  /** The user turned it on, and granted the permission it needs. */
  allowed: () => Promise<boolean>;
  /** The tabs held now. */
  held: () => Promise<number[]>;
  hold: (tabId: number) => Promise<void>;
  release: (tabId: number) => Promise<void>;
  /** Called after every change with the tabs held, and with none when the last one is let go. */
  changed: (tabIds: number[]) => Promise<void>;
}

/**
 * Returns a function that takes the tabs that should be held. Calls are worked off one at a time,
 * and only the latest of those waiting counts. The promise settles once the call is dealt with and
 * never rejects: holding a tab only helps a run along.
 */
export function createTabHolder(deps: TabHolderDeps): (tabIds: number[]) => Promise<void> {
  let wanted: number[] = [];
  let queue: Promise<void> = Promise.resolve();
  let waiting = false;

  const apply = async () => {
    waiting = false;
    const target = wanted.length > 0 && (await deps.allowed()) ? wanted : [];
    const before = await deps.held();
    if (target.length === 0 && before.length === 0) return;
    for (const tabId of before) if (!target.includes(tabId)) await deps.release(tabId);
    for (const tabId of target) {
      if (before.includes(tabId)) continue;
      // Refused until the user has clicked the extension's button on that tab: tried again at the next heartbeat.
      await deps.hold(tabId).catch(() => undefined);
    }
    await deps.changed(await deps.held());
  };

  return (tabIds) => {
    wanted = [...new Set(tabIds)];
    if (!waiting) {
      waiting = true;
      queue = queue.then(apply).catch(() => undefined);
    }
    return queue;
  };
}
