import { createClient } from '@supabase/supabase-js';
import { emitAuthRejected, isExplicitAuthRejection } from './offlineSession';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.warn('Supabase env vars missing — set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY');
}

export const supabase = createClient(SUPABASE_URL || '', SUPABASE_ANON_KEY || '', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'ims_v4_supabase_auth',
  },
});

async function getValidAccessToken(): Promise<{ token: string | null; rejectedReason?: string }> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  const expiresAtMs = session?.expires_at ? session.expires_at * 1000 : 0;

  // If token exists and has > 45s left, use it directly
  if (session?.access_token && (!expiresAtMs || expiresAtMs - Date.now() > 45_000)) {
    return { token: session.access_token };
  }

  // Otherwise attempt one silent refresh
  try {
    const { data: refreshed, error } = await supabase.auth.refreshSession();
    if (refreshed?.session?.access_token) {
      return { token: refreshed.session.access_token };
    }
    if (error && isExplicitAuthRejection(error)) {
      return { token: null, rejectedReason: error.message || 'invalid_grant' };
    }
  } catch (err) {
    if (isExplicitAuthRejection(err)) {
      return { token: null, rejectedReason: 'invalid_grant' };
    }
  }

  // Fallback to existing token if still present (e.g., transient offline)
  return { token: session?.access_token || null };
}

async function callEdgeFunction<T = Record<string, unknown>>(
  fnName: 'auth-login' | 'staff-actions' | 'submit-exam' | 'library-search',
  payload: Record<string, unknown>,
  requireAuth = false
): Promise<T & { ok: boolean; msg?: string; auth?: boolean; code?: string }> {
  const buildHeaders = (token?: string | null): Record<string, string> => {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
    };
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  };

  let token: string | null = null;
  if (requireAuth) {
    const resolved = await getValidAccessToken();
    if (resolved.rejectedReason) {
      emitAuthRejected(resolved.rejectedReason);
      return {
        ok: false,
        auth: true,
        code: 'invalid_grant',
        msg: 'تم إنهاء جلسة الدخول من الخادم — يرجى تسجيل الدخول مرة أخرى',
      } as T & { ok: boolean; msg: string; auth: boolean; code: string };
    }
    token = resolved.token;
    if (!token) {
      return {
        ok: false,
        auth: true,
        msg: 'تعذّر التحقق من الجلسة حالياً — تأكد من الاتصال بالإنترنت أو أعد تسجيل الدخول',
      } as T & { ok: boolean; msg: string; auth: boolean };
    }
  }

  const doPost = async (bearer: string | null) => {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
      method: 'POST',
      headers: buildHeaders(bearer),
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({ ok: false, msg: 'استجابة غير صالحة من الخادم' }))) as T & {
      ok: boolean;
      msg?: string;
      auth?: boolean;
      code?: string;
    };
    return { res, json };
  };

  const first = await doPost(token);

  // Explicit account disable / ban rejection (403 auth:true or code: account_disabled) -> wipe immediately
  if (
    requireAuth &&
    isExplicitAuthRejection({
      status: first.res.status,
      code: first.json?.code,
      auth: first.json?.auth,
      msg: first.json?.msg,
    })
  ) {
    emitAuthRejected(first.json?.msg || 'account_disabled');
    return first.json;
  }

  // On transient 401/expired JWT, silently refresh once and retry transparently
  if (requireAuth && (first.res.status === 401 || first.json?.auth === true)) {
    try {
      const { data: refreshed, error } = await supabase.auth.refreshSession();
      if (refreshed?.session?.access_token) {
        const retry = await doPost(refreshed.session.access_token);
        if (
          isExplicitAuthRejection({
            status: retry.res.status,
            code: retry.json?.code,
            auth: retry.json?.auth,
            msg: retry.json?.msg,
          })
        ) {
          emitAuthRejected(retry.json?.msg || 'account_disabled');
        }
        return retry.json;
      }
      if (error && isExplicitAuthRejection(error)) {
        emitAuthRejected(error.message || 'invalid_grant');
      }
    } catch (err) {
      if (isExplicitAuthRejection(err)) {
        emitAuthRejected('invalid_grant');
      }
    }
  }

  return first.json;
}

export function callAuthLogin<T = Record<string, unknown>>(payload: Record<string, unknown>) {
  return callEdgeFunction<T>('auth-login', payload, false);
}

export function callAuthLoginAuthed<T = Record<string, unknown>>(payload: Record<string, unknown>) {
  return callEdgeFunction<T>('auth-login', payload, true);
}

export function callStaffAction<T = Record<string, unknown>>(payload: Record<string, unknown>) {
  return callEdgeFunction<T>('staff-actions', payload, true);
}

export function callSubmitExam<T = Record<string, unknown>>(payload: Record<string, unknown>) {
  return callEdgeFunction<T>('submit-exam', payload, true);
}

export function callLibrarySearch<T = Record<string, unknown>>(payload: Record<string, unknown>) {
  return callEdgeFunction<T>('library-search', payload, true);
}
