/**
 * Popup / side panel: remote control for the content script in the active Teams tab, plus a
 * summary of what is already archived for the open conversation. One flow: which messages to
 * capture, whether to save a file (its format and what it includes), and one button.
 */
import { saveTargetHash, type SaveChoices, type TimeRange } from '../export/options';
import { capturePlan, updateAnchor, type CaptureChoice } from '../shared/capture';
import {
  HELD_TABS_KEY,
  SESSION_END_PROBLEM,
  STALE_SESSION_MS,
  TEAMS_URL_PATTERN,
  type ContentCommand,
  type ContentStatus,
  type FinishedSessionInfo,
  type Response,
} from '../shared/protocol';
import { BACKGROUND_CAPTURE_PERMISSION, DEFAULT_SETTINGS, normalizeSettings, SETTINGS_STORAGE_KEY, type ScrapeSettings } from '../shared/settings';
import { conversationLabel, type ConversationRecord, type ScrapeMode, type SessionCounters, type SessionRecord } from '../shared/types';
import type { ConversationResolution } from '../storage/conversation-identity';
import { coverageStatus } from '../storage/coverage';
import { ArchiveRepository } from '../storage/repository';
import {
  byId,
  captureLabel,
  countOf,
  el,
  errorText,
  formatDate,
  formatAgo,
  formatDateTime,
  formatDuration,
  formatMoment,
  formatNumber,
  setHidden,
  setText,
  TYPE_LABELS,
} from './common';
import { icon, placeIcons, type IconName } from './icons';
import { LAST_SAVE_KEY, parseLastSave, readLastSave, type LastSave } from './last-save';
import { fileNoun, loadSaveChoices, SaveForm } from './save-form';
import { wireThemeButton } from './theme-button';
import { archiveLine, capturedText, captureLine, missingHistory, reachShare, routeHash, runOutcome, type Route } from './view-models';

/** The capture choices of the popup: new messages, a period, or the full history. */
type PopupChoice = CaptureChoice;

/** Whether a capture also saves a file (the **Save a file** checkbox), remembered. */
const SAVE_AFTER_KEY = 'saveAfterCapture.v1';
/** Whether **Include in the file** was left open, for those who change it often. */
const INCLUDE_OPEN_KEY = 'includeOpen.v1';

const isPanel = document.body.dataset.mode === 'panel';
let tab: chrome.tabs.Tab | null = null;
let repositoryPromise: Promise<ArchiveRepository> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let refreshing = false;
let resumable: SessionRecord | null = null;
/** How far back this chat's archive reaches (its oldest message), to say where a run passes to. */
let archivedFrom: number | null = null;
let busy = false;
let settings: ScrapeSettings = { ...DEFAULT_SETTINGS };
/** The Teams tabs kept drawn while another tab is in front (background/held-tabs.ts). */
let heldTabs: number[] = [];
/** **Recheck archived messages** is preset from the settings once; after that it is the user's choice. */
let rescanPreset = false;
/** Set by **Start another capture instead**: the capture choices replace Resume for this chat. */
let otherCapture = false;
let saveForm: SaveForm | null = null;
/** What the save page did for the last capture that saved a file. */
let lastSave: LastSave | null = null;
/** Why the last start failed, and for which chat: shown until another start, run or chat. */
let startProblem: { text: string; conversationKey: string | null } | null = null;
/** What the capture controls were last drawn for; the choice is preset once per chat. */
const captureState: { record: ConversationRecord | null; conversationKey: string | null; idle: boolean; presetFor: string | null } = {
  record: null,
  conversationKey: null,
  idle: false,
  presetFor: null,
};

async function loadSettings(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    settings = normalizeSettings(stored[SETTINGS_STORAGE_KEY]);
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
  // The permission can be taken back on Edge's own extensions page: background capture is off then.
  if (settings.captureInBackground) settings.captureInBackground = await chrome.permissions.contains(BACKGROUND_CAPTURE_PERMISSION).catch(() => true);
}

async function loadHeldTabs(): Promise<void> {
  try {
    const stored = await chrome.storage.session.get(HELD_TABS_KEY);
    const tabs: unknown = stored[HELD_TABS_KEY];
    heldTabs = Array.isArray(tabs) ? tabs.filter((id): id is number => typeof id === 'number') : [];
  } catch {
    heldTabs = [];
  }
}

function repository(): Promise<ArchiveRepository> {
  repositoryPromise ??= ArchiveRepository.open();
  return repositoryPromise;
}

