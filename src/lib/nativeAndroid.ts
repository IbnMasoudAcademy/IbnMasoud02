import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Keyboard } from '@capacitor/keyboard';
import { LocalNotifications } from '@capacitor/local-notifications';
import { toast } from 'sonner';
import type { ThemeMode } from './theme';

const STUDY_REMINDER_NOTIF_ID = 41001;
const STUDY_REMINDER_PREF_KEY = 'ims_v4_daily_local_notif';

/**
 * Syncs Android StatusBar background color, icon contrast style,
 * and disables WebView overlay so top bars never collide with system icons.
 */
export async function syncNativeStatusBar(theme: ThemeMode): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    if (theme === 'dark') {
      await StatusBar.setBackgroundColor({ color: '#0C1310' });
      await StatusBar.setStyle({ style: Style.Dark });
    } else {
      await StatusBar.setBackgroundColor({ color: '#FAFBF9' });
      await StatusBar.setStyle({ style: Style.Light });
    }
  } catch {
    // Ignore on platforms where StatusBar API is unavailable
  }
}

/**
 * Smoothly scrolls focused inputs/textareas into view when Android soft keyboard opens.
 */
export function scrollInputIntoView(el: HTMLElement | null | undefined): void {
  if (!el) return;
  window.setTimeout(() => {
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch {
      // ignore
    }
  }, 140);
}

let keyboardAssistBound = false;

export function setupKeyboardScrollAssist(): () => void {
  if (!Capacitor.isNativePlatform() || keyboardAssistBound) {
    return () => undefined;
  }
  keyboardAssistBound = true;

  const handleShow = () => {
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
      scrollInputIntoView(active);
    }
  };

  const listeners: Promise<{ remove: () => Promise<void> }>[] = [
    Keyboard.addListener('keyboardWillShow', handleShow),
    Keyboard.addListener('keyboardDidShow', handleShow),
  ];

  return () => {
    keyboardAssistBound = false;
    listeners.forEach((p) => {
      void p.then((h) => h.remove()).catch(() => undefined);
    });
  };
}

/**
 * Centralized Android hardware back button dispatcher:
 * 1. Close any open non-protected Dialog / Drawer / Bottom Sheet first.
 * 2. Delegate to the currently active view handler (sub-screen / non-home tab / exam confirmation).
 * 3. On root screen: show "اضغط رجوع مرة أخرى للخروج" and call App.exitApp() only on second tap within 2s.
 */
type BackHandlerFn = () => boolean;
const backHandlers: BackHandlerFn[] = [];
let backButtonWired = false;
let lastExitTapAt = 0;

function tryCloseOpenDialog(): boolean {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"]'));
  if (dialogs.length === 0) return false;

  const topDialog = dialogs[dialogs.length - 1];
  // Respect protected dialogs (e.g., CredentialsModal with preventOutsideClose)
  if (topDialog.getAttribute('data-prevent-outside-close') === 'true') {
    toast.info('يرجى حفظ البيانات وإغلاق النافذة من زر الإغلاق بالأسفل');
    return true;
  }

  const closeBtn = topDialog.querySelector<HTMLButtonElement>('button[aria-label="إغلاق"]');
  if (closeBtn) {
    closeBtn.click();
    return true;
  }

  // Fallback: dispatch Escape key to close Radix Dialog cleanly
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}

export function initAndroidBackButton(): () => void {
  if (!Capacitor.isNativePlatform() || backButtonWired) {
    return () => undefined;
  }
  backButtonWired = true;

  const subPromise = CapApp.addListener('backButton', () => {
    // 1) Close open modal/drawer first
    if (tryCloseOpenDialog()) {
      lastExitTapAt = 0;
      return;
    }

    // 2) Try latest registered view back handler (sub-screens / non-home tab / active exam guard)
    for (let i = backHandlers.length - 1; i >= 0; i--) {
      try {
        if (backHandlers[i]()) {
          lastExitTapAt = 0;
          return;
        }
      } catch {
        // continue
      }
    }

    // 3) Root screen: require double-tap within 2 seconds before exiting app
    const now = Date.now();
    if (now - lastExitTapAt <= 2000) {
      void CapApp.exitApp();
    } else {
      lastExitTapAt = now;
      toast.info('اضغط رجوع مرة أخرى للخروج', { duration: 2000 });
    }
  });

  return () => {
    backButtonWired = false;
    void subPromise.then((h) => h.remove()).catch(() => undefined);
  };
}

