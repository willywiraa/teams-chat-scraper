/** The background is told which tabs have a capture: from its start to its end, also while it is paused. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleBackgroundRequest, syncHeldTabs, type RouterDeps } from '../../src/background/router';
import type { BackgroundRequest, SessionBeginResponse } from '../../src/shared/protocol';
import { emptyCounters } from '../../src/shared/types';
import type { ArchiveRepository } from '../../src/storage/repository';
import { openTestRepository } from '../helpers/fixtures';
import { CK, CONVERSATION } from '../helpers/messages';

let repository: ArchiveRepository;
let deps: RouterDeps;
let clock: number;
let wanted: number[][];
let ids = 0;

beforeEach(async () => {
  repository = await openTestRepository();
  clock = Date.parse('2024-01-15T12:00:00.000Z');
  wanted = [];
  deps = {
    getRepository: async () => repository,
    now: () => new Date(clock),
    newId: () => `held-${++ids}`,
    staleSessionMs: 90_000,
    holdTabs: (tabIds) => void wanted.push(tabIds),
  };
});

afterEach(() => repository.close());

const send = <T>(request: BackgroundRequest): Promise<T> => handleBackgroundRequest(JSON.parse(JSON.stringify(request)), { tabId: 3 }, deps) as Promise<T>;
const begin = async () =>
  (await send<SessionBeginResponse>({ type: 'session/begin', conversation: CONVERSATION, mode: 'full', rescan: false, resumeOf: null, rangeStart: null, save: null })).sessionId;

describe('keeping a capture going in the background', () => {
  it('asks for its tab from the start of a run to its end, also while it is paused', async () => {
    const sessionId = await begin();
    await send({ type: 'session/heartbeat', sessionId, status: 'paused', counters: emptyCounters() });
    await send({ type: 'session/end', sessionId, conversationKey: CK, status: 'completed', stopReason: 'reached-top', error: null, counters: emptyCounters(), segments: [], warnings: [] });
    expect(wanted).toEqual([[3], [3], []]);
  });

  it('lets the tab go once its run has gone quiet (its tab reloaded)', async () => {
    await begin();
    clock += 2 * 60_000;
    await syncHeldTabs(repository, deps, clock);
    expect(wanted.at(-1)).toEqual([]);
  });

  it('never fails a request', async () => {
    deps.holdTabs = () => {
      throw new Error('No capture API');
    };
    const sessionId = await begin();
    expect(await repository.getSession(sessionId)).toMatchObject({ status: 'running' });
  });
});
