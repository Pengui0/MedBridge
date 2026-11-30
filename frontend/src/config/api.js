/**
 * Centralized API configuration.
 * Import API_BASE from here — never hardcode localhost in page components.
 */
export const API_BASE = import.meta.env?.VITE_API_URL || 'http://localhost:8000';

/**
 * Authenticated fetch — automatically attaches the Supabase session token.
 * Usage: await apiFetch('/api/symptom/assess', { method: 'POST', body: JSON.stringify(data) })
 */
export async function apiFetch(path, options = {}) {
  const { supabase } = await import('../lib/supabase.js');
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });

  if (res.status === 401) {
    // Try to refresh the token before giving up
    const { data: { session: refreshed } } = await supabase.auth.refreshSession();
    if (refreshed?.access_token) {
      const retryHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${refreshed.access_token}`,
        ...(options.headers || {}),
      };
      return fetch(`${API_BASE}${path}`, { ...options, headers: retryHeaders });
    }
    // Refresh also failed — now sign out
    await supabase.auth.signOut();
    window.location.href = '/login';
    throw new Error('Session expired. Please log in again.');
  }

  return res;
}
