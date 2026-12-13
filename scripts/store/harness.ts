/**
 * Made-up chats for the store screenshots (`npm run store-images`). Bundled for the browser and
 * run at the extension pages' own origin, it writes them into the archive through the same
 * repository the extension uses, so the screenshots show the real pages with real records.
 * Every name, message and picture is invented.
 */
import { FULL_CONTENT, saveTargetHash } from '../../src/export/options';
import { hashParts, normalizeForHash } from '../../src/shared/hash';
import { sha256Hex } from '../../src/shared/images';
import {
  EXTRACTOR_VERSION,
  emptyCounters,
  type Attachment,
  type ConversationIdentity,
  type ConversationType,
  type CoverageRange,
  type ExtractedMessage,
  type Reaction,
  type SessionCounters,
  type SessionRecord,
} from '../../src/shared/types';
import { toStoredImage } from '../../src/storage/images';
import { ArchiveRepository } from '../../src/storage/repository';
import { icon, type IconName } from '../../src/ui/icons';
import { routeHash } from '../../src/ui/view-models';

/** A chat picture rendered by the driver from scripts/store/pictures.html. */
export interface Picture {
  name: string;
  base64: string;
  width: number;
  height: number;
}

const SELF = 'Sam Sutherland';
const DAY = 86_400_000;
const MINUTE = 60_000;

/** A local time on a day of 2025 or 2026 (month 1–12), as epoch ms. */
const at = (year: number, month: number, day: number, hour: number, minute: number): number => new Date(year, month - 1, day, hour, minute).getTime();

function identity(id: string, title: string, type: ConversationType): ConversationIdentity {
  const threadId = `19:${id}@thread.v2`;
  return { conversationKey: `teams:${threadId}`, threadId, title, type, keySource: 'dom', typeSource: 'thread-id' };
}

export const CHATS = {
  design: identity('design-review-4f1c', 'Design review', 'group'),
  alpha: identity('project-alpha-9b27', 'Project Alpha', 'group'),
  alice: identity('alice-andersen-sam-2d8e', 'Alice Andersen', 'one-on-one'),
  release: identity('meeting-release-planning-77aa', 'Release planning', 'meeting'),
  support: identity('support-rota-c3d0', 'Support rota', 'channel'),
  bob: identity('bob-brown-sam-5e61', 'Bob Brown', 'one-on-one'),
  stores: identity('store-operations-a8f2', 'Store operations', 'group'),
} as const;

interface Draft {
  ms: number;
  who: string;
  text: string;
  pictures?: string[];
  files?: string[];
  reply?: { who: string; text: string };
  reactions?: Reaction[];
  edited?: boolean;
}

function observation(chat: ConversationIdentity, draft: Draft, pictures: Map<string, { id: string }>): ExtractedMessage {
  const id = String(Math.round(draft.ms));
  const key = chat.conversationKey;
  const attachments: Attachment[] = [
    ...(draft.pictures ?? []).map((name): Attachment => ({ kind: 'image', name, url: null, imageId: pictures.get(name)?.id ?? null })),
    ...(draft.files ?? []).map((name): Attachment => ({ kind: 'file', name, url: null })),
  ];
  const attachmentSig = attachments.map((att) => `${att.kind}:${att.name ?? ''}`).join(',');
  const iso = new Date(draft.ms).toISOString();
  const paragraphs = draft.text ? draft.text.split('\n\n') : [];
  return {
    key: `${key}#${id}`,
    conversationKey: key,
    messageId: id,
    idSource: 'dom',
    kind: 'message',
    sender: { name: draft.who, id: null, isSelf: draft.who === SELF, source: 'explicit' },
    timestamp: iso,
    timestampSource: 'datetime-attr',
    timestampRaw: null,
    sortKey: draft.ms,
    sortKeySource: 'message-id',
    text: draft.text,
    html: paragraphs.map((p) => `<p>${p}</p>`).join(''),
    mentions: [],
    links: [],
    attachments,
    replyTo: draft.reply ? { messageId: null, senderName: draft.reply.who, timestampRaw: null, preview: draft.reply.text, resolvedKey: null, resolution: 'unresolved' } : null,
    ...(draft.reactions ? { reactions: draft.reactions } : {}),
    isEdited: draft.edited ?? false,
    isDeleted: false,
    contentHash: hashParts([normalizeForHash(draft.text), attachmentSig, '']),
    fingerprint: hashParts([key, 'message', 'other', iso, normalizeForHash(draft.text), attachmentSig, undefined, '']),
    fingerprintStrong: true,
    alternateKeys: [],
  };
}

