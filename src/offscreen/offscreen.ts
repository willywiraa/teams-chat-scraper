/**
 * Holds the captures that keep a Teams tab drawn while another tab is in front. A service worker
 * cannot hold a media stream, so this hidden page does. Nothing reads the picture: the stream has
 * no video element, recorder or other consumer, and is asked for as small and as rarely as Edge allows.
 */
import { isHolderCommand, type HolderCommand, type HolderEnded, type HolderReply } from './messages';

const held = new Map<number, MediaStream>();
const tabs = (): number[] => [...held.keys()];

function release(tabId: number): void {
  for (const track of held.get(tabId)?.getTracks() ?? []) track.stop();
  held.delete(tabId);
}

async function hold(tabId: number, streamId: string): Promise<void> {
  // Video only: capturing a tab's sound would mute it for the user.
  const video = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId, maxWidth: 64, maxHeight: 64, maxFrameRate: 1 } };
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: video as unknown as MediaTrackConstraints });
  release(tabId);
  held.set(tabId, stream);
  // `ended` fires only when Edge ends the capture, not after release().
  stream.getVideoTracks()[0]?.addEventListener('ended', () => {
    if (held.get(tabId) !== stream) return;
    held.delete(tabId);
    void chrome.runtime.sendMessage({ type: 'held-tabs/ended', tabs: tabs() } satisfies HolderEnded).catch(() => undefined);
  });
}

async function handle(command: HolderCommand): Promise<HolderReply> {
  if (command.type === 'hold') await hold(command.tabId, command.streamId);
  if (command.type === 'release') release(command.tabId);
  return { ok: true, tabs: tabs() };
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse: (reply: HolderReply) => void) => {
  // Only the service worker, which is no tab, commands this page.
  if (sender.id !== chrome.runtime.id || sender.tab || !isHolderCommand(message)) return false;
  handle(message).then(sendResponse, (error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  return true;
});
