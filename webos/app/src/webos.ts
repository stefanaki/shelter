// What the TV app gets from webOS when the page runs inside the launcher app.

type Bridge = {
  onservicecallback: (msg: string) => void;
  call: (uri: string, params: string) => void;
};

declare global {
  interface Window {
    PalmServiceBridge?: new () => Bridge;
  }
}

export const KEY = {
  LEFT: 37,
  UP: 38,
  RIGHT: 39,
  DOWN: 40,
  ENTER: 13,
  BACK: 461,
  ESCAPE: 27, // Back in a desktop browser while developing
  SPACE: 32, // play/pause in a desktop browser
  PLAY: 415,
  PAUSE: 19,
  PLAY_PAUSE: 10252,
  STOP: 413,
  REWIND: 412,
  FAST_FORWARD: 417,
} as const;

export const BACK_KEYS: readonly number[] = [KEY.BACK, KEY.ESCAPE];

export const isWebOS = () => typeof window.PalmServiceBridge === "function";

// A bridge must stay referenced, or its subscription or reply is lost.
const subscriptions: Bridge[] = [];
const recent: Bridge[] = [];

function luna(
  uri: string,
  params: object,
  onMessage?: (msg: Record<string, unknown>) => void,
): Bridge | null {
  if (!window.PalmServiceBridge) return null;
  const bridge = new window.PalmServiceBridge();
  bridge.onservicecallback = (raw) => {
    try {
      onMessage?.(JSON.parse(raw) as Record<string, unknown>);
    } catch {
      /* not JSON */
    }
  };
  bridge.call(uri, JSON.stringify(params));
  return bridge;
}

/**
 * Keep the screensaver away while the app is open: the TV asks before starting it
 * (after ~3.5 min idle) and we say no. Verified on webOS 22.
 */
export function blockScreensaver(clientName = "shelter"): void {
  const sub = luna(
    "luna://com.webos.service.tvpower/power/registerScreenSaverRequest",
    { subscribe: true, clientName },
    (msg) => {
      if (msg.timestamp === undefined) return;
      const reply = luna(
        "luna://com.webos.service.tvpower/power/responseScreenSaverRequest",
        {
          clientName,
          ack: false,
          timestamp: msg.timestamp,
        },
      );
      if (reply) recent.push(reply);
      recent.splice(0, Math.max(0, recent.length - 8));
    },
  );
  if (sub) subscriptions.push(sub);
}
