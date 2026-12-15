/** Which Teams tabs are kept drawn while another tab is in front. */
import { beforeEach, describe, expect, it } from 'vitest';
import { createTabHolder, type TabHolderDeps } from '../../src/background/held-tabs';

let held: Set<number>;
let allowed: boolean;
let refused: Set<number>;
let calls: string[];
let deps: TabHolderDeps;

beforeEach(() => {
  held = new Set();
  allowed = true;
  refused = new Set();
  calls = [];
  deps = {
    allowed: async () => allowed,
    held: async () => [...held],
    hold: async (tabId) => {
      calls.push(`hold ${tabId}`);
      if (refused.has(tabId)) throw new Error('Extension has not been invoked for the current page');
      held.add(tabId);
    },
    release: async (tabId) => {
      calls.push(`release ${tabId}`);
      held.delete(tabId);
    },
    changed: async (tabIds) => void calls.push(`changed [${tabIds.join(',')}]`),
  };
});

describe('holding the tabs with a capture', () => {
  it('holds a tab once and lets it go when its capture ends', async () => {
    const hold = createTabHolder(deps);
    await hold([3]);
    await hold([3]);
    await hold([]);
    expect(calls).toEqual(['hold 3', 'changed [3]', 'changed [3]', 'release 3', 'changed []']);
  });

  it('does nothing when it is off, and lets go when it is turned off during a run', async () => {
    const hold = createTabHolder(deps);
    allowed = false;
    await hold([3]);
    expect(calls).toEqual([]);
    allowed = true;
    await hold([3]);
    allowed = false;
    await hold([3]);
    expect([...held]).toEqual([]);
  });

  it('tries a refused tab again, and still holds the others', async () => {
    const hold = createTabHolder(deps);
    refused.add(3);
    await hold([3, 4]);
    expect([...held]).toEqual([4]);
    refused.clear();
    await hold([3, 4]);
    expect([...held].sort()).toEqual([3, 4]);
  });

  it('works off one call at a time and ends with the latest', async () => {
    const hold = createTabHolder(deps);
    await Promise.all([hold([3]), hold([3, 4]), hold([4])]);
    expect([...held]).toEqual([4]);
  });

  it('never rejects, and goes on after a failure', async () => {
    const hold = createTabHolder(deps);
    const working = deps.held;
    deps.held = async () => {
      throw new Error('No offscreen page');
    };
    await expect(hold([3])).resolves.toBeUndefined();
    deps.held = working;
    await hold([3]);
    expect([...held]).toEqual([3]);
  });
});
