import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { CapacitorUpdater, type BundleInfo } from '@capgo/capacitor-updater';

export const OTA_VERSION_URL =
  'https://ibnmasoudacademy.github.io/IbnMasoud02/ota/version.json';

export const DEFAULT_APK_RELEASE_URL =
  'https://github.com/IbnMasoudAcademy/IbnMasoud02/releases/download/latest/ibn-masoud-academy.apk';

export const OTA_CHECK_THROTTLE_MS = 30 * 60 * 1000; // 30 minutes
export const OTA_FETCH_TIMEOUT_MS = 8_000; // 8 seconds

const LAST_CHECK_STORAGE_KEY = 'ims_v4_ota_last_check_at';
const FAILED_VERSION_STORAGE_KEY = 'ims_v4_ota_failed_version';

export interface OtaVersionManifest {
  version: string;
  bundleUrl: string;
  minNativeVersionCode?: number;
  apkUrl?: string;
  releasedAt?: string;
  notes?: string;
}

export type OtaReadyUpdate = {
  kind: 'ready';
  bundleId: string;
  version: string;
  notes: string;
};

export type OtaNativeRequiredUpdate = {
  kind: 'native_required';
  apkUrl: string;
  notes: string;
  remoteVersion: string;
  minNativeVersionCode: number;
  currentNativeVersionCode: number;
};

export type OtaUpdateState =
  | { kind: 'idle' }
  | OtaReadyUpdate
  | OtaNativeRequiredUpdate;

export type OtaCheckResult =
  | OtaUpdateState
  | { kind: 'up_to_date'; currentVersion: string }
  | {
      kind: 'skipped';
      reason:
        | 'not_native'
        | 'offline'
        | 'throttled'
        | 'failed_version'
        | 'invalid_manifest'
        | 'error';
    };

export interface ParsedOtaVersion {
  major: number;
  minor: number;
  patch: number;
  build: number;
}

let appReadyNotified = false;
let timedExamActive = false;
let lastCheckMemoryTs = 0;
let activeCheckPromise: Promise<OtaCheckResult> | null = null;

/**
 * Returns the build-time web bundle version injected by Vite (`__APP_OTA_VERSION__`).
 */
export function getAppOtaVersion(): string {
  try {
    if (typeof __APP_OTA_VERSION__ === 'string' && __APP_OTA_VERSION__.trim()) {
      return __APP_OTA_VERSION__.trim();
    }
  } catch {
    // Fallback if evaluated outside Vite (e.g. unit test runner)
  }
  return '4.2.0';
}

/**
 * Parses `major.minor.patch[+build]` version strings (ignoring optional leading `v` or prerelease tag).
 */
export function parseOtaVersion(raw?: string | null): ParsedOtaVersion | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  if (!cleaned) return null;

  const plusIdx = cleaned.indexOf('+');
  const corePart = (plusIdx >= 0 ? cleaned.slice(0, plusIdx) : cleaned).split('-')[0];
  const buildPart = plusIdx >= 0 ? cleaned.slice(plusIdx + 1).trim() : '';

  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(corePart);
  if (!match) return null;

  const major = Number(match[1]);
  const minor = match[2] !== undefined ? Number(match[2]) : 0;
  const patch = match[3] !== undefined ? Number(match[3]) : 0;

  let build = 0;
  if (buildPart) {
    const buildMatch = /^(\d+)/.exec(buildPart);
    if (!buildMatch) return null;
    build = Number(buildMatch[1]);
  }

  if (
    !Number.isFinite(major) ||
    !Number.isFinite(minor) ||
    !Number.isFinite(patch) ||
    !Number.isFinite(build)
  ) {
    return null;
  }

  return { major, minor, patch, build };
}

/**
 * Compares two OTA versions numerically (`major.minor.patch+build`).
 * Returns `1` if `remote > current`, `-1` if `remote < current`, `0` if equal or unparseable.
 */
export function compareOtaVersions(remote: string, current: string): number {
  const r = parseOtaVersion(remote);
  if (!r) return 0;
  const c = parseOtaVersion(current);
  if (!c) return 1;

  if (r.major !== c.major) return r.major > c.major ? 1 : -1;
  if (r.minor !== c.minor) return r.minor > c.minor ? 1 : -1;
  if (r.patch !== c.patch) return r.patch > c.patch ? 1 : -1;
  if (r.build !== c.build) return r.build > c.build ? 1 : -1;
  return 0;
}