async function sendToTab<T>(command: ContentCommand): Promise<T> {
  if (!tab?.id) throw new Error('No active tab');
  const response = (await chrome.tabs.sendMessage(tab.id, command)) as Response<T> | undefined;
  if (!response) throw new Error('No response from the page');
  if (!response.ok) throw new Error(response.error);
  return response.data;
}

function isMissingReceiver(error: unknown): boolean {
  return /Receiving end does not exist|Could not establish connection|No response from the page/i.test(errorText(error));
}

function showView(view: 'message' | 'connect' | 'main', message?: string): void {
  setHidden('view-loading', true);
  setHidden('view-message', view !== 'message');
  setHidden('view-connect', view !== 'connect');
  setHidden('view-main', view !== 'main');
  if (view === 'message') setText('view-message', message ?? '');
}

function stopPolling(): void {
  if (pollTimer !== null) clearInterval(pollTimer);
  pollTimer = null;
}

function startPolling(everyMs: number): void {
  stopPolling();
  pollTimer = setInterval(() => void refresh(), everyMs);
}

function onTeamsTab(): boolean {
  return Boolean(tab?.id) && TEAMS_URL_PATTERN.test(tab?.url ?? '');
}

/**
 * What to say on a tab that isn't Teams: how to begin or, while a capture is under way in a Teams
 * tab, what becomes of it there.
 */
async function elsewhereText(): Promise<string> {
  try {
    await loadHeldTabs();
    const capturing = await (await repository()).capturingTabs(Date.now(), STALE_SESSION_MS);
    if (capturing.some((id) => heldTabs.includes(id))) {
      return 'A background capture is under way in your Teams tab. Keep that tab open until it ends. Go to it to see the progress, pause or stop.';
    }
    if (capturing.length > 0) {
      return settings.pauseWhenHidden
        ? 'A capture is under way in your Teams tab. It pauses while that tab is hidden, and continues when you go back to it.'
        : 'A capture is under way in your Teams tab. Go back to that tab: Teams loads no messages while it is hidden.';
    }
  } catch {
    // An archive that cannot be read has no capture to speak of.
  }
  return 'Open the chat you want to archive in Teams Web (teams.microsoft.com or teams.cloud.microsoft).';
}

async function showElsewhere(): Promise<void> {
  const text = await elsewhereText();
  // The side panel may have moved on to a Teams tab in the meantime.
  if (!onTeamsTab()) showView('message', text);
}

async function init(): Promise<void> {
  stopPolling();
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  tab = active ?? null;
  await loadSettings();
  if (!onTeamsTab()) {
    await showElsewhere();
    startPolling(3000);
    return;
  }
  if (!rescanPreset) {
    byId<HTMLInputElement>('opt-rescan').checked = settings.rescanByDefault;
    rescanPreset = true;
    await loadSaveState();
  }
  await refresh();
  startPolling(1000);
}

async function refresh(): Promise<void> {
  if (!onTeamsTab()) return showElsewhere();
  if (refreshing) return;
  refreshing = true;
  try {
    let status: ContentStatus;
    try {
      status = await sendToTab<ContentStatus>({ type: 'content/status' });
    } catch (error) {
      if (isMissingReceiver(error)) showView('connect');
      else showView('message', `The Teams tab did not answer. Reload it, then open this again. (${errorText(error)})`);
      return;
    }
    if (status.state !== 'idle') await loadHeldTabs();
    showView('main');
    renderStatus(status);
    await renderArchive(status);
  } finally {
    refreshing = false;
  }
}

function renderStatus(status: ContentStatus): void {
  const conversation = status.conversation;
  setText('conv-title', conversation?.title ?? 'No chat detected');
  setText('conv-type', conversation ? TYPE_LABELS[conversation.type] : '');
  setHidden('conv-type', !conversation);
  const problem = conversation ? null : status.conversationError;
  setText('conv-meta', problem ?? '');
  setHidden('conv-meta', !problem);
  // Without a chat id, the messages on screen tell renamed chats and chats with the same title apart.
  const warning = conversation && !conversation.threadId && status.state === 'idle' && status.evidence && status.evidence.messages.length === 0
    ? 'Teams shows no id for this chat yet, so it is recognised by its title only. Scroll to some messages first.'
    : '';
  setText('conv-warning', warning);
  setHidden('conv-warning', !warning);

  const idle = status.state === 'idle';
  // What to try is said up front only when the extension finds nothing to archive.
  const result = status.lastResult?.counters;
  const runFoundNothing = result !== undefined && result.uniqueSeen + result.inserted + result.updated + result.unchanged === 0;
  const foundNothing = !conversation || (idle && (status.visibleMessages === 0 || runFoundNothing));
  setText(
    'nothing-hint',
    conversation
      ? 'No messages were found in this chat. Wait until they are shown; if nothing changes, reload the Teams tab.'
      : 'Open a chat and wait until its messages are shown. If it is still not found, reload the Teams tab.',
  );
  setHidden('nothing-hint', !foundNothing);
  byId<HTMLButtonElement>('btn-resume-session').disabled = !idle || !conversation || busy;

  // During a run its progress and Stop take the place of the capture controls.
  setHidden('actions', !idle);
  setHidden('run-panel', idle);
  if (!idle) renderProgress(status);
  renderStatusBar(status);
}

