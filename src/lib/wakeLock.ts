/**
 * Safe Screen Wake Lock controller (`navigator.wakeLock`)
 * - Strictly wrapped in try/catch for older Android WebViews where Wake Lock API is unavailable.
 * - Automatically re-acquires the lock on `visibilitychange` when returning to the app.
 */

const WAKE_LOCK_PREF_KEY = 'ims_v4_wake_lock';

type WakeLockSentinelLike = {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
};

let activeSentinel: WakeLockSentinelLike | null = null;
let controllerInitialized = false;

export function isWakeLockSupported(): boolean {
  try {
    return (
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      typeof (navigator as Navigator & { wakeLock?: { request?: unknown } }).wakeLock?.request === 'function'
    );
  } catch {
    return false;
  }
}

export function getWakeLockPreference(): boolean {
  try {
    return localStorage.getItem(WAKE_LOCK_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export async function acquireWakeLock(): Promise<boolean> {
  if (!isWakeLockSupported()) return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;

  try {
    if (activeSentinel && !activeSentinel.released) return true;
    const nav = navigator as Navigator & {
      wakeLock: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    const sentinel = await nav.wakeLock.request('screen');
    activeSentinel = sentinel;
    try {
      sentinel.addEventListener?.('release', () => {
        if (activeSentinel === sentinel) {
          activeSentinel = null;
        }
      });
    } catch {
      // ignore older WebView listener quirks
    }
    return true;
  } catch {
    // Gracefully ignore NotAllowedError, battery saver blocks, or unsupported WebViews
    activeSentinel = null;
    return false;
  }
}

export async function releaseWakeLock(): Promise<void> {
  const sentinel = activeSentinel;
  activeSentinel = null;
  if (!sentinel) return;
  try {
    await sentinel.release();
  } catch {
    // ignore
  }
}

export async function setWakeLockPreference(enabled: boolean): Promise<boolean> {
  try {
    localStorage.setItem(WAKE_LOCK_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }

  if (enabled) {
    return acquireWakeLock();
  }
  await releaseWakeLock();
  return false;
}

/**
 * Initializes global visibility-aware Wake Lock re-acquisition.
 * Returns a cleanup callback suitable for `useEffect`.
 */
export function initWakeLockController(): () => void {
  if (typeof document === 'undefined' || controllerInitialized) {
    return () => undefined;
  }
  controllerInitialized = true;

  if (getWakeLockPreference()) {
    void acquireWakeLock();
  }

  const onVisibilityChange = () => {
    try {
      if (document.visibilityState === 'visible') {
        if (getWakeLockPreference()) {
          void acquireWakeLock();
        }
      } else {
        void releaseWakeLock();
      }
    } catch {
      // never throw on visibility transition
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    controllerInitialized = false;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    void releaseWakeLock();
  };
}
