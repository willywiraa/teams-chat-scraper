/**
 * What the archive page and the popup show, worked out without a page: routes, the conversation
 * list's search, filter and sorting, summary lines, the archive's totals, the message view and
 * its pages; the backup line; the scrolling speed presets; the theme choice; the popup's line on
 * what it captures, its run progress, how a run ended and what it left missing; the save form's
 * formats, lines, summary and fixed content; and repeated clicks.
 */
import { describe, expect, it, vi } from 'vitest';
import { FULL_CONTENT, SAVE_FORMATS, type SaveChoices } from '../../src/export/options';
import { timeFormat } from '../../src/export/render';
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  SETTING_LIMITS,
  settingsForStorage,
  SPEED_KEYS,
  SPEED_PRESETS,
  speedOf,
  withSpeed,
  type ScrollSpeed,
} from '../../src/shared/settings';
import type { ConversationRecord, SessionStatus, StopReason } from '../../src/shared/types';
import { guarded, type AppContext } from '../../src/ui/archive/context';
import { countOf, formatDate, formatDateTime, formatMoment, formatNumber } from '../../src/ui/common';
import { parseLastBackup } from '../../src/ui/last-backup';
import { parseLastSave } from '../../src/ui/last-save';
import { CONTENT_FIELDS, fileNoun, FORMAT_NAMES, formatLine, includeSummary, SAVE_CHOICES_KEY, SaveForm } from '../../src/ui/save-form';
import { applyTheme, nextTheme, normalizeTheme, readTheme, saveTheme, THEME_STORAGE_KEY, themeLabel } from '../../src/ui/theme';
import {
  archiveLine,
  archiveTotals,
  archivedPeriod,
  backupLine,
  capturedText,
  captureLine,
  conversationDetails,
  earlierPage,
  filterConversations,
  historyLabel,
  historyLine,
  messageView,
  missingHistory,
  parseRoute,
  pictureBox,
  reachShare,
  routeHash,
  runOutcome,
  timeline,
  type Route,
} from '../../src/ui/view-models';
import { memoryReader } from '../helpers/export';
import { at, exportFixture, FIXTURE_NOW } from '../helpers/export-fixture';


function record(overrides: Partial<ConversationRecord> = {}): ConversationRecord {
  const key = overrides.conversationKey ?? 'teams:19:alpha@thread.v2';
  return {
    conversationKey: key,
    threadId: null,
    title: 'Project Alpha',
    type: 'group',
    keySource: 'dom',
    typeSource: 'thread-id',
    participants: [],
    messageCount: 10,
    oldestSortKey: at(1, 9, 0),
    newestSortKey: at(20, 9, 0),
    coverage: [{ oldest: at(1, 9, 0), newest: at(20, 9, 0), reachedBeginning: true }],
    firstExtractedAt: '2024-01-20T10:00:00.000Z',
    lastExtractedAt: '2024-01-20T10:00:00.000Z',
    lastSessionId: 's1',
    schemaVersion: 3,
    aliases: [],
    mergedFrom: [],
    mergedInto: null,
    titleHistory: [],
    displayName: null,
    lastUpdate: null,
    ...overrides,
  };
}

// ------------------------------------------------------------------ routes

describe('routes of the archive page', () => {
  it('round-trip through the address', () => {
    const routes: Route[] = [
      { view: 'home', section: 'conversations' },
      { view: 'home', section: 'backup' },
      { view: 'home', section: 'settings' },
      { view: 'home', section: 'advanced' },
      { view: 'conversation', key: 'teams:19:abc@thread.v2' },
      { view: 'conversation', key: 'title:design review/2 #1' },
    ];
    for (const route of routes) expect(parseRoute(routeHash(route))).toEqual(route);
    expect(routeHash({ view: 'conversation', key: 'title:a/b' })).toBe('#conversation/title%3Aa%2Fb');
    expect(routeHash({ view: 'home', section: null })).toBe('#conversations');
    expect(routeHash({ view: 'home', section: 'advanced' })).toBe('#settings/advanced');
  });

  it('show the page for an empty or unknown address, and the list for a conversation without key', () => {
    expect(parseRoute('')).toEqual({ view: 'home', section: null });
    expect(parseRoute('#')).toEqual({ view: 'home', section: null });
    expect(parseRoute('#nonsense')).toEqual({ view: 'home', section: null });
    expect(parseRoute('#conversation/')).toEqual({ view: 'home', section: 'conversations' });
    expect(parseRoute('#conversation/%E0%A4%A')).toEqual({ view: 'home', section: 'conversations' });
  });

  it('lead the addresses of the earlier sections to their place on the page', () => {
    expect(parseRoute('#overview')).toEqual({ view: 'home', section: 'backup' });
    expect(parseRoute('#export')).toEqual({ view: 'home', section: 'backup' });
    expect(parseRoute('#export/title%3Aa%2Fb')).toEqual({ view: 'conversation', key: 'title:a/b' });
    expect(parseRoute('#export/%E0%A4%A')).toEqual({ view: 'home', section: 'backup' });
    expect(parseRoute('#settings/storage')).toEqual({ view: 'home', section: 'settings' });
    expect(parseRoute('#settings/troubleshooting/42')).toEqual({ view: 'home', section: 'settings' });
    expect(parseRoute('#settings/advanced')).toEqual({ view: 'home', section: 'advanced' });
  });
});