/**
 * The line at the bottom: that the popup reaches the Teams tab, and what the tab shows. The phase,
 * time and counts of a run are in its panel only.
 */
function renderStatusBar(status: ContentStatus): void {
  let tone = status.conversation ? 'ready' : 'idle';
  let detail = !status.conversation ? 'no chat open' : status.visibleMessages === null ? '' : `${countOf(status.visibleMessages, 'message')} on screen`;
  if (status.state !== 'idle') {
    const paused = status.state === 'paused';
    tone = paused ? 'paused' : 'busy';
    detail = paused ? 'capture paused' : 'capture running';
  }
  byId('status-bar').dataset.tone = tone;
  setText('status-text', 'Connected to Teams');
  setText('status-detail', detail ? ` · ${detail}` : '');
}

function renderProgress(status: ContentStatus): void {
  const progress = status.progress;
  const counters = progress?.counters;
  let phase = 'Starting…';
  if (status.state === 'stopping') phase = 'Stopping…';
  else if (status.state === 'paused' || progress?.phase === 'paused') phase = 'Paused';
  else if (progress?.phase === 'waiting-visible') phase = 'Paused while the Teams tab is hidden';
  else if (progress?.phase === 'running' && progress.fillingGap) phase = 'Scrolling back to messages it missed…';
  else if (progress?.phase === 'running' && progress.waitingForOlder) phase = 'Waiting for Teams to load older messages…';
  else if (progress?.phase === 'running') phase = progress.inCoveredRange ? 'Passing archived messages…' : 'Capturing…';
  setText('run-phase', phase);
  setText(
    'run-elapsed',
    status.session ? `${runName(status.session.mode, status.session.captureFrom)} · ${formatDuration(Date.now() - Date.parse(status.session.startedAt))}` : '',
  );
  setText('run-seen', formatNumber(counters?.uniqueSeen ?? 0));
  setText('run-new', formatNumber(counters?.inserted ?? 0));
  setText('run-updated', formatNumber(counters?.updated ?? 0));
  setText('run-unchanged', formatNumber(counters?.unchanged ?? 0));
  const session = status.session;
  const captureFrom = session?.captureFrom;
  const oldest = progress?.oldestReached ?? null;
  // Only a range capture knows where it ends; an update usually takes seconds.
  const share = session?.mode === 'full' ? reachShare(session.startedAt, captureFrom, oldest) : null;
  const bar = byId('run-bar');
  bar.hidden = share === null;
  if (share !== null) {
    const percent = Math.round(share * 100);
    byId('run-bar-fill').style.width = `${percent}%`;
    bar.setAttribute('aria-valuenow', String(percent));
    bar.setAttribute('aria-valuetext', oldest ? `${percent}%, back to ${formatDateTime(oldest)}` : `${percent}%`);
  }
  let reach = '';
  if (typeof captureFrom === 'number') reach = oldest ? `Back to ${formatDateTime(oldest)}, going back to ${formatMoment(captureFrom)}` : `Going back to ${formatMoment(captureFrom)}`;
  else if (oldest) {
    // The run starts at the newest message, as Teams loads older ones only from there: how far the
    // archive goes shows that passing it is not starting over.
    const passing = session?.mode === 'full' && progress?.inCoveredRange && archivedFrom !== null;
    reach = `Reached back to ${formatDateTime(oldest)}${passing ? `, archived back to ${formatDate(archivedFrom)}` : ''}`;
  }
  setText('run-reach', reach);
  setHidden('run-reach', reach === '');
  const images = counters ? imageSummary(counters) : '';
  setText('run-images', images);
  setHidden('run-images', images === '');
  const detail = [session ? `Started ${formatDateTime(session.startedAt)}` : '', countOf(counters?.passes ?? 0, 'scroll step'), countOf(counters?.gapsDetected ?? 0, 'gap check')];
  setText('run-detail', dotted(detail));
  const save = status.session?.save ?? null;
  setText('run-save', save ? `Saves ${fileNoun(save)} at the end, unless you stop it.` : '');
  setHidden('run-save', !save);
  renderTabLine(status);
  const warnings = byId('run-warnings');
  warnings.replaceChildren(...(progress?.warnings ?? []).slice(0, 3).map((w) => el('li', {}, w)));
  warnings.hidden = (progress?.warnings.length ?? 0) === 0;
  const paused = status.state === 'paused';
  setHidden('btn-pause', paused);
  setHidden('btn-continue', !paused);
  byId<HTMLButtonElement>('btn-pause').disabled = status.state !== 'running';
  byId<HTMLButtonElement>('btn-stop').disabled = status.state === 'stopping';
}