/**
 * Registers a view-level back handler while the component is mounted.
 * Return `true` if the back press was handled (navigated back), or `false` to fall through to exit confirmation.
 */
export function useAndroidBackHandler(handler: BackHandlerFn, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    backHandlers.push(handler);
    return () => {
      const idx = backHandlers.lastIndexOf(handler);
      if (idx >= 0) backHandlers.splice(idx, 1);
    };
  }, [handler, enabled]);
}

/**
 * Gentle opt-in Local Notifications for daily review or upcoming exam reminders (Android/iOS native).
 */
export function isDailyStudyReminderEnabled(): boolean {
  try {
    return localStorage.getItem(STUDY_REMINDER_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export async function requestLocalNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const current = await LocalNotifications.checkPermissions();
    if (current.display === 'granted') return true;
    const requested = await LocalNotifications.requestPermissions();
    return requested.display === 'granted';
  } catch {
    return false;
  }
}

export async function toggleDailyStudyReminder(enable: boolean, hour = 20, minute = 0): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    toast.info('تذكيرات الإشعارات المحلية متاحة داخل تطبيق الأندرويد المثبّت');
    return false;
  }

  try {
    if (!enable) {
      await LocalNotifications.cancel({ notifications: [{ id: STUDY_REMINDER_NOTIF_ID }] });
      localStorage.setItem(STUDY_REMINDER_PREF_KEY, '0');
      toast.info('تم إيقاف تذكير المراجعة اليومي');
      return false;
    }

    const granted = await requestLocalNotificationPermission();
    if (!granted) {
      toast.error('يرجى السماح بالإشعارات من إعدادات الهاتف لتفعيل تذكير المراجعة اليومي');
      return false;
    }

    await LocalNotifications.cancel({ notifications: [{ id: STUDY_REMINDER_NOTIF_ID }] });
    await LocalNotifications.schedule({
      notifications: [
        {
          id: STUDY_REMINDER_NOTIF_ID,
          title: 'تذكير المراجعة اليومية — أكاديمية ابن مسعود',
          body: 'خصّص 15 دقيقة الآن لمراجعة دروسك والحفاظ على سلسلة المداومة 🌿',
          schedule: {
            on: { hour, minute },
            repeats: true,
            allowWhileIdle: true,
          },
        },
      ],
    });
    localStorage.setItem(STUDY_REMINDER_PREF_KEY, '1');
    toast.success('تم تفعيل تذكير المراجعة اليومي الساعة 8:00 مساءً');
    return true;
  } catch {
    toast.error('تعذّر جدولة الإشعار المحلي على الجهاز');
    return false;
  }
}

export async function scheduleExamReminderNotification(
  examId: string,
  examTitle: string,
  triggerAtIso: string
): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  const triggerMs = new Date(triggerAtIso).getTime();
  if (Number.isNaN(triggerMs) || triggerMs <= Date.now() + 60_000) return false;

  try {
    const granted = await requestLocalNotificationPermission();
    if (!granted) return false;

    // Deterministic positive 32-bit int ID from examId
    let hash = 0;
    for (let i = 0; i < examId.length; i++) {
      hash = (hash * 31 + examId.charCodeAt(i)) | 0;
    }
    const notifId = 50000 + (Math.abs(hash) % 40000);
    const remindAt = new Date(Math.max(Date.now() + 30_000, triggerMs - 30 * 60_000));

    await LocalNotifications.cancel({ notifications: [{ id: notifId }] });
    await LocalNotifications.schedule({
      notifications: [
        {
          id: notifId,
          title: 'تنبيه امتحان — أكاديمية ابن مسعود',
          body: `اقترب موعد امتحان «${examTitle}» — استعد للدخول من تبويب امتحان.`,
          schedule: { at: remindAt, allowWhileIdle: true },
        },
      ],
    });
    toast.success(`تم ضبط تذكير قبل امتحان «${examTitle}»`);
    return true;
  } catch {
    return false;
  }
}