/** A small deterministic generator, so every run writes the same chats. */
function random(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
}

/** Everyday messages for the chats whose text no screenshot shows up close. */
const LINES = [
  'Morning! I moved the stand-up to 9:30 today.',
  'Can someone check the stock report before lunch?',
  'Done, the numbers match the warehouse export.',
  'I will send the updated slides after the call.',
  'Thanks, that works for me.',
  'The supplier confirmed delivery for Thursday.',
  'Let’s keep this for the review on Friday.',
  'I added my comments to the document.',
  'Is the test store ready for the new price labels?',
  'Yes, it was set up yesterday afternoon.',
  'Please add the minutes to the shared folder.',
  'We still need the opening hours for the new branch.',
  'I am out tomorrow, Bob will cover the rota.',
  'Good catch, I fixed the typo in the banner.',
  'The promotion starts on the 1st, not the 3rd.',
  'Sounds good.',
  'I will follow up with the payment team.',
  'Could you share the link to the dashboard?',
  'Here are the notes from this morning.',
  'Agreed, let’s go with option B.',
];

/** `count` messages between two times; about `pictureRate` of them carry a screenshot. */
function filler(chat: ConversationIdentity, people: string[], from: number, to: number, count: number, seed: number, pictureRate = 0): Draft[] {
  const next = random(seed);
  const drafts: Draft[] = [];
  const step = (to - from) / count;
  for (let i = 0; i < count; i++) {
    const raw = new Date(Math.round(from + i * step + next() * step * 0.6));
    // Office hours, so no message is sent in the middle of the night.
    if (raw.getHours() < 8 || raw.getHours() >= 18) raw.setHours(8 + Math.floor(next() * 10), Math.floor(next() * 60));
    const ms = raw.getTime();
    const who = people[Math.floor(next() * people.length)] ?? SELF;
    const text = LINES[Math.floor(next() * LINES.length)] ?? 'Thanks.';
    const reactions: Reaction[] | undefined = next() < 0.12 ? [{ emoji: '👍', count: 1 + Math.floor(next() * 3), mine: false }] : undefined;
    const pictures = next() < pictureRate ? [`screenshot-${seed}-${i + 1}.png`] : undefined;
    drafts.push({ ms, who, text, ...(reactions ? { reactions } : {}), ...(pictures ? { pictures } : {}) });
  }
  void chat;
  return drafts;
}

/** The chat the pictures screenshot shows: a design discussion with the screenshots people shared. */
function designReview(): Draft[] {
  const people = ['Alice Andersen', 'Bob Brown', 'Carla Costa', SELF];
  const older = filler(CHATS.design, people, at(2026, 9, 7, 9, 0), at(2026, 12, 7, 17, 0), 118, 11);
  const day = (h: number, m: number) => at(2026, 12, 8, h, m);
  return [
    ...older,
    { ms: day(9, 12), who: 'Alice Andersen', text: 'Morning! Here is the new checkout layout from yesterday’s session.', pictures: ['checkout-layout.png'] },
    { ms: day(9, 15), who: 'Bob Brown', text: 'The address step reads much better. Can the delivery options go above the payment form?' },
    { ms: day(9, 16), who: 'Alice Andersen', text: 'Yes, I’ll try that next.' },
    { ms: day(9, 21), who: SELF, text: 'For context, the orders from last week. Thursday is the day the payment service was slow.', pictures: ['orders-week-49.png'] },
    {
      ms: day(9, 24),
      who: 'Carla Costa',
      text: 'This is what customers saw on Thursday.',
      pictures: ['payment-error.png'],
      reply: { who: SELF, text: 'For context, the orders from last week.' },
    },
    { ms: day(9, 31), who: 'Bob Brown', text: 'Thanks Carla. I’ll add one retry to the payment step before we show that message.', reactions: [{ emoji: '👍', count: 3, mine: true }] },
    { ms: day(10, 2), who: 'Alice Andersen', text: 'Updated flow after Bob’s comments:', pictures: ['checkout-flow.png'] },
    { ms: day(10, 5), who: SELF, text: 'Looks good. Let’s walk through it in Thursday’s review.', reactions: [{ emoji: '❤️', count: 2, mine: false }] },
  ];
}