/** A run is given this long to have its tab held before the popup says that it is not. */
const HOLD_GRACE_MS = 3000;

/**
 * Background capture for this run: on, with what it needs; not active yet, with how to get it; or
 * off, with what happens while the Teams tab is hidden.
 */
function renderTabLine(status: ContentStatus): void {
  const held = tab?.id !== undefined && heldTabs.includes(tab.id);
  const age = status.session ? Date.now() - Date.parse(status.session.startedAt) : 0;
  let text = '';
  if (held) text = 'Background capture is on: you can use other tabs or minimise Edge. Keep this tab open.';
  else if (settings.captureInBackground) text = age > HOLD_GRACE_MS ? 'Background capture is not active yet. Click the extension’s toolbar button on this tab; it starts within 15 seconds.' : '';
  else text = settings.pauseWhenHidden ? 'Pauses while this tab is hidden.' : 'Keep this tab in front: Teams loads no messages while it is hidden.';
  setText('run-tab-text', text);
  setHidden('run-tab', text === '');
  setHidden('btn-background', held || settings.captureInBackground);
}

/** The run in progress, named as in the capture choice. */
function runName(mode: ScrapeMode, captureFrom: number | null | undefined): string {
  if (mode === 'incremental') return 'New messages';
  if (mode === 'visible') return 'The messages on screen';
  return captureLabel(mode, captureFrom);
}

/** "5 new · 2 updated": lines break between the parts, not inside one. */
function dotted(parts: string[]): string {
  return parts.filter(Boolean).map((part) => part.replace(/ /g, '\u00a0')).join(' · ');
}

/** "3 images saved (1 not saved)", or '' when the run met no images. */
function imageSummary(counters: SessionCounters): string {
  const saved = counters.imagesSaved ?? 0;
  const failed = counters.imagesFailed ?? 0;
  if (saved === 0 && failed === 0) return '';
  return `${countOf(saved, 'image')} saved${failed > 0 ? ` (${formatNumber(failed)} not saved)` : ''}`;
}

const RESULT_ICONS: Record<'success' | 'notice' | 'error', IconName> = { success: 'circle-check', notice: 'info', error: 'circle-alert' };

/** Fills the result panel: an icon for its tone, then the lines. */
function showResult(tone: 'success' | 'notice' | 'error', lines: Array<HTMLElement | null>): void {
  const panel = byId('result-panel');
  panel.hidden = false;
  panel.className = `card result ${tone}`;
  panel.replaceChildren(
    el('span', { className: 'result-icon' }, icon(RESULT_ICONS[tone])),
    el('div', { className: 'result-body' }, ...lines.filter((line): line is HTMLElement => line !== null)),
  );
}

/** What the result panel was last drawn for: drawn again only when that changes, so its links keep the focus. */
let resultShown = '';

/** The last result in this tab, or why a start failed; `keys`: those of the chat that is open. */
function renderLastResult(status: ContentStatus, keys: Array<string | null | undefined>): void {
  if (status.state !== 'idle' || (startProblem && !keys.includes(startProblem.conversationKey))) startProblem = null;
  const result = status.state === 'idle' ? status.lastResult : null;
  if (startProblem) renderStartProblem(startProblem.text);
  else if (result) renderResult(result, keys.includes(result.conversationKey));
  else {
    resultShown = '';
    setHidden('result-panel', true);
  }
}

function renderStartProblem(text: string): void {
  const key = `start: ${text}`;
  if (key === resultShown) return;
  resultShown = key;
  showResult('error', [el('strong', {}, 'Could not start'), el('div', { className: 'small' }, text)]);
}

