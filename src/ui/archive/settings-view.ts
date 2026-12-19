/**
 * Settings on the archive page: General (scrolling speed, run limits, your name, date order,
 * pictures, background capture, pausing) and Advanced (collapsed: every scrolling and waiting
 * value in groups, rechecking by default, selector overrides). The theme is in the page's header: it applies at once, while
 * these wait for Save settings.
 *
 * The stored settings keep their keys; the speed preset is worked out from the stored values,
 * so earlier custom values show as Custom.
 */
import { buildSelectorProfile, DEFAULT_SELECTOR_PROFILE, findInvalidSelectors } from '../../extractor/selectors';
import {
  BACKGROUND_CAPTURE_PERMISSION,
  DEFAULT_SETTINGS,
  normalizeSettings,
  SETTING_LIMITS,
  SETTINGS_REVISION,
  SETTINGS_STORAGE_KEY,
  settingsForStorage,
  SPEED_KEYS,
  SPEED_PRESETS,
  speedOf,
  type ScrapeSettings,
  type ScrollSpeed,
} from '../../shared/settings';
import { byId, el, errorText, formatNumber } from '../common';

type NumericSetting = keyof typeof SETTING_LIMITS;
interface NumberField {
  key: NumericSetting;
  label: string;
  /** What it does, where the label alone does not say it; the range follows it. */
  hint?: string;
  step?: number;
}

const GENERAL_NUMBERS: NumberField[] = [
  { key: 'maxDurationMinutes', label: 'Maximum run duration (minutes)' },
  { key: 'updateOverlapDays', label: 'New messages: days to check again', hint: 'Before the last update, for edits and late replies.' },
];

/** The advanced values by what they change, in the order a run meets them. */
const ADVANCED_GROUPS: Array<{ title: string; fields: NumberField[] }> = [
  {
    title: 'Scrolling',
    fields: [
      { key: 'scrollIntervalMs', label: 'Scroll interval while capturing (ms)' },
      { key: 'seekIntervalMs', label: 'Scroll interval through archived parts (ms)' },
      { key: 'scrollStepRatio', label: 'Scroll step', hint: 'A fraction of the visible height.', step: 0.05 },
      { key: 'scrollAnimationMs', label: 'Smooth scrolling per step (ms)', hint: '0 turns it off.' },
    ],
  },
  {
    title: 'Waiting for Teams',
    fields: [
      { key: 'settleQuietMs', label: 'Render quiet period (ms)' },
      { key: 'settleTimeoutMs', label: 'Maximum render wait per step (ms)' },
      { key: 'topLoadTimeoutMs', label: 'Wait for older history at the top (ms)' },
    ],
  },
  {
    title: 'When a capture ends',
    fields: [
      { key: 'maxNoProgressPasses', label: 'Attempts at the top before finishing' },
      { key: 'maxStallPasses', label: 'Steps without new messages before stopping' },
      { key: 'maxSteps', label: 'Maximum scroll steps per run' },
      { key: 'incrementalOverlap', label: 'New messages: archived messages to see again', hint: 'At least this many before it stops.' },
    ],
  },
  { title: 'Reading', fields: [{ key: 'maxImageMB', label: 'Largest image to save (MB)', hint: 'Larger ones keep only their name and link.' }] },
];
const ADVANCED_NUMBERS = ADVANCED_GROUPS.flatMap(({ fields }) => fields);

const NUMBER_FIELDS = [...GENERAL_NUMBERS, ...ADVANCED_NUMBERS];

const SPEED_LABELS: Record<ScrollSpeed | 'custom', string> = {
  gentle: 'Gentle: slower, for slow computers or connections',
  normal: 'Normal',
  fast: 'Fast: shorter waits, for fast computers',
  custom: 'Custom (set under Advanced)',
};

/** A labelled control with its hints under it, which screen readers read after its name. */
function field(id: string, label: string, control: HTMLElement, ...hints: Array<string | undefined>): HTMLElement {
  const text = hints.filter(Boolean).join(' ');
  if (text) control.setAttribute('aria-describedby', `${id}-hint`);
  return el('div', { className: 'field' }, el('label', { for: id }, label), control, text ? el('p', { className: 'hint', id: `${id}-hint` }, text) : null);
}

function numberField({ key, label, hint, step }: NumberField): HTMLElement {
  const [min, max] = SETTING_LIMITS[key];
  const input = el('input', { type: 'number', id: key, name: key, min: String(min), max: String(max), step: String(step ?? 1), inputmode: 'decimal' });
  return field(key, label, input, hint, `${formatNumber(min)} to ${formatNumber(max)}${hint ? '.' : ''}`);
}