interface ChatSeed {
  chat: ConversationIdentity;
  drafts: Draft[];
  coverage: CoverageRange[];
  /** The last capture of the chat; omitted: one full run that reached the beginning. */
  session?: Partial<Omit<SessionRecord, 'counters'>> & { counters?: Partial<SessionCounters> };
}

function span(drafts: Draft[]): { oldest: number; newest: number } {
  const times = drafts.map((d) => d.ms);
  return { oldest: Math.min(...times), newest: Math.max(...times) };
}

function seeds(): ChatSeed[] {
  const design = designReview();
  const alice = filler(CHATS.alice, ['Alice Andersen', SELF], at(2026, 2, 2, 9, 0), at(2026, 12, 11, 16, 0), 412, 21, 0.05);
  const release = filler(CHATS.release, ['Alice Andersen', 'Bob Brown', 'Dana Dimitrov', SELF], at(2026, 11, 24, 14, 0), at(2026, 11, 24, 15, 0), 36, 31, 0.08);
  const support = filler(CHATS.support, ['Bob Brown', 'Carla Costa', 'Erik Eriksen', SELF], at(2026, 4, 6, 8, 0), at(2026, 12, 10, 18, 0), 286, 41, 0.12);
  const bob = filler(CHATS.bob, ['Bob Brown', SELF], at(2026, 6, 15, 9, 0), at(2026, 12, 9, 17, 0), 164, 51, 0.06);
  // Project Alpha: a long history with a stretch missing, and a full-history capture that stopped.
  const alphaPeople = ['Alice Andersen', 'Bob Brown', 'Carla Costa', 'Dana Dimitrov', 'Erik Eriksen', SELF];
  const alphaOld = filler(CHATS.alpha, alphaPeople, at(2025, 3, 14, 9, 0), at(2025, 6, 2, 17, 0), 520, 61, 0.1);
  const alphaNew = filler(CHATS.alpha, alphaPeople, at(2025, 8, 19, 9, 0), at(2026, 12, 11, 17, 30), 2411, 62, 0.1);
  const alpha = [...alphaOld, ...alphaNew];
  const whole = (drafts: Draft[]): CoverageRange[] => [{ ...span(drafts), reachedBeginning: true }];
  return [
    { chat: CHATS.design, drafts: design, coverage: whole(design) },
    {
      chat: CHATS.alpha,
      drafts: alpha,
      coverage: [
        { ...span(alphaOld), reachedBeginning: false },
        { ...span(alphaNew), reachedBeginning: false },
      ],
      session: {
        status: 'stopped',
        stopReason: 'interrupted',
        startedAt: new Date(at(2026, 12, 11, 18, 5)).toISOString(),
        endedAt: new Date(at(2026, 12, 11, 20, 47)).toISOString(),
        counters: { uniqueSeen: alpha.length, inserted: alpha.length, oldestSortKey: span(alphaOld).oldest, newestSortKey: span(alphaNew).newest },
      },
    },
    { chat: CHATS.alice, drafts: alice, coverage: whole(alice) },
    { chat: CHATS.release, drafts: release, coverage: whole(release) },
    { chat: CHATS.support, drafts: support, coverage: whole(support) },
    { chat: CHATS.bob, drafts: bob, coverage: [{ ...span(bob), reachedBeginning: false }], session: { status: 'completed', stopReason: 'max-duration' } },
  ];
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * The same picture as other bytes, so it is archived as a picture of its own: a PNG text chunk
 * with a number, before the closing IEND chunk. Gives the other chats their screenshots.
 */
function variant(png: Uint8Array, n: number): Uint8Array {
  const text = new TextEncoder().encode(`Comment\0${n}`);
  const chunk = new Uint8Array(12 + text.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, text.length);
  chunk.set([0x74, 0x45, 0x58, 0x74], 4);
  chunk.set(text, 8);
  view.setUint32(8 + text.length, crc32(chunk.subarray(4, 8 + text.length)));
  const end = png.length - 12;
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, end));
  out.set(chunk, end);
  out.set(png.subarray(end), end + chunk.length);
  return out;
}