/** `here`: the run was of the chat that is open now. */
function renderResult(result: FinishedSessionInfo, here: boolean): void {
  const saved = lastSave?.sessionId === result.sessionId ? lastSave : null;
  const key = JSON.stringify([result, saved, here]);
  if (key === resultShown) return;
  resultShown = key;
  const counters = result.counters;
  const done = result.status === 'completed';
  const outcome = runOutcome(result.status, result.stopReason, result.error);
  const images = imageSummary(counters);
  // An unfinished run that met nothing new says so, instead of a line of zeros.
  const nothingNew = !done && counters.inserted + counters.updated === 0 && images === '';
  const counts = [`${formatNumber(counters.inserted)} new`, `${formatNumber(counters.updated)} updated`, `${formatNumber(counters.unchanged)} already archived`, images];
  showResult(result.status === 'failed' ? 'error' : done ? 'success' : 'notice', [
    el('strong', {}, outcome.title),
    outcome.reason ? el('div', { className: 'small' }, outcome.reason) : null,
    el('div', { className: 'small' }, nothingNew ? 'Nothing new was captured; the archive is unchanged.' : dotted(counts)),
    done || nothingNew ? null : el('div', { className: 'small' }, 'Everything captured so far is saved in the archive.'),
    // The engine's own errors are in the outcome; this one is not about how the run went.
    result.error?.startsWith(SESSION_END_PROBLEM) ? el('div', { className: 'warning small' }, result.error) : null,
    ...result.warnings.slice(0, 3).map((warning) => el('div', { className: 'warning small' }, warning)),
    saveLine(result, saved),
    outcome.next ? el('div', { className: 'small' }, outcome.next) : null,
    el(
      'div',
      { className: 'small result-link' },
      archiveLink({ view: 'conversation', key: result.conversationKey }, here ? 'Open this chat in the archive' : 'Open the captured chat in the archive'),
      saved ? null : unsavedLink(result),
    ),
  ]);
}

/** What became of the file the run was to save, or null when it was to save none. */
function saveLine(result: FinishedSessionInfo, saved: LastSave | null): HTMLElement | null {
  if (!result.save) return null;
  if (saved?.problem) return el('div', { className: 'warning small' }, saved.problem);
  if (saved) return el('div', { className: 'small' }, saved.fileName ? `Saved ${saved.fileName}.` : 'Opened the print dialog to save a PDF.');
  if (result.savingFile) return el('div', { className: 'small' }, `Saving ${fileNoun(result.save)} in a new tab…`);
  return el('div', { className: 'small' }, 'No file was saved, as the capture did not finish.');
}

/** After a run that saved no file: the file it was to save, of what the archive holds by now. */
function unsavedLink(result: FinishedSessionInfo): HTMLElement | null {
  const { save, conversationKey } = result;
  if (!save || result.savingFile || result.counters.uniqueSeen === 0) return null;
  const range: TimeRange = { from: result.mode === 'full' ? (result.captureFrom ?? null) : null, to: null };
  return el('button', { type: 'button', className: 'link small', onclick: () => void openSavePage(conversationKey, save, range) }, `Save ${fileNoun(save)} of what is archived`);
}

async function renderArchive(status: ContentStatus): Promise<void> {
  const conversation = status.conversation;
  resumable = null;
  if (!conversation) {
    setText('arch-summary', '');
    setHidden('arch-note', true);
    setHidden('resume-box', true);
    setHidden('capture-box', false);
    renderLastResult(status, []);
    renderCapture({ record: null, conversationKey: null, idle: false });
    return;
  }
  const repo = await repository();
  // The archive entry of this chat, found as an extraction would find it.
  const resolution = await repo.resolveConversation(conversation, status.evidence ?? null);
  const record = resolution.record;
  archivedFrom = record?.oldestSortKey ?? null;
  // What is said of passing the archive depends on it.
  if (status.state !== 'idle') renderProgress(status);
  renderArchiveNote(resolution, conversation.title);
  const coverage = record ? coverageStatus(record.coverage, record.newestSortKey) : 'empty';
  renderCapture({ record, conversationKey: conversation.conversationKey, idle: status.state === 'idle' });

  if (status.state === 'idle' && record) {
    await repo.markStaleSessions(Date.now(), STALE_SESSION_MS);
    resumable = await repo.findResumableSession(record.conversationKey);
  }
  const showResume = status.state === 'idle' && resumable !== null && coverage !== 'complete' && !otherCapture;
  // Resume takes the capture choices' place while it is offered.
  setHidden('resume-box', !showResume);
  setHidden('capture-box', showResume);
  setText('arch-summary', archiveLine(record, { missing: !showResume }));
  renderLastResult(status, [conversation.conversationKey, record?.conversationKey]);
  if (showResume && resumable && record) renderResume(resumable, record, !startProblem && status.lastResult?.sessionId === resumable.sessionId);
}