/** A checkbox, with what it does in lines of their own under its name. */
function checkField(id: string, label: string, ...hints: string[]): HTMLElement {
  const ids = hints.map((_, i) => `${id}-hint-${i + 1}`);
  return el(
    'div',
    { className: 'check-field' },
    el('label', { className: 'check', for: id }, el('input', { type: 'checkbox', id, 'aria-describedby': ids.join(' ') }), el('span', {}, label)),
    ...hints.map((hint, i) => el('p', { className: 'hint', id: ids[i] }, hint)),
  );
}

/** What the bar beside **Save settings** says until something is saved or reset. */
const SETTINGS_NOTE = 'New settings apply to the next run.';

function settingsMessage(text: string, kind: 'notice' | 'error' | 'success' = 'notice'): void {
  const element = byId('settings-message');
  element.textContent = text || SETTINGS_NOTE;
  element.className = text ? `${kind} small` : 'muted small';
}

// ------------------------------------------------------------------- form

export function buildSettings(): void {
  byId('settings-general-fields').replaceChildren(
    field('scroll-speed', 'Scrolling speed', el('select', { id: 'scroll-speed' }, ...(Object.keys(SPEED_LABELS) as Array<ScrollSpeed | 'custom'>).map((speed) => el('option', { value: speed }, SPEED_LABELS[speed])))),
    ...GENERAL_NUMBERS.map(numberField),
    field('selfDisplayName', 'Your display name', el('input', { type: 'text', id: 'selfDisplayName', maxlength: '200' }), 'Used as the sender of your own messages, which Teams shows without a name.'),
    field(
      'dateOrder',
      'Date order in Teams',
      el(
        'select',
        { id: 'dateOrder' },
        el('option', { value: 'auto' }, 'Automatic (browser language)'),
        el('option', { value: 'MDY' }, 'Month/Day/Year'),
        el('option', { value: 'DMY' }, 'Day/Month/Year'),
        el('option', { value: 'YMD' }, 'Year/Month/Day'),
      ),
      'Used only for a message without an exact time.',
    ),
    checkField('saveImages', 'Keep the pictures shown in messages', 'Saves the copy Teams displays. Without them, no saved file can include pictures.'),
    checkField(
      'captureInBackground',
      'Background capture',
      'Keeps a capture going while another tab is in front or Edge is minimised. Start the capture from the toolbar button on the Teams tab. Closing or reloading that tab, or closing Edge, interrupts it; you can resume it later.',
      'Edge asks for permission first. Its question mentions all websites, but the extension still reads only Teams. It captures the Teams tab so that Teams keeps loading messages; the picture is not read, saved or sent.',
    ),
    checkField('pauseWhenHidden', 'Pause while the Teams tab is hidden', 'Recommended: Teams loads no messages in a hidden tab, so a capture could end too early. A background capture does not pause.'),
  );
    byId('captureInBackground').addEventListener('change', (event) => {
    const box = event.target as HTMLInputElement;
    if (box.checked) void askForBackground(box);
  });
  byId('settings-fields').replaceChildren(
    ...ADVANCED_GROUPS.map(({ title, fields }) =>
      el('fieldset', { className: 'settings-group' }, el('legend', { className: 'group-label' }, title), el('div', { className: 'settings-grid' }, ...fields.map(numberField))),
    ),
  );
  byId('settings-fields')
    .querySelector('.settings-group:last-child .settings-grid')
    ?.append(checkField('rescanByDefault', 'Recheck archived messages by default', 'Ticks this option in the popup.'));
  // How many settings Advanced holds while it is closed: the numbers, the checkbox and the selector overrides.
  byId('advanced-hint').textContent = `${ADVANCED_NUMBERS.length + 2} settings`;

  byId<HTMLSelectElement>('scroll-speed').addEventListener('change', (event) => {
    const speed = (event.target as HTMLSelectElement).value as ScrollSpeed | 'custom';
    if (speed === 'custom') return;
    for (const key of SPEED_KEYS) byId<HTMLInputElement>(key).value = String(SPEED_PRESETS[speed][key]);
    showSpeed();
  });
  for (const key of SPEED_KEYS) byId(key).addEventListener('input', showSpeed);
  byId('settings-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void saveSettings();
  });
  byId('btn-defaults').addEventListener('click', () => {
    fillSettings({ ...DEFAULT_SETTINGS });
    settingsMessage('Defaults restored in the form. Click "Save settings" to apply.');
  });
  byId('btn-insert-selectors').addEventListener('click', () => {
    const { version: _version, ...profile } = DEFAULT_SELECTOR_PROFILE;
    byId<HTMLTextAreaElement>('selectorOverrides').value = JSON.stringify(profile, null, 2);
    settingsMessage('Default selectors inserted. Edit only the entries you need, remove the rest, then save.');
  });
}