describe('conversation list', () => {
  const alpha = record({ conversationKey: 'teams:19:alpha', title: 'Project Alpha', messageCount: 50, lastExtractedAt: '2024-01-10T00:00:00.000Z' });
  const design = record({
    conversationKey: 'title:design review',
    title: 'Design review',
    type: 'meeting',
    messageCount: 5,
    lastExtractedAt: '2024-01-01T00:00:00.000Z',
    lastUpdate: { sessionId: 's2', mode: 'incremental', at: '2024-01-15T00:00:00.000Z', newestSortKey: at(15, 0, 0) },
    titleHistory: [{ title: 'UX sync', firstSeenAt: '2023-12-01T00:00:00.000Z', lastSeenAt: '2023-12-20T00:00:00.000Z' }],
  });
  const bob = record({ conversationKey: 'teams:19:bob', title: 'Bob Brown', type: 'one-on-one', displayName: 'Bob (old team)', messageCount: 50, lastExtractedAt: '2024-01-05T00:00:00.000Z', aliases: ['title:bob brown'] });
  const all = [alpha, design, bob];

  it('finds a chat by any word of its names, earlier titles, keys and other names', () => {
    const keys = (query: string) => filterConversations(all, { query }).map((r) => r.conversationKey);
    expect(keys('alpha')).toEqual(['teams:19:alpha']);
    expect(keys('ux')).toEqual(['title:design review']);
    expect(keys('OLD  team')).toEqual(['teams:19:bob']);
    expect(keys('title:bob')).toEqual(['teams:19:bob']);
    expect(keys('review sync')).toEqual(['title:design review']);
    expect(keys('review alpha')).toEqual([]);
    expect(keys('   ')).toHaveLength(3);
  });

  it('filters by type', () => {
    expect(filterConversations(all, { type: 'meeting' })).toEqual([design]);
    expect(filterConversations(all, { type: 'channel' })).toEqual([]);
    expect(filterConversations(all, { type: 'all' })).toHaveLength(3);
  });

  it('sorts by the last activity (an update counts), by name, or by size with the name breaking ties', () => {
    expect(filterConversations(all, { sort: 'recent' })).toEqual([design, alpha, bob]);
    expect(filterConversations(all, { sort: 'name' })).toEqual([bob, design, alpha]);
    expect(filterConversations(all, { sort: 'messages' })).toEqual([bob, alpha, design]);
  });

  it('does not reorder the records it was given', () => {
    const given = [...all];
    filterConversations(given, { sort: 'name' });
    expect(given).toEqual(all);
  });

  it('tells what else a chat was called', () => {
    expect(conversationDetails(design)).toBe('Earlier: UX sync');
    expect(conversationDetails(bob)).toBe('In Teams: Bob Brown');
    expect(conversationDetails(alpha)).toBe('');
    expect(conversationDetails(record({ mergedInto: 'teams:19:other' }))).toBe('Being merged into another conversation');
  });
});

// ----------------------------------------------------------- summary lines