/**
 * The unfinished run that Resume continues: how it ended, how far it got and what is still missing,
 * with the rest under Details. `told`: its result is right above and has said how it ended.
 */
function renderResume(session: SessionRecord, record: ConversationRecord, told: boolean): void {
  const outcome = runOutcome(session.status, session.stopReason, session.error);
  const reason = [outcome.reason, outcome.next].filter(Boolean).join(' ');
  const missing = missingHistory(record, session);
  setHidden('resume-head', told);
  byId('resume-icon').dataset.tone = session.status === 'failed' ? 'error' : 'notice';
  setText('resume-title', outcome.title);
  setText('resume-when', formatAgo(session.endedAt ?? session.updatedAt));
  setText('resume-reason', reason);
  setHidden('resume-reason', reason === '');
  setText('resume-captured', capturedText(session.counters));
  setHidden('resume-captured-row', told);
  setText('resume-missing', missing ?? '');
  setHidden('resume-missing-row', missing === null);
  setHidden('resume-facts', told && missing === null);
  setText('resume-run', `${runName(session.mode, session.captureFrom)}, started ${formatDateTime(session.startedAt)}.`);
  setText(
    'resume-how',
    `Resuming starts at the newest message, as Teams loads older ones only from there. It passes what is archived quickly, then captures the rest${session.save ? ` and saves ${fileNoun(session.save)}` : ''}.`,
  );
}

/**
 * Says when the chat is archived under another name, separately, or in more than one entry; for
 * the last, links to the entry in the archive, where Merge… joins them.
 */
function renderArchiveNote(resolution: ConversationResolution, teamsTitle: string | null): void {
  const { record, reason, alsoMatching } = resolution;
  const parts: Array<string | HTMLElement> = [];
  if (reason === 'separate') {
    parts.push('Another archived chat has this title. This chat will be archived separately.');
  } else if (record) {
    const label = conversationLabel(record);
    if (label !== teamsTitle && (record.displayName || reason === 'overlap' || reason === 'alias')) parts.push(`Archived as “${label}”.`);
  }
  if (alsoMatching.length > 0) {
    parts.push(`${parts.length > 0 ? ' ' : ''}Some of these messages are also in ${alsoMatching.length === 1 ? 'another archive entry' : `${alsoMatching.length} other archive entries`}. `);
    parts.push(
      record
        ? archiveLink({ view: 'conversation', key: record.conversationKey }, 'Merge them in the archive')
        : archiveLink({ view: 'home', section: 'conversations' }, 'Merge them in the archive'),
    );
  }
  const note = byId('arch-note');
  note.replaceChildren(...parts);
  note.hidden = parts.length === 0;
}

/** The address of a part of the archive page. */
function archiveUrl(route: Route | null): string {
  return chrome.runtime.getURL(`archive.html${route ? routeHash(route) : ''}`);
}

/** Opens the archive page, at a part of it when given; the popup closes, the side panel stays. */
async function openArchive(route: Route | null): Promise<void> {
  if (route) await chrome.tabs.create({ url: archiveUrl(route) });
  else await chrome.runtime.openOptionsPage();
  if (!isPanel) window.close();
}

function archiveLink(route: Route, text: string): HTMLAnchorElement {
  return el('a', {
    href: archiveUrl(route),
    onclick: (event: Event) => {
      event.preventDefault();
      void openArchive(route);
    },
  }, text);
}

/** Today in the local time zone, as a date field value. */
function todayValue(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function checkedValue(name: string): string | null {
  return document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? null;
}

function check(name: string, value: string): void {
  const input = document.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);
  if (input) input.checked = true;
}

/** The tile chosen; for **Date range**, the period chosen under it. */
function selectedChoice(): PopupChoice {
  const tile = checkedValue('capture') ?? 'everything';
  return (tile === 'range' ? checkedValue('capture-period') ?? 'last-7d' : tile) as PopupChoice;
}

/** The capture button says what it captures, and the file it saves. */
function startLabel(choice: PopupChoice, rangeStart: number | null, save: SaveChoices | null): string {
  const capture = captureText(choice, rangeStart);
  return save ? `${capture} and save ${fileNoun(save)}` : capture;
}

