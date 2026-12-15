/** Messages between the service worker and its offscreen page, which holds the captured Teams tabs. */
export type HolderCommand =
  | { target: 'offscreen'; type: 'list' }
  | { target: 'offscreen'; type: 'hold'; tabId: number; streamId: string }
  | { target: 'offscreen'; type: 'release'; tabId: number };

/** The tabs held after the command, or why a tab could not be held. */
export type HolderReply = { ok: true; tabs: number[] } | { ok: false; error: string };

/** Sent by the offscreen page when Edge ended a capture by itself (the tab closed, for example). */
export interface HolderEnded {
  type: 'held-tabs/ended';
  tabs: number[];
}

export function isHolderCommand(value: unknown): value is HolderCommand {
  return !!value && typeof value === 'object' && (value as { target?: unknown }).target === 'offscreen';
}

export function isHolderEnded(value: unknown): value is HolderEnded {
  return !!value && typeof value === 'object' && (value as { type?: unknown }).type === 'held-tabs/ended' && Array.isArray((value as { tabs?: unknown }).tabs);
}