describe('summary lines', () => {
  const now = Date.parse('2024-01-23T10:00:00.000Z');

  it('say how much is archived, how far back, and when it was updated, on one line', () => {
    const complete = record({ messageCount: 1234, lastUpdate: { sessionId: 's', mode: 'incremental', at: '2024-01-20T10:00:00.000Z', newestSortKey: at(20, 9, 0) } });
    expect(historyLine(complete, now)).toBe(`${formatNumber(1234)} messages · complete back to ${formatDate(at(1, 9, 0))} · updated 3 days ago`);
    expect(historyLabel(complete)).toBe('Complete');
  });

  it('give the period of a history not back to the start, and the last run when nothing brought it up to date', () => {
    const partial = record({ messageCount: 1, coverage: [{ oldest: at(10, 9, 0), newest: at(20, 9, 0), reachedBeginning: false }], oldestSortKey: at(10, 9, 0) });
    const period = `${formatDate(at(10, 9, 0))} – ${formatDate(at(20, 9, 0))}`;
    expect(archivedPeriod(partial)).toBe(period);
    expect(historyLine(partial, now)).toBe(`1 message · ${period}, not back to the start · last run 3 days ago`);
    expect(historyLabel(partial)).toBe('Not back to the start');
  });

  it('name the gap of a history that goes back to the beginning with a stretch missing', () => {
    // A run marked the beginning too early (at 10th), and a later one captured 1st to 3rd.
    const gapped = record({
      messageCount: 30,
      coverage: [
        { oldest: at(1, 9, 0), newest: at(3, 9, 0), reachedBeginning: true },
        { oldest: at(10, 9, 0), newest: at(20, 9, 0), reachedBeginning: true },
      ],
    });
    expect(historyLabel(gapped)).toBe('Has gaps');
    expect(historyLine(gapped, now)).toBe(`30 messages · ${formatDate(at(1, 9, 0))} – ${formatDate(at(20, 9, 0))}, with a gap from ${formatDate(at(3, 9, 0))} to ${formatDate(at(10, 9, 0))} · last run 3 days ago`);
    const twice = record({
      messageCount: 30,
      coverage: [
        { oldest: at(1, 9, 0), newest: at(3, 9, 0), reachedBeginning: true },
        { oldest: at(5, 9, 0), newest: at(7, 9, 0), reachedBeginning: false },
        { oldest: at(10, 9, 0), newest: at(20, 9, 0), reachedBeginning: false },
      ],
    });
    expect(historyLine(twice, now)).toContain(', with 2 gaps ·');
    // Not back to the start, and a stretch missing as well: both are said.
    const unmarked = record({
      messageCount: 30,
      coverage: [
        { oldest: at(1, 9, 0), newest: at(3, 9, 0), reachedBeginning: false },
        { oldest: at(10, 9, 0), newest: at(20, 9, 0), reachedBeginning: false },
      ],
    });
    expect(historyLabel(unmarked)).toBe('Not back to the start');
    expect(historyLine(unmarked, now)).toContain(`, not back to the start, with a gap from ${formatDate(at(3, 9, 0))} to ${formatDate(at(10, 9, 0))} ·`);
  });

  it('use the same words in the list and the summary line when no capture covered a stretch', () => {
    const unchecked = record({ messageCount: 2, coverage: [] });
    expect(historyLabel(unchecked)).toBe('Not checked');
    expect(historyLine(unchecked, now)).toBe(`2 messages · ${formatDate(at(1, 9, 0))} – ${formatDate(at(20, 9, 0))}, history not checked · last run 3 days ago`);
    expect(archivedPeriod(record({ oldestSortKey: null, newestSortKey: null }))).toBe('');
    expect(archivedPeriod(record({ oldestSortKey: at(5, 9, 0), newestSortKey: at(5, 10, 0) }))).toBe(formatDate(at(5, 9, 0)));
  });

  it('say "Not archived yet" for a chat without messages', () => {
    expect(historyLine(null, now)).toBe('Not archived yet');
    expect(historyLine(record({ messageCount: 0, oldestSortKey: null, newestSortKey: null, coverage: [] }), now)).toBe('Not archived yet');
  });

  it('add up the archive’s totals', () => {
    const partial = record({ coverage: [{ oldest: at(10, 9, 0), newest: at(20, 9, 0), reachedBeginning: false }] });
    const empty = record({ messageCount: 0, oldestSortKey: null, newestSortKey: null, coverage: [] });
    expect(archiveTotals([record(), partial, empty], [3, 0])).toEqual({ conversations: 3, messages: 20, images: 3, complete: 1, partial: 1 });
    expect(archiveTotals([], [])).toEqual({ conversations: 0, messages: 0, images: 0, complete: 0, partial: 0 });
  });
});

// ------------------------------------------------------------ message view