function captureText(choice: PopupChoice, rangeStart: number | null): string {
  switch (choice) {
    case 'update':
      return 'Capture new messages';
    case 'last-24h':
      return 'Capture the last 24 hours';
    case 'last-7d':
      return 'Capture the last 7 days';
    case 'last-30d':
      return 'Capture the last 30 days';
    case 'from-date':
      return rangeStart === null ? 'Capture from a date' : `Capture from ${formatDate(rangeStart)}`;
    case 'everything':
      return 'Capture the full history';
  }
}

/**
 * The messages to capture, the hint, the file to save and the button. The choice is preset once
 * per chat: new messages when something is archived, else the full history.
 */
function renderCapture(next?: { record: ConversationRecord | null; conversationKey: string | null; idle: boolean }): void {
  if (next) Object.assign(captureState, next);
  const { record, conversationKey, idle } = captureState;
  const archived = updateAnchor(record) !== null;
  if (conversationKey !== null && captureState.presetFor !== conversationKey) {
    captureState.presetFor = conversationKey;
    otherCapture = false;
    check('capture', archived ? 'update' : 'everything');
  } else if ((checkedValue('capture') === 'update' && !archived) || checkedValue('capture') === null) {
    check('capture', 'everything');
  }
  for (const input of byId('capture-box').querySelectorAll<HTMLInputElement>('input[name="capture"], input[name="capture-period"]')) {
    input.disabled = !idle || (input.value === 'update' && !archived);
  }
  const dateInput = byId<HTMLInputElement>('capture-from');
  const choice = selectedChoice();
  setHidden('capture-period-box', checkedValue('capture') !== 'range');
  setHidden('capture-from-field', choice !== 'from-date');
  dateInput.disabled = !idle;
  dateInput.max = todayValue();
  const plan = capturePlan(choice, Date.now(), dateInput.value);
  const hint = conversationKey === null ? '' : captureLine(choice, record, plan, byId<HTMLInputElement>('opt-rescan').checked);
  setText('capture-hint', hint);
  setHidden('capture-hint', hint === '');
  const save = savingChoice();
  byId<HTMLInputElement>('opt-save').disabled = !idle;
  saveForm?.setDisabled(!idle);
  setHidden('save-choices', save === null);
  const start = byId<HTMLButtonElement>('btn-start');
  setText('btn-start-label', startLabel(choice, plan?.rangeStart ?? null, save));
  start.disabled = !idle || busy || conversationKey === null || plan === null;
  // Saving without capturing needs archived messages of this chat.
  const archivedOnly = byId<HTMLButtonElement>('btn-save-archived');
  archivedOnly.hidden = save === null || !record || record.messageCount === 0;
  archivedOnly.disabled = !idle || plan === null;
  byId<HTMLInputElement>('opt-rescan').disabled = !idle;
}

/** The file a capture saves, or null when **Save a file** is off. */
function savingChoice(): SaveChoices | null {
  return byId<HTMLInputElement>('opt-save').checked && saveForm ? saveForm.value : null;
}

/** **Include in the file**, which opens from a line that sums it up. */
function includeList(): HTMLDetailsElement {
  return byId('save-choices').querySelector('details') as HTMLDetailsElement;
}

/** The checkbox and the file choices, as last used. */
async function loadSaveState(): Promise<void> {
  saveForm?.set(await loadSaveChoices());
  try {
    const stored = await chrome.storage.local.get([SAVE_AFTER_KEY, INCLUDE_OPEN_KEY]);
    byId<HTMLInputElement>('opt-save').checked = stored[SAVE_AFTER_KEY] !== false;
    includeList().open = stored[INCLUDE_OPEN_KEY] === true;
  } catch {
    byId<HTMLInputElement>('opt-save').checked = true;
  }
  lastSave = await readLastSave();
}

/**
 * Saves a file of what is archived for this chat, without capturing: the period chosen, or
 * everything archived for the other choices. The save page does it in a tab of its own.
 */
async function saveArchived(): Promise<void> {
  const record = captureState.record;
  const save = savingChoice();
  if (!record || !save) return;
  const choice = selectedChoice();
  const plan = choice === 'update' || choice === 'everything' ? null : capturePlan(choice, Date.now(), byId<HTMLInputElement>('capture-from').value);
  await openSavePage(record.conversationKey, save, { from: plan?.rangeStart ?? null, to: null });
}

