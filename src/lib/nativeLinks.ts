import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

function isDirectSystemIntentUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.startsWith('tel:') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('whatsapp:') ||
    lower.includes('wa.me/') ||
    lower.includes('api.whatsapp.com/')
  );
}

/**
 * Opens external URLs cleanly across Web & Android Capacitor:
 * - `tel:`, `mailto:`, `wa.me`, `whatsapp:`: launches the native Phone/WhatsApp app directly outside WebView.
 * - `https://` web resources (YouTube, PDF, NotebookLM): uses `@capacitor/browser` Custom Tabs on native Android,
 *   or opens a safe new tab (`noopener,noreferrer`) on Web.
 */
export async function openExternalUrl(rawUrl?: string | null): Promise<void> {
  const url = String(rawUrl ?? '').trim();
  if (!url) return;

  const lower = url.toLowerCase();
  if (lower.startsWith('tel:') || lower.startsWith('mailto:')) {
    window.location.href = url;
    return;
  }

  if (!Capacitor.isNativePlatform()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }

  // On Android native: hand off WhatsApp intents outside WebView
  if (isDirectSystemIntentUrl(url)) {
    try {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    } catch {
      // Fall back to Browser.open which triggers Android App Links
    }
  }

  try {
    await Browser.open({ url, toolbarColor: '#0F5132' });
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