describe('message view', () => {
  const time = timeFormat('UTC', 'en-GB');

  it('puts a day heading before the first message of each day', async () => {
    const { messages } = await exportFixture();
    const items = timeline(messages, time);
    expect(items.map((item) => item.kind)).toEqual(['day', 'message', 'message', 'message', 'message', 'day', 'message']);
    const days = items.filter((item) => item.kind === 'day').map((item) => (item.kind === 'day' ? item.label : ''));
    expect(new Set(days).size).toBe(2);
    expect(days[0]).toMatch(/15/);
    expect(days[1]).toMatch(/16/);
  });

  it('shows replies, pictures in place, other attachments, edits and earlier versions', async () => {
    const { messages, photoId } = await exportFixture();
    const items = timeline(messages, time);
    const views = items.flatMap((item) => (item.kind === 'message' ? [item.message] : []));
    const [first, joined, edited, formula, nextDay] = views;
    expect(first?.sender).toBe('Alice Andersen');
    expect(first?.text).toContain('<b>the</b>');
    expect(joined?.system).toBe(true);
    expect(edited).toMatchObject({
      sender: 'Bob Brown',
      edited: true,
      deleted: false,
      // The reply only named its target by key: the target is among the messages.
      reply: { who: 'Alice Andersen', text: '# Agenda' },
      pictures: [{ imageId: photoId, name: 'image' }],
      attachments: [
        { label: 'File', name: 'agenda_v2.docx', href: 'https://example.invalid/agenda_v2.docx' },
        // Not a web link, so not a link.
        { label: 'Picture not saved', name: 'lost.png', href: null },
      ],
      history: [{ replaced: time.dateTime('2024-01-15T09:12:00.000Z'), text: 'Looks fine' }],
      reactions: '👍 2 · 🎉 1 (yours: 👍)',
    });
    expect(first?.reactions).toBe('');
    expect(formula?.pictures).toHaveLength(2);
    expect(formula?.attachments).toEqual([]);
    expect(nextDay).toMatchObject({ self: true, sender: 'Me' });
    expect(edited?.time).toMatch(/09:10/);
  });

  it('shows the sender once for a run of their messages within five minutes', async () => {
    const { messages } = await exportFixture();
    const alice = messages[0]!;
    const copy = (key: string, timestamp: string, name = 'Alice Andersen') => ({ ...alice, key, timestamp, sender: { ...alice.sender, name } });
    const run = [
      copy('a1', '2024-01-15T09:00:00.000Z'),
      copy('a2', '2024-01-15T09:04:00.000Z'),
      copy('a3', '2024-01-15T09:20:00.000Z'),
      copy('b1', '2024-01-15T09:21:00.000Z', 'Bob Brown'),
      copy('b2', '2024-01-15T09:22:00.000Z', 'Bob Brown'),
    ];
    const continued = timeline(run, time).flatMap((item) => (item.kind === 'message' ? [item.continued] : []));
    expect(continued).toEqual([false, true, false, false, true]);
    // A system message between two messages of one sender ends the run.
    const { messages: fixture } = await exportFixture();
    const items = timeline(fixture, time).flatMap((item) => (item.kind === 'message' ? [item] : []));
    expect(items.filter((item) => item.message.system).every((item) => !item.continued)).toBe(true);
  });

  it('names a reply target it cannot see vaguely', async () => {
    const { messages } = await exportFixture();
    expect(messageView(messages[2]!, time).reply).toEqual({ who: 'an earlier message', text: '' });
  });

  it('pages back through the keys, newest page first', () => {
    const keys = Array.from({ length: 450 }, (_, i) => `k${i}`);
    const newest = earlierPage(keys, keys.length, 200);
    expect(newest.from).toBe(250);
    expect(newest.keys).toEqual(keys.slice(250));
    const middle = earlierPage(keys, newest.from, 200);
    expect(middle).toEqual({ keys: keys.slice(50, 250), from: 50 });
    const oldest = earlierPage(keys, middle.from, 200);
    expect(oldest).toEqual({ keys: keys.slice(0, 50), from: 0 });
    expect(earlierPage(keys, 0, 200)).toEqual({ keys: [], from: 0 });
    expect(earlierPage([], 0, 200)).toEqual({ keys: [], from: 0 });
  });

  it('reserves each picture\'s space: its own size scaled to fit, or nothing when not recorded', () => {
    expect(pictureBox(1920, 1080)).toEqual({ width: 420, height: 236 });
    expect(pictureBox(600, 1200)).toEqual({ width: 160, height: 320 });
    expect(pictureBox(40, 30)).toEqual({ width: 40, height: 30 });
    expect(pictureBox(null, 300)).toBeNull();
    expect(pictureBox(0, 0)).toBeNull();
  });

  it('counts in the singular for one', () => {
    expect(countOf(1, 'message')).toBe('1 message');
    expect(countOf(0, 'message')).toBe('0 messages');
    expect(countOf(1234, 'saved image')).toBe(`${formatNumber(1234)} saved images`);
  });
});

// ------------------------------------------------------------------ backup

describe('last full backup', () => {
  const now = Date.parse('2026-11-22T12:00:00Z');

  it('says when there is nothing to back up, or no backup yet', () => {
    expect(backupLine(null, 0, now)).toBe('Nothing to back up yet.');
    expect(backupLine(null, 2, now)).toBe('No full backup has been made from this browser profile yet.');
  });

  it('says how long ago the last one was made and what it held', () => {
    const at = '2026-11-19T12:00:00Z';
    const line = backupLine({ at, conversations: 1, messages: 452 }, 2, now);
    expect(line).toContain(`(${formatDateTime(at)})`);
    expect(line).toMatch(/^Last full backup .+: 1 conversation, 452 messages\.$/);
    // Older than 30 days: the date, said once.
    const old = '2026-09-01T12:00:00Z';
    expect(backupLine({ at: old, conversations: 2, messages: 1 }, 2, now)).toBe(`Last full backup on ${formatDateTime(old)}: 2 conversations, 1 message.`);
  });

  it('reads only a well-formed stored record', () => {
    expect(parseLastBackup({ at: '2026-11-19T12:00:00Z', conversations: 2, messages: 452 })).toEqual({ at: '2026-11-19T12:00:00Z', conversations: 2, messages: 452 });
    expect(parseLastBackup(undefined)).toBeNull();
    expect(parseLastBackup({ at: 'yesterday', conversations: 2, messages: 452 })).toBeNull();
    expect(parseLastBackup({ at: '2026-11-19T12:00:00Z', conversations: -1, messages: 452 })).toBeNull();
    expect(parseLastBackup({ at: '2026-11-19T12:00:00Z', conversations: 2 })).toBeNull();
  });
});