/** Opens the save page for what the archive holds of a chat; the popup closes, the side panel stays. */
async function openSavePage(conversationKey: string, choices: SaveChoices, range: TimeRange): Promise<void> {
  await chrome.tabs.create({ url: chrome.runtime.getURL(`save.html${saveTargetHash({ kind: 'conversation', conversationKey, choices, range })}`) });
  if (!isPanel) window.close();
}

function startCapture(): void {
  const choice = selectedChoice();
  const save = savingChoice();
  const plan = capturePlan(choice, Date.now(), byId<HTMLInputElement>('capture-from').value);
  if (plan) void start(plan.mode, byId<HTMLInputElement>('opt-rescan').checked, null, plan.rangeStart, save);
}

async function start(mode: ScrapeMode, rescan: boolean, resumeOf: string | null, rangeStart: number | null, save: SaveChoices | null): Promise<void> {
  busy = true;
  startProblem = null;
  try {
    await sendToTab({ type: 'content/start', mode, rescan, resumeOf, rangeStart, save });
  } catch (error) {
    startProblem = { text: errorText(error), conversationKey: captureState.conversationKey };
  } finally {
    busy = false;
    await refresh();
  }
}

async function command(type: 'content/pause' | 'content/resume' | 'content/stop'): Promise<void> {
  try {
    await sendToTab({ type });
  } finally {
    await refresh();
  }
}

function wire(): void {
  placeIcons();
  byId('btn-start').addEventListener('click', startCapture);
  saveForm = new SaveForm(byId('save-choices'), () => renderCapture(), { collapsible: true });
  includeList().addEventListener('toggle', () => {
    void chrome.storage.local.set({ [INCLUDE_OPEN_KEY]: includeList().open }).catch(() => undefined);
  });
  byId('opt-save').addEventListener('change', () => {
    void chrome.storage.local.set({ [SAVE_AFTER_KEY]: byId<HTMLInputElement>('opt-save').checked }).catch(() => undefined);
  });
  byId('btn-save-archived').addEventListener('click', () => void saveArchived());
  // The save page names the file it saved; the result shows it.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[LAST_SAVE_KEY]) lastSave = parseLastSave(changes[LAST_SAVE_KEY].newValue);
  });
  wireThemeButton(byId('btn-theme'));
  for (const id of ['capture-box', 'opt-rescan']) {
    byId(id).addEventListener('change', () => renderCapture());
    byId(id).addEventListener('input', () => renderCapture());
  }
  byId('btn-other-capture').addEventListener('click', () => {
    otherCapture = true;
    setHidden('resume-box', true);
    setHidden('capture-box', false);
    byId('capture-box').querySelector<HTMLInputElement>('input[name="capture"]:checked')?.focus();
  });
  // A resumed run continues what the interrupted one was doing: the same range, the same reading, the same file.
  byId('btn-resume-session').addEventListener('click', () => {
    if (!resumable) return;
    void start(resumable.mode, resumable.rescan, resumable.sessionId, resumable.mode === 'full' ? (resumable.captureFrom ?? null) : null, resumable.save ?? null);
  });
  byId('btn-pause').addEventListener('click', () => void command('content/pause'));
  byId('btn-continue').addEventListener('click', () => void command('content/resume'));
  byId('btn-stop').addEventListener('click', () => void command('content/stop'));
  byId('btn-background').addEventListener('click', () => void openArchive({ view: 'home', section: 'settings' }));
  byId('btn-archive').append(icon('open'));
  byId('btn-panel').append(icon('panel'));
  byId('btn-archive').addEventListener('click', () => void openArchive(null));
  byId('btn-connect').addEventListener('click', async () => {
    if (!tab?.id) return;
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      await refresh();
    } catch (error) {
      showView('message', `Could not connect. Reload the Teams tab instead. (${errorText(error)})`);
    }
  });
  const panelButton = byId('btn-panel');
  if (isPanel) {
    panelButton.hidden = true;
    chrome.tabs.onActivated.addListener(() => checkTab());
    chrome.tabs.onUpdated.addListener((_tabId, change) => {
      if (change.url || change.status === 'complete') checkTab();
    });
  } else {
    panelButton.addEventListener('click', async () => {
      if (tab?.windowId === undefined) return;
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    });
  }
}

/** Checks the active tab and shows what it found, or why it could not (never the loading line forever). */
function checkTab(): void {
  init().catch((error: unknown) => showView('message', `Could not check this tab. Close this and open it again. (${errorText(error)})`));
}

wire();
checkTab();