/**
 * Appends a version cache-buster query param to `bundle.zip` URL so CDN/HTTP caches
 * never return a stale archive while keeping the URL deterministic for Range resume.
 */
export function buildVersionedBundleUrl(bundleUrl: string, version: string): string {
  const separator = bundleUrl.includes('?') ? '&' : '?';
  return `${bundleUrl}${separator}v=${encodeURIComponent(version)}`;
}

function getLastCheckTimestamp(): number {
  let stored = 0;
  try {
    const raw = localStorage.getItem(LAST_CHECK_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) stored = parsed;
    }
  } catch {
    // ignore storage errors
  }
  return Math.max(lastCheckMemoryTs, stored);
}

function setLastCheckTimestamp(ts: number): void {
  lastCheckMemoryTs = ts;
  try {
    localStorage.setItem(LAST_CHECK_STORAGE_KEY, String(ts));
  } catch {
    // ignore storage errors
  }
}

function getFailedOtaVersion(): string {
  try {
    return localStorage.getItem(FAILED_VERSION_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function setFailedOtaVersion(version: string): void {
  try {
    if (version) {
      localStorage.setItem(FAILED_VERSION_STORAGE_KEY, version);
    } else {
      localStorage.removeItem(FAILED_VERSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function isValidHttpsUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url.trim());
}

/**
 * CRITICAL ANTI-BRICK ROLLBACK SIGNAL:
 * Must be called immediately on native app startup BEFORE any network requests.
 * If a future OTA bundle ever fails to load/execute within 10s, `@capgo/capacitor-updater`
 * automatically rolls back to the previous working bundle.
 */
export function notifyOtaAppReady(): void {
  if (!Capacitor.isNativePlatform() || appReadyNotified) return;
  appReadyNotified = true;

  void CapacitorUpdater.notifyAppReady().catch(() => undefined);

  // Non-blocking: record if a previously attempted OTA bundle rolled back so we don't re-download it in a loop
  void CapacitorUpdater.getFailedUpdate()
    .then((failed) => {
      const failedVer = failed?.bundle?.version;
      if (failedVer && failedVer !== 'builtin' && failedVer !== 'unknown') {
        setFailedOtaVersion(failedVer);
      }
    })
    .catch(() => undefined);
}

/**
 * Synchronizes timed-exam protection with the native updater layer:
 * - While a timed exam (`TimedExamRunner`) is active: sets a `kill` delay condition so even
 *   briefly switching apps or locking the phone CANNOT trigger `installNext()` / WebView reload.
 * - When no timed exam is active: clears any delay condition so queued `next()` updates apply smoothly.
 */
export async function syncOtaExamGuard(active: boolean): Promise<void> {
  timedExamActive = active;
  if (!Capacitor.isNativePlatform()) return;

  try {
    if (active) {
      await CapacitorUpdater.setMultiDelay({
        delayConditions: [{ kind: 'kill' }],
      });
    } else {
      await CapacitorUpdater.cancelDelay();
    }
  } catch {
    // Ignore native delay errors cleanly
  }
}

export function isOtaTimedExamActive(): boolean {
  return timedExamActive;
}

/**
 * Removes old unused OTA bundles from local device storage to preserve student phone space.
 * Never deletes `builtin`, the currently active bundle, or the queued `next` bundle.
 */
export async function cleanupUnusedOtaBundles(
  activeBundleId?: string,
  keepBundleId?: string
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  try {
    const [listRes, currentRes, nextBundle] = await Promise.all([
      CapacitorUpdater.list(),
      activeBundleId ? Promise.resolve(null) : CapacitorUpdater.current().catch(() => null),
      keepBundleId ? Promise.resolve(null) : CapacitorUpdater.getNextBundle().catch(() => null),
    ]);

    const protectedIds = new Set<string>(['builtin']);
    if (activeBundleId) protectedIds.add(activeBundleId);
    if (currentRes?.bundle?.id) protectedIds.add(currentRes.bundle.id);
    if (keepBundleId) protectedIds.add(keepBundleId);
    if (nextBundle?.id) protectedIds.add(nextBundle.id);

    const bundles: BundleInfo[] = Array.isArray(listRes?.bundles) ? listRes.bundles : [];
    for (const bundle of bundles) {
      if (!bundle?.id || protectedIds.has(bundle.id)) continue;
      if (
        bundle.status === 'downloading' ||
        bundle.status === 'deleted' ||
        bundle.status === 'deleting'
      ) {
        continue;
      }
      try {
        await CapacitorUpdater.delete({ id: bundle.id });
      } catch {
        // Ignore individual bundle deletion errors
      }
    }
  } catch {
    // Never disrupt UX on storage cleanup error
  }
}

/**
 * Checks whether a valid downloaded OTA bundle is already queued via `next()` and ready to apply.
 */
export async function getPendingOtaUpdate(): Promise<OtaReadyUpdate | null> {
  if (!Capacitor.isNativePlatform()) return null;

  try {
    const [currentRes, nextBundle] = await Promise.all([
      CapacitorUpdater.current(),
      CapacitorUpdater.getNextBundle(),
    ]);

    if (
      nextBundle &&
      nextBundle.id &&
      nextBundle.id !== 'builtin' &&
      nextBundle.id !== currentRes?.bundle?.id &&
      (nextBundle.status === 'success' || nextBundle.status === 'pending')
    ) {
      return {
        kind: 'ready',
        bundleId: nextBundle.id,
        version: nextBundle.version,
        notes: '',
      };
    }
  } catch {
    // ignore
  }
  return null;
}

async function fetchRemoteManifest(): Promise<OtaVersionManifest | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), OTA_FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(`${OTA_VERSION_URL}?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;

    const payload = (await response.json()) as Partial<OtaVersionManifest> | null;
    if (
      !payload ||
      typeof payload.version !== 'string' ||
      !payload.version.trim() ||
      !isValidHttpsUrl(payload.bundleUrl)
    ) {
      return null;
    }

    return {
      version: payload.version.trim(),
      bundleUrl: payload.bundleUrl.trim(),
      minNativeVersionCode:
        typeof payload.minNativeVersionCode === 'number' &&
        Number.isFinite(payload.minNativeVersionCode)
          ? payload.minNativeVersionCode
          : undefined,
      apkUrl: isValidHttpsUrl(payload.apkUrl) ? payload.apkUrl.trim() : DEFAULT_APK_RELEASE_URL,
      releasedAt: typeof payload.releasedAt === 'string' ? payload.releasedAt : undefined,
      notes: typeof payload.notes === 'string' ? payload.notes.trim() : '',
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function runOtaCheck(force = false): Promise<OtaCheckResult> {
  if (!Capacitor.isNativePlatform()) {
    return { kind: 'skipped', reason: 'not_native' };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const pending = await getPendingOtaUpdate();
    return pending || { kind: 'skipped', reason: 'offline' };
  }

  const now = Date.now();
  if (!force && now - getLastCheckTimestamp() < OTA_CHECK_THROTTLE_MS) {
    const pending = await getPendingOtaUpdate();
    return pending || { kind: 'skipped', reason: 'throttled' };
  }

  try {
    const remote = await fetchRemoteManifest();
    if (!remote) {
      const pending = await getPendingOtaUpdate();
      return pending || { kind: 'skipped', reason: 'invalid_manifest' };
    }

    // Record throttle timestamp only after a successful online manifest fetch
    setLastCheckTimestamp(Date.now());

    // 1) Native APK compatibility gate (`minNativeVersionCode`)
    let nativeVersionCode = 0;
    try {
      const info = await CapApp.getInfo();
      const parsedBuild = Number(info?.build);
      if (Number.isFinite(parsedBuild) && parsedBuild > 0) {
        nativeVersionCode = parsedBuild;
      }
    } catch {
      // ignore if native info unavailable
    }

    if (
      nativeVersionCode > 0 &&
      typeof remote.minNativeVersionCode === 'number' &&
      nativeVersionCode < remote.minNativeVersionCode
    ) {
      return {
        kind: 'native_required',
        apkUrl: remote.apkUrl || DEFAULT_APK_RELEASE_URL,
        notes: remote.notes || '',
        remoteVersion: remote.version,
        minNativeVersionCode: remote.minNativeVersionCode,
        currentNativeVersionCode: nativeVersionCode,
      };
    }

    // 2) Avoid re-downloading a bundle version that previously crashed & rolled back
    const failedVer = getFailedOtaVersion();
    if (failedVer && failedVer === remote.version) {
      return { kind: 'skipped', reason: 'failed_version' };
    }

    // 3) Resolve currently active bundle version (`CapacitorUpdater.current()` or `__APP_OTA_VERSION__`)
    const currentRes = await CapacitorUpdater.current();
    const activeBundleId = currentRes?.bundle?.id || 'builtin';
    const currentBundleVer = currentRes?.bundle?.version;
    const activeVersion =
      activeBundleId !== 'builtin' &&
      currentBundleVer &&
      currentBundleVer !== 'builtin' &&
      currentBundleVer !== 'unknown'
        ? currentBundleVer
        : getAppOtaVersion();

    if (compareOtaVersions(remote.version, activeVersion) <= 0) {
      // Clear stale failed version marker once we've moved past it
      if (failedVer && compareOtaVersions(activeVersion, failedVer) > 0) {
        setFailedOtaVersion('');
      }
      void cleanupUnusedOtaBundles(activeBundleId);
      return { kind: 'up_to_date', currentVersion: activeVersion };
    }

    // 4) Reuse already-downloaded matching bundle if present locally
    const listRes = await CapacitorUpdater.list().catch(() => ({ bundles: [] as BundleInfo[] }));
    const alreadyDownloaded = (listRes.bundles || []).find(
      (b) =>
        b &&
        b.id !== 'builtin' &&
        b.id !== activeBundleId &&
        b.version === remote.version &&
        (b.status === 'success' || b.status === 'pending')
    );

    if (alreadyDownloaded) {
      await CapacitorUpdater.next({ id: alreadyDownloaded.id });
      if (timedExamActive) {
        await syncOtaExamGuard(true);
      }
      void cleanupUnusedOtaBundles(activeBundleId, alreadyDownloaded.id);
      return {
        kind: 'ready',
        bundleId: alreadyDownloaded.id,
        version: remote.version,
        notes: remote.notes || '',
      };
    }

    // 5) Silent background download + safe next-launch activation
    const downloaded = await CapacitorUpdater.download({
      url: buildVersionedBundleUrl(remote.bundleUrl, remote.version),
      version: remote.version,
    });

    await CapacitorUpdater.next({ id: downloaded.id });
    if (timedExamActive) {
      await syncOtaExamGuard(true);
    }

    // Free space by removing older unused bundles
    void cleanupUnusedOtaBundles(activeBundleId, downloaded.id);

    return {
      kind: 'ready',
      bundleId: downloaded.id,
      version: remote.version,
      notes: remote.notes || '',
    };
  } catch {
    return { kind: 'skipped', reason: 'error' };
  }
}

/**
 * Checks the self-hosted GitHub Pages OTA endpoint and silently downloads any newer bundle.
 * No-op on Web/PWA; deduplicates concurrent calls; throttled to max once every 30 minutes.
 */
export function checkForOtaUpdate(options?: { force?: boolean }): Promise<OtaCheckResult> {
  if (!Capacitor.isNativePlatform()) {
    return Promise.resolve({ kind: 'skipped', reason: 'not_native' });
  }
  if (activeCheckPromise) {
    return activeCheckPromise;
  }

  activeCheckPromise = runOtaCheck(Boolean(options?.force)).finally(() => {
    activeCheckPromise = null;
  });

  return activeCheckPromise;
}

/**
 * Immediately activates a downloaded OTA bundle (reloads WebView in ~1s).
 * Strictly refuses to reload if a timed exam (`TimedExamRunner`) is currently active.
 */
export async function applyOtaUpdateNow(bundleId: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !bundleId || timedExamActive) {
    return false;
  }

  try {
    await CapacitorUpdater.cancelDelay().catch(() => undefined);
    await CapacitorUpdater.set({ id: bundleId });
    return true;
  } catch {
    return false;
  }
}
