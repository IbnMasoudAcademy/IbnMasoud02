import { createClient } from '@supabase/supabase-js';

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

async function callEdgeFunction<T = Record<string, unknown>>(
  fnName: 'auth-login' | 'staff-actions' | 'submit-exam',
  payload: Record<string, unknown>,
  requireAuth = false
): Promise<T & { ok: boolean; msg?: string; auth?: boolean }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: SUPABASE_ANON_KEY,
  };

  if (requireAuth) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      return { ok: false, auth: true, msg: 'انتهت جلسة الدخول، يرجى إعادة تسجيل الدخول' } as T & {
        ok: boolean;
        msg: string;
        auth: boolean;
      };
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({ ok: false, msg: 'استجابة غير صالحة من الخادم' }));
  return json;
}

export function callAuthLogin<T = Record<string, unknown>>(payload: Record<string, unknown>) {
  return callEdgeFunction<T>('auth-login', payload, false);
}

export function callStaffAction<T = Record<string, unknown>>(payload: Record<string, unknown>) {
  return callEdgeFunction<T>('staff-actions', payload, true);
}

export function callSubmitExam<T = Record<string, unknown>>(payload: Record<string, unknown>) {
  return callEdgeFunction<T>('submit-exam', payload, true);
}