function base64Bytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Writes every made-up chat, its pictures and its last capture into this origin's archive. */
async function seed(pictureList: Picture[]): Promise<Record<string, number>> {
  const repository = await ArchiveRepository.open();
  const pictures = new Map<string, { id: string; bytes: Uint8Array; picture: Picture }>();
  for (const picture of pictureList) {
    const bytes = base64Bytes(picture.base64);
    pictures.set(picture.name, { id: await sha256Hex(bytes), bytes, picture });
  }
  const bases = [...pictures.values()];
  const all = seeds();
  let made = 0;
  for (const name of all.flatMap((item) => item.drafts.flatMap((draft) => draft.pictures ?? []))) {
    if (pictures.has(name)) continue;
    const base = bases[made % bases.length];
    if (!base) break;
    const bytes = variant(base.bytes, ++made);
    pictures.set(name, { id: await sha256Hex(bytes), bytes, picture: base.picture });
  }
  const counts: Record<string, number> = {};
  for (const [index, item] of all.entries()) {
    const sessionId = `store-session-${index + 1}`;
    const messages = item.drafts.sort((a, b) => a.ms - b.ms).map((draft) => observation(item.chat, draft, pictures));
    const newest = messages[messages.length - 1]?.sortKey ?? null;
    const oldest = messages[0]?.sortKey ?? null;
    const startedAt = item.session?.startedAt ?? new Date((newest ?? Date.now()) + 20 * MINUTE).toISOString();
    const endedAt = item.session?.endedAt ?? new Date(Date.parse(startedAt) + 6 * MINUTE).toISOString();
    const used = new Set(messages.flatMap((m) => m.attachments.map((a) => a.imageId).filter((id): id is string => Boolean(id))));
    const counters: SessionCounters = {
      ...emptyCounters(),
      imagesSaved: used.size,
      passes: Math.ceil(messages.length / 6),
      uniqueSeen: messages.length,
      inserted: messages.length,
      oldestSortKey: oldest,
      newestSortKey: newest,
      ...item.session?.counters,
    };
    const session: SessionRecord = {
      sessionId,
      conversationKey: item.chat.conversationKey,
      conversationTitle: item.chat.title,
      mode: 'full',
      rescan: false,
      status: 'completed',
      stopReason: 'reached-top',
      error: null,
      resumeOf: null,
      captureFrom: null,
      tabId: null,
      startedAt,
      updatedAt: endedAt,
      endedAt,
      warnings: [],
      extractorVersion: EXTRACTOR_VERSION,
      ...item.session,
      counters,
    };
    await repository.createSession(session);
    const images = [...pictures.values()]
      .filter((p) => used.has(p.id))
      .map((p) =>
        toStoredImage(item.chat.conversationKey, { imageId: p.id, mimeType: 'image/png', byteLength: p.bytes.byteLength, width: p.picture.width, height: p.picture.height, method: 'fetch' }, p.bytes, {
          sessionId,
          nowIso: endedAt,
        }),
      );
    if (images.length > 0) await repository.putImages(item.chat.conversationKey, images);
    for (let i = 0; i < messages.length; i += 250) {
      await repository.upsertObservations({ conversation: item.chat, messages: messages.slice(i, i + 250), sessionId, now: new Date(endedAt) });
    }
    await repository.mergeCoverage(item.chat.conversationKey, item.coverage);
    if (session.status === 'completed') {
      await repository.recordRunEnd(item.chat.conversationKey, { sessionId, mode: 'full', at: endedAt, newestSortKey: newest, continuesFrom: null });
    }
    counts[item.chat.title ?? item.chat.conversationKey] = messages.length;
  }
  return counts;
}

/** Addresses of the pages a screenshot shows. */
const pages = {
  conversation: (key: string) => `/archive.html${routeHash({ view: 'conversation', key })}`,
  conversations: () => `/archive.html${routeHash({ view: 'home', section: 'conversations' })}`,
  pdf: (key: string) => `/save.html${saveTargetHash({ kind: 'conversation', conversationKey: key, choices: { format: 'pdf', content: { ...FULL_CONTENT } }, range: { from: null, to: null } })}`,
};

/** The SVG of each named icon from the extension's own set, for the images to draw. */
const icons = (names: IconName[]): Record<string, string> => Object.fromEntries(names.map((name) => [name, icon(name, 24).outerHTML]));

Object.assign(window, { storeHarness: { seed, pages, icons, chats: CHATS, DAY } });
