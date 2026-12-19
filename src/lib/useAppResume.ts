import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { supabase } from './supabase';

const RESUME_DEBOUNCE_MS = 1500;

/**
 * Automatically resyncs session, Supabase Realtime socket, and view state
 * whenever the app returns from background (`appStateChange`), tab regains focus (`visibilitychange`),
 * or network connectivity returns (`online`), with a 1.5s debounce to prevent request bursts.
 */
export function useAppResume(onResume: () => void | Promise<void>, enabled = true): void {
  const callbackRef = useRef(onResume);
  callbackRef.current = onResume;

  useEffect(() => {
    if (!enabled) return;
    let timerId: number | null = null;
    let disposed = false;

    const scheduleResume = () => {
      if (disposed) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(async () => {
        timerId = null;
        if (disposed) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

        try {
          // Verify/refresh Supabase JWT session & wake Realtime socket before fetching missed records
          await supabase.auth.getSession();
          if (typeof supabase.realtime?.connect === 'function') {
            supabase.realtime.connect();
          }
        } catch {
          // Proceed cleanly even if session check encountered transient error
        }

        if (!disposed) {
          try {
            await callbackRef.current();
          } catch {
            // Swallow transient resume sync failures gracefully
          }
        }
      }, RESUME_DEBOUNCE_MS);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        scheduleResume();
      }
    };

    const handleOnline = () => {
      scheduleResume();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    let capListener: Promise<{ remove: () => Promise<void> }> | null = null;
    if (Capacitor.isNativePlatform()) {
      capListener = CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          scheduleResume();
        }
      });
    }

    return () => {
      disposed = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      if (capListener) {
        void capListener.then((h) => h.remove()).catch(() => undefined);
      }
    };
  }, [enabled]);
}