// ----------------------------------------------------------- repeated clicks

describe('button actions', () => {
  it('ignore a click while the same action is still running, then run again', async () => {
    const notify = vi.fn();
    const app = { notify } as unknown as AppContext;
    let release: () => void = () => undefined;
    const action = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    const click = guarded(app, action);
    click();
    click();
    expect(action).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(() => {
      click();
      expect(action).toHaveBeenCalledTimes(2);
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it('show an action\'s error in the status line, and run again after it', async () => {
    const notify = vi.fn();
    const action = vi.fn(async () => {
      throw new Error('The archive could not be read');
    });
    const click = guarded({ notify } as unknown as AppContext, action);
    click();
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith('The archive could not be read', 'error'));
    await vi.waitFor(() => {
      click();
      expect(action).toHaveBeenCalledTimes(2);
    });
  });
});

// ----------------------------------------------------------- scroll speed

describe('scrolling speed presets', () => {
  it('describe the default settings as Normal', () => {
    expect(speedOf(DEFAULT_SETTINGS)).toBe('normal');
  });

  it('set every scrolling value, and are recognised again from the stored values', () => {
    for (const speed of Object.keys(SPEED_PRESETS) as ScrollSpeed[]) {
      const settings = withSpeed(DEFAULT_SETTINGS, speed);
      expect(speedOf(settings)).toBe(speed);
      // A preset survives being stored and read back.
      expect(speedOf(normalizeSettings(JSON.parse(JSON.stringify(settingsForStorage(settings)))))).toBe(speed);
      // Gentle is not an old default, so it survives even without the revision.
      expect(speedOf(normalizeSettings(JSON.parse(JSON.stringify(settings))))).toBe(speed);
      // Other settings are left alone.
      expect(settings.maxDurationMinutes).toBe(DEFAULT_SETTINGS.maxDurationMinutes);
    }
  });

  it('stay within the safety limits', () => {
    for (const values of Object.values(SPEED_PRESETS)) {
      for (const key of SPEED_KEYS) {
        const [min, max] = SETTING_LIMITS[key];
        expect(values[key], key).toBeGreaterThanOrEqual(min);
        expect(values[key], key).toBeLessThanOrEqual(max);
      }
      expect(values.scrollIntervalMs).toBeGreaterThanOrEqual(250);
    }
  });

  it('show Custom when one value differs from every preset', () => {
    expect(speedOf({ ...DEFAULT_SETTINGS, scrollIntervalMs: 700 })).toBe('custom');
    expect(speedOf({ ...withSpeed(DEFAULT_SETTINGS, 'fast'), settleTimeoutMs: 5001 })).toBe('custom');
  });

  it('keep "re-read by default" off unless it was turned on', () => {
    expect(normalizeSettings({}).rescanByDefault).toBe(false);
    expect(normalizeSettings({ rescanByDefault: 'yes' }).rescanByDefault).toBe(false);
    expect(normalizeSettings({ rescanByDefault: true }).rescanByDefault).toBe(true);
  });
});

// ------------------------------------------------------------------ theme

describe('theme', () => {
  function memoryStorage(): Storage {
    const values = new Map<string, string>();
    return {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key) => values.get(key) ?? null,
      key: (i) => [...values.keys()][i] ?? null,
      removeItem: (key) => void values.delete(key),
      setItem: (key, value) => void values.set(key, String(value)),
    };
  }

  it('follows the system unless Light or Dark was chosen', () => {
    expect(normalizeTheme(undefined)).toBe('system');
    expect(normalizeTheme('purple')).toBe('system');
    expect(normalizeTheme('dark')).toBe('dark');
    expect(readTheme(memoryStorage())).toBe('system');
    expect(readTheme({ getItem: () => { throw new Error('blocked'); } })).toBe('system');
  });

  it('is stored and applied to the page at once', () => {
    const storage = memoryStorage();
    saveTheme('dark', storage);
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(readTheme(storage)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    saveTheme('system', storage);
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('steps through Same as Windows, Light and Dark for the popup\'s theme button', () => {
    expect(nextTheme('system')).toBe('light');
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('system');
    expect(themeLabel('system')).toBe('Same as Windows');
    expect(themeLabel('dark')).toBe('Dark');
  });

  it('sets data-theme only for an explicit choice', () => {
    const root = document.createElement('html');
    applyTheme('light', root);
    expect(root.getAttribute('data-theme')).toBe('light');
    applyTheme('system', root);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });
});


// ------------------------------------------------------------ export panel

describe('run progress in the popup', () => {
  const start = '2026-11-23T12:00:00.000Z';
  const startMs = Date.parse(start);
  const DAY = 86_400_000;
  const back = (days: number) => new Date(startMs - days * DAY).toISOString();

  it('is the share of the way back to the start date that the run has reached', () => {
    expect(reachShare(start, startMs - 10 * DAY, back(4))).toBeCloseTo(0.4);
    expect(reachShare(start, startMs - 10 * DAY, null)).toBe(0);
    expect(reachShare(start, startMs - 10 * DAY, back(12))).toBe(1);
    expect(reachShare(start, startMs - 10 * DAY, back(-1))).toBe(0);
  });

  it('is unknown without a start date before the run started', () => {
    expect(reachShare(start, null, back(4))).toBeNull();
    expect(reachShare(start, undefined, back(4))).toBeNull();
    expect(reachShare(start, startMs, back(4))).toBeNull();
    expect(reachShare('not a date', startMs - DAY, back(4))).toBeNull();
  });
});

describe('what the popup says it captures', () => {
  const now = at(20, 12, 0);
  const updated = record({ newestSortKey: at(17, 9, 0), lastUpdate: { at: new Date(at(17, 12, 0)).toISOString(), newestSortKey: at(17, 9, 0), sessionId: 's', mode: 'incremental' } as never });
  const line = (...args: Parameters<typeof captureLine>) => captureLine(...args).replace(/\u00a0/g, ' ');

  it('says when the chat was last updated, for new messages', () => {
    expect(line('update', updated, { mode: 'incremental', rangeStart: null }, false, now)).toBe('Capture new messages since your last update (3 days ago).');
    expect(line('update', record({ newestSortKey: at(17, 9, 0), lastUpdate: null as never }), { mode: 'incremental', rangeStart: null }, false, now)).toBe(
      `Capture messages newer than the last archived one (${formatDate(at(17, 9, 0))}).`,
    );
  });

  it('speaks of archived messages only where the capture meets them', () => {
    expect(line('everything', null, { mode: 'full', rangeStart: null }, false, now)).toBe('Capture everything back to the beginning of the chat.');
    expect(line('everything', updated, { mode: 'full', rangeStart: null }, false, now)).toBe('Capture everything back to the beginning of the chat. Archived messages are passed quickly.');
    expect(line('everything', updated, { mode: 'full', rangeStart: null }, true, now)).toMatch(/Archived messages are checked again\.$/);
    const week = { mode: 'full' as const, rangeStart: at(13, 12, 0) };
    expect(line('last-7d', updated, week, false, now)).toBe(`Capture messages from ${formatMoment(week.rangeStart)} to now. Archived messages are passed quickly.`);
    const day = { mode: 'full' as const, rangeStart: at(19, 12, 0) };
    expect(line('last-24h', updated, day, false, now)).toBe(`Capture messages from ${formatMoment(day.rangeStart)} to now.`);
    expect(line('from-date', updated, null, false, now)).toBe('Choose the first day to capture.');
  });
});

describe('how a run ended', () => {
  const REASONS: StopReason[] = ['visible-complete', 'reached-top', 'history-complete', 'overlap-reached', 'range-reached', 'user-stop', 'max-steps', 'max-duration', 'no-progress', 'conversation-changed', 'container-lost', 'error', 'interrupted'];

  it('gives every end a short title, and a reason and a next step in whole sentences', () => {
    for (const status of ['completed', 'stopped', 'failed', 'interrupted'] as SessionStatus[]) {
      for (const reason of REASONS) {
        const outcome = runOutcome(status, reason);
        expect(outcome.title.length, reason).toBeLessThanOrEqual(25);
        for (const text of [outcome.reason, outcome.next]) if (text !== null) expect(text, reason).toMatch(/^[A-Z].*\.$/);
      }
    }
  });

  it('says it once: no reason after a stop by the user, no second advice to reload', () => {
    expect(runOutcome('stopped', 'user-stop')).toEqual({ title: 'You stopped the capture', reason: null, next: null });
    expect(runOutcome('failed', 'error', 'The extension was reloaded or updated. Reload this Teams tab to continue.').next).toBeNull();
    expect(runOutcome('failed', 'error', 'Disk full')).toEqual({ title: 'Capture failed', reason: 'Disk full.', next: 'Reload the Teams tab before you continue.' });
  });

  it('calls a closed tab an interruption, also in a run recorded as stopped or without a reason', () => {
    for (const outcome of [runOutcome('interrupted', 'interrupted'), runOutcome('interrupted', null), runOutcome('stopped', 'interrupted')]) {
      expect(outcome).toEqual({ title: 'Capture interrupted', reason: 'The Teams tab was closed or reloaded, or Edge was closed.', next: null });
    }
  });

  it('counts what it saw, and how many of those were new', () => {
    expect(capturedText({ uniqueSeen: 2670, inserted: 184, oldestSortKey: at(2, 9, 0) })).toBe(`${formatNumber(2670)} messages (184 new), back to ${formatDate(at(2, 9, 0))}`);
    expect(capturedText({ uniqueSeen: 1, inserted: 1, oldestSortKey: null })).toBe('1 message');
    expect(capturedText({ uniqueSeen: 0, inserted: 0, oldestSortKey: null })).toBe('No messages yet');
  });
});

describe('what an unfinished run left missing', () => {
  const range = (from: number, to: number, reachedBeginning = false) => ({ oldest: from, newest: to, reachedBeginning });
  const day = (n: number) => formatDate(at(n, 9, 0));
  const archive = (...coverage: ReturnType<typeof range>[]) => ({ coverage, oldestSortKey: coverage[0]?.oldest ?? null });
  const full = { mode: 'full' as const, captureFrom: null };

  it('names the gap and what lies before the oldest message', () => {
    const gapped = archive(range(at(3, 9, 0), at(5, 9, 0)), range(at(9, 9, 0), at(20, 9, 0)));
    expect(missingHistory(gapped, full)).toBe(`${day(5)} to ${day(9)}, and anything before ${day(3)}`);
    expect(missingHistory(archive(range(at(3, 9, 0), at(20, 9, 0))), full)).toBe(`Anything before ${day(3)}`);
  });

  it('counts several gaps, and leaves out the beginning once it was reached', () => {
    const twice = archive(range(at(1, 9, 0), at(2, 9, 0), true), range(at(4, 9, 0), at(5, 9, 0)), range(at(9, 9, 0), at(20, 9, 0)));
    expect(missingHistory(twice, full)).toBe(`2 gaps from ${day(2)} to ${day(9)}`);
  });

  it('keeps to the period the run was to capture', () => {
    const gapped = archive(range(at(3, 9, 0), at(5, 9, 0)), range(at(9, 9, 0), at(20, 9, 0)));
    expect(missingHistory(gapped, { mode: 'full', captureFrom: at(10, 0, 0) })).toBeNull();
    expect(missingHistory(archive(range(at(9, 9, 0), at(20, 9, 0))), { mode: 'full', captureFrom: at(6, 9, 0) })).toBe(`${day(6)} to ${day(9)}`);
    expect(missingHistory(archive(range(at(9, 10, 0), at(20, 9, 0))), { mode: 'full', captureFrom: at(9, 9, 0) })).toBe(`Part of ${day(9)}`);
  });

  it('says nothing for an update that joined the archive', () => {
    expect(missingHistory(archive(range(at(9, 9, 0), at(20, 9, 0))), { mode: 'incremental', captureFrom: at(18, 9, 0) })).toBeNull();
  });

  it('is left out of the chat line where Resume says it', () => {
    const partial = record({ messageCount: 30, oldestSortKey: at(3, 9, 0), newestSortKey: at(20, 9, 0), coverage: [range(at(3, 9, 0), at(20, 9, 0))] });
    expect(archiveLine(partial)).toBe(`30 messages · ${day(3)} – ${day(20)}, not back to the start`);
    expect(archiveLine(partial, { missing: false })).toBe(`30 messages · ${day(3)} – ${day(20)}`);
    expect(archiveLine(null)).toBe('Not archived yet');
  });
});

describe('saving a file', () => {
  it('offers four formats, PDF first, each with a short name and a line saying what it makes', () => {
    expect(SAVE_FORMATS).toEqual(['pdf', 'text', 'json', 'package']);
    expect(SAVE_FORMATS.map((format) => FORMAT_NAMES[format])).toEqual(['PDF', 'Text', 'JSON', 'ZIP package']);
    for (const format of SAVE_FORMATS) expect(formatLine({ format, content: FULL_CONTENT }).length, format).toBeLessThanOrEqual(90);
    expect(formatLine({ format: 'pdf', content: FULL_CONTENT })).toBe('Opens the print dialog to save a PDF.');
    expect(formatLine({ format: 'text', content: FULL_CONTENT })).toMatch(/ZIP/);
    expect(formatLine({ format: 'text', content: { ...FULL_CONTENT, images: false } })).toBe('One plain-text file.');
  });

  it('names the file in the buttons that save it', () => {
    expect(fileNoun({ format: 'pdf', content: FULL_CONTENT })).toBe('a PDF');
    expect(fileNoun({ format: 'text', content: FULL_CONTENT })).toBe('the text and pictures (ZIP)');
    expect(fileNoun({ format: 'text', content: { ...FULL_CONTENT, images: false } })).toBe('a text file');
    expect(fileNoun({ format: 'json', content: FULL_CONTENT })).toBe('a JSON file');
    expect(fileNoun({ format: 'package', content: FULL_CONTENT })).toBe('a ZIP package');
  });

  it('sums up what the file includes while the list is closed', () => {
    const none = Object.fromEntries(Object.keys(FULL_CONTENT).map((key) => [key, false])) as unknown as typeof FULL_CONTENT;
    expect(includeSummary({ format: 'pdf', content: FULL_CONTENT })).toBe('Everything');
    expect(includeSummary({ format: 'pdf', content: { ...FULL_CONTENT, reactions: false } })).toBe('All except reactions');
    expect(includeSummary({ format: 'pdf', content: { ...FULL_CONTENT, reactions: false, editHistory: false } })).toBe('All except reactions and edit history');
    expect(includeSummary({ format: 'pdf', content: { ...none, images: true, replies: true } })).toBe('Pictures, reply context');
    expect(includeSummary({ format: 'pdf', content: none })).toBe('Messages only');
    // What JSON always includes counts as included.
    expect(includeSummary({ format: 'json', content: none })).toBe('File attachments, reply context');
  });

  it('opens the include list from its summary in the popup, and shows it as it is elsewhere', () => {
    const root = document.createElement('div');
    const form = new SaveForm(root, undefined, { collapsible: true });
    const part = root.querySelector('details')!;
    expect(part.open).toBe(false);
    expect(part.querySelector('summary')!.textContent).toBe('Include in the fileEverything');
    form.set({ format: 'pdf', content: { ...FULL_CONTENT, images: false } });
    expect(part.querySelector('[data-part="summary"]')!.textContent).toBe('All except pictures');
    expect(part.querySelectorAll('input[name="save-include"]')).toHaveLength(6);

    const dialog = document.createElement('div');
    new SaveForm(dialog);
    expect(dialog.querySelector('details')).toBeNull();
    expect([...dialog.querySelectorAll('legend')].map((legend) => legend.textContent)).toEqual(['Format', 'Include in the file']);
  });

  it('keeps the content a format fixes ticked and disabled, with the note, and remembers the rest', () => {
    const stored: unknown[] = [];
    vi.stubGlobal('chrome', { storage: { local: { set: async (value: unknown) => void stored.push(value) } } });
    try {
      const root = document.createElement('div');
      document.body.append(root);
      const changes: SaveChoices[] = [];
      const form = new SaveForm(root, (choices) => changes.push(choices));
      form.set({ format: 'pdf', content: { ...FULL_CONTENT, attachments: false } });
      const box = (key: string) => root.querySelector<HTMLInputElement>(`#save-include-${key}`)!;
      const note = root.querySelector<HTMLElement>('[data-part="note"]')!;
      expect(CONTENT_FIELDS.map(({ label }) => label)).toEqual(['Pictures', 'File attachments', 'Reply context', 'Reactions', 'System messages', 'Edit history']);
      expect([box('attachments').checked, box('attachments').disabled, note.hidden]).toEqual([false, false, true]);

      root.querySelector<HTMLInputElement>('#save-format-json')!.click();
      expect([box('attachments').checked, box('attachments').disabled, note.hidden]).toEqual([true, true, false]);
      expect(root.querySelector('[data-part="line"]')!.textContent).toMatch(/Import archive/);
      // The fixed box does not change what was chosen for the other formats.
      expect(changes.at(-1)).toEqual({ format: 'json', content: { ...FULL_CONTENT, attachments: false } });
      expect(stored.at(-1)).toEqual({ [SAVE_CHOICES_KEY]: { format: 'json', content: { ...FULL_CONTENT, attachments: false } } });

      box('reactions').click();
      expect(form.value).toEqual({ format: 'json', content: { ...FULL_CONTENT, attachments: false, reactions: false } });

      // The popup redraws on "input", which comes before "change": the click still counts.
      const page = document.createElement('div');
      document.body.append(page);
      page.append(root);
      page.addEventListener('input', () => {
        form.setDisabled(true);
        form.setDisabled(false);
      });
      root.querySelector<HTMLLabelElement>('label[for="save-format-text"]')!.click();
      expect(form.value.format).toBe('text');
      expect(root.querySelector<HTMLInputElement>('#save-format-text')!.checked).toBe(true);
      page.remove();
      form.setDisabled(true);
      expect(root.querySelectorAll('input:not(:disabled)')).toHaveLength(0);
      root.remove();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reads back what the save page did for a capture', () => {
    expect(parseLastSave({ sessionId: 's1', fileName: 'Design-review.txt', problem: null })).toEqual({ sessionId: 's1', fileName: 'Design-review.txt', problem: null });
    expect(parseLastSave({ sessionId: 's1' })).toEqual({ sessionId: 's1', fileName: null, problem: null });
    expect(parseLastSave({ fileName: 'x' })).toBeNull();
    expect(parseLastSave(null)).toBeNull();
  });
});