/** Must be called straight from the click: Edge asks only then. */
async function askForBackground(box: HTMLInputElement): Promise<void> {
  try {
    if (await chrome.permissions.request(BACKGROUND_CAPTURE_PERMISSION)) {
      settingsMessage('Edge gave permission. Click "Save settings" to turn on background capture.');
      return;
    }
    settingsMessage('Background capture stays off, as Edge was not given permission.');
  } catch (error) {
    settingsMessage(`Background capture stays off. Edge could not be asked for permission: ${errorText(error)}`, 'error');
  }
  box.checked = false;
}

/** The speed select shows the preset the scrolling values match, and Custom only when they match none. */
function showSpeed(): void {
  const values = Object.fromEntries(SPEED_KEYS.map((key) => [key, Number(byId<HTMLInputElement>(key).value)])) as Pick<ScrapeSettings, (typeof SPEED_KEYS)[number]>;
  const speed = speedOf(values);
  const select = byId<HTMLSelectElement>('scroll-speed');
  const custom = select.querySelector<HTMLOptionElement>('option[value="custom"]') as HTMLOptionElement;
  custom.hidden = speed !== 'custom';
  custom.disabled = speed !== 'custom';
  select.value = speed;
}

function fillSettings(settings: ScrapeSettings): void {
  for (const { key } of NUMBER_FIELDS) byId<HTMLInputElement>(key).value = String(settings[key]);
  byId<HTMLInputElement>('selfDisplayName').value = settings.selfDisplayName;
  byId<HTMLSelectElement>('dateOrder').value = settings.dateOrder;
  byId<HTMLInputElement>('captureInBackground').checked = settings.captureInBackground;
  byId<HTMLInputElement>('pauseWhenHidden').checked = settings.pauseWhenHidden;
  byId<HTMLInputElement>('saveImages').checked = settings.saveImages;
  byId<HTMLInputElement>('rescanByDefault').checked = settings.rescanByDefault;
  byId<HTMLTextAreaElement>('selectorOverrides').value = settings.selectorOverrides;
  showSpeed();
}

function readSettings(): { settings: ScrapeSettings; adjusted: string[] } {
  const raw: Record<string, unknown> = {};
  for (const { key } of NUMBER_FIELDS) raw[key] = byId<HTMLInputElement>(key).value;
  raw.selfDisplayName = byId<HTMLInputElement>('selfDisplayName').value;
  raw.dateOrder = byId<HTMLSelectElement>('dateOrder').value;
  raw.captureInBackground = byId<HTMLInputElement>('captureInBackground').checked;
  raw.pauseWhenHidden = byId<HTMLInputElement>('pauseWhenHidden').checked;
  raw.saveImages = byId<HTMLInputElement>('saveImages').checked;
  raw.rescanByDefault = byId<HTMLInputElement>('rescanByDefault').checked;
  raw.selectorOverrides = byId<HTMLTextAreaElement>('selectorOverrides').value;
  raw.revision = SETTINGS_REVISION;
  const settings = normalizeSettings(raw);
  // Empty, out-of-range or fractional values are corrected: say which.
  const adjusted = NUMBER_FIELDS.filter(({ key }) => String(settings[key]) !== String(raw[key]).trim()).map(({ label }) => label);
  return { settings, adjusted };
}

async function loadSettings(): Promise<ScrapeSettings> {
  const stored = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  return normalizeSettings(stored[SETTINGS_STORAGE_KEY]);
}

async function saveSettings(): Promise<void> {
  const { settings, adjusted } = readSettings();
  try {
    const profile = buildSelectorProfile(settings.selectorOverrides);
    const invalid = findInvalidSelectors(profile, document);
    if (invalid.length > 0) throw new Error(`Invalid selectors: ${invalid.join(', ')}`);
  } catch (error) {
    byId<HTMLDetailsElement>('settings-advanced').open = true;
    settingsMessage(errorText(error), 'error');
    return;
  }
  await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settingsForStorage(settings) });
  // Turned off, the permission goes too.
  if (!settings.captureInBackground) await chrome.permissions.remove(BACKGROUND_CAPTURE_PERMISSION).catch(() => false);
  fillSettings(settings);
  settingsMessage(
    `Saved. New settings apply to the next run.${adjusted.length > 0 ? ` Adjusted to the allowed range: ${adjusted.join('; ')}.` : ''}`,
    'success',
  );
}

// ---------------------------------------------------------------- section

let filled = false;

/** Fills the form with the stored settings, once: after that it keeps what is being edited. */
export async function showSettings(openAdvanced: boolean): Promise<void> {
  if (!filled) {
    const settings = await loadSettings();
    // Taken back on Edge's own extensions page: the box shows that it is off.
    if (settings.captureInBackground) settings.captureInBackground = await chrome.permissions.contains(BACKGROUND_CAPTURE_PERMISSION);
    fillSettings(settings);
    filled = true;
  }
  if (openAdvanced) byId<HTMLDetailsElement>('settings-advanced').open = true;
}
