/**
 * AuthContext — Supabase Auth v2 integration.
 */
import { createContext, useContext, useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { apiFetch } from '../config/api.js';

const AuthContext = createContext(null);

export function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export async function getDoctorRegistry() {
  const { data } = await supabase.from('doctors').select('*').order('created_at', { ascending: false });
  return data || [];
}

export async function upsertDoctor(profile) {
  await supabase.from('doctors').upsert(profile, { onConflict: 'id' });
}

function buildUserFromAuth(authUser) {
  if (!authUser) return null;
  const meta = authUser.user_metadata || {};
  return {
    id: authUser.id,
    name: meta.name || authUser.email?.split('@')[0] || 'User',
    email: authUser.email || '',
    role: meta.role || 'citizen',
    profileComplete: meta.profile_complete || false,
  };
}

async function buildUserFromDB(authUser) {
  const base = buildUserFromAuth(authUser);
  console.log('[Auth] buildUserFromDB: using auth data as base, querying profile...');
  try {
    // Try to get profile from DB but don't wait forever
    const profilePromise = supabase
      .from('users')
      .select('role, profile_complete, name')
      .eq('id', authUser.id)
      .maybeSingle();
    
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Profile query timeout')), 10000)
    );
    
    const { data: profile } = await Promise.race([profilePromise, timeoutPromise]);
    
    if (profile) {
      console.log('[Auth] Profile found in DB');
      return {
        ...base,
        role: profile.role || base.role,
        profileComplete: profile.profile_complete ?? base.profileComplete,
        name: profile.name || base.name,
      };
    }
  } catch (e) {
    console.warn('[Auth] Profile query failed/timed out (non-fatal):', e.message);
  }
  console.log('[Auth] Using auth data only');
  return base;
}

function writeProfileRow(authUser, name, role) {
  const userRole = role || authUser.user_metadata?.role || 'citizen';
  const displayName = name || authUser.user_metadata?.name || authUser.email?.split('@')[0] || 'User';

  // Single upsert — password:'' satisfies legacy NOT NULL constraint.
  // Supabase Auth owns real passwords; this field is irrelevant for auth.
  async function ensureUserRow() {
    const { error } = await supabase.from('users').upsert({
      id: authUser.id,
      name: displayName,
      email: authUser.email,
      role: userRole,
      profile_complete: false,
      password: '',
    }, { onConflict: 'id' });
    if (error) throw error;
  }

  ensureUserRow()
    .then(() => {
      if (userRole !== 'doctor') return;
      const initials = displayName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
      supabase.from('doctors').upsert({
        id: authUser.id,
        name: displayName,
        specialty: 'General Physician',
        category: 'General',
        experience: 0,
        fee: 0,
        bio: '',
        languages: [],
        available_slots: [],
        rating: null,
        consultations: 0,
        online: false,
        busy: false,
        avatar: initials,
      }, { onConflict: 'id' }).then(({ error: docErr }) => {
        if (docErr) console.warn('Doctor row write failed (non-fatal):', docErr.message);
      });
    })
    .catch(e => console.warn('Profile row write failed (non-fatal):', e.message));
}

async function saveProfileRow(authUser, name, role) {
  const userRole = role || authUser.user_metadata?.role || 'citizen';
  const displayName = name || authUser.user_metadata?.name || authUser.email?.split('@')[0] || 'User';

  const res = await apiFetch('/api/auth/profile', {
    method: 'POST',
    body: JSON.stringify({
      user_id: authUser.id,
      name: displayName,
      email: authUser.email,
      role: userRole,
    }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || 'Profile save failed.');
  }

  if (userRole !== 'doctor') return;
  const initials = displayName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const { error: docErr } = await supabase.from('doctors').upsert({
    id: authUser.id,
    name: displayName,
    specialty: 'General Physician',
    category: 'General',
    experience: 0,
    fee: 0,
    bio: '',
    languages: [],
    available_slots: [],
    rating: null,
    consultations: 0,
    online: false,
    busy: false,
    avatar: initials,
  }, { onConflict: 'id' });
  if (docErr) throw docErr;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const isLoggingOut = useRef(false);
  const lastBuiltUserId = useRef(null); // prevents duplicate DB fetches per session

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!mounted) return;
      if (session?.user) {
        lastBuiltUserId.current = session.user.id;
        const userData = await buildUserFromDB(session.user);
        if (mounted) setUser(userData);
      }
      if (mounted) setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!mounted) return;
      if (isLoggingOut.current) return;

      if (event === 'SIGNED_OUT' || !session) {
        lastBuiltUserId.current = null;
        setUser(null);
        return;
      }

      // TOKEN_REFRESHED: session rotated but user data didn't change — skip DB round-trip
      if (event === 'TOKEN_REFRESHED') return;

      if (event === 'SIGNED_IN' && session?.user) {
        // getSession() already fired for this user on initial load — don't double-fetch
        if (lastBuiltUserId.current === session.user.id) return;
        lastBuiltUserId.current = session.user.id;
        const userData = await buildUserFromDB(session.user);
        if (mounted && !isLoggingOut.current) setUser(userData);
      }
    });

    return () => { mounted = false; subscription.unsubscribe(); };
  }, []);

  async function login(email, password) {
    if (!validateEmail(email)) throw new Error('Please enter a valid email address.');
    if (password.length < 6) throw new Error('Password must be at least 6 characters.');

    console.log('[Auth] Login attempt:', email);

    // Wrap with 10s timeout
    const loginPromise = supabase.auth.signInWithPassword({
      email: email.toLowerCase().trim(),
      password,
    });
    
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Login request timed out. Check your internet connection.')), 10000)
    );
    
    const { data, error } = await Promise.race([loginPromise, timeoutPromise]);

    if (error) {
      console.error('[Auth] Login error:', error.message);
      if (error.message.includes('Invalid login credentials')) throw new Error('Incorrect email or password.');
      throw new Error(error.message);
    }

    console.log('[Auth] Auth succeeded, building user...');
    const userData = await buildUserFromDB(data.user);
    setUser(userData);
    console.log('[Auth] Login complete:', userData.email);
    return userData;
  }

  async function register(name, email, password, role) {
    if (!name.trim()) throw new Error('Please enter your name.');
    if (!validateEmail(email)) throw new Error('Please enter a valid email address.');
    if (password.length < 6) throw new Error('Password must be at least 6 characters.');

    console.log('[Auth] Register attempt:', email, 'role:', role);

    // Wrap with 10s timeout
    const registerPromise = supabase.auth.signUp({
      email: email.toLowerCase().trim(),
      password,
      options: { data: { name: name.trim(), role } },
    });
    
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Registration request timed out. Check your internet connection.')), 10000)
    );
    
    const { data, error } = await Promise.race([registerPromise, timeoutPromise]);

    if (error) {
      console.error('[Auth] Register error:', error.message);
      if (error.status === 422 || error.message?.includes('already registered')) {
        throw new Error('An account with this email already exists. Please sign in instead.');
      }
      throw new Error(error.message);
    }

    if (!data.user) throw new Error('Signup failed. Please try again.');

    console.log('[Auth] User registered, creating profile...');
    try {
      await saveProfileRow(data.user, name.trim(), role);
    } catch (profileError) {
      await supabase.auth.signOut().catch(() => {});
      throw profileError;
    }

    const userData = {
      id: data.user.id,
      name: name.trim(),
      email: email.toLowerCase().trim(),
      role,
      profileComplete: false,
    };
    setUser(userData);
    console.log('[Auth] Registration complete');
    return userData;
  }

  async function updateUser(patch) {
    const updated = { ...user, ...patch };
    setUser(updated);
    const dbPatch = {};
    if (patch.profileComplete !== undefined) dbPatch.profile_complete = patch.profileComplete;
    if (patch.name) dbPatch.name = patch.name;
    if (Object.keys(dbPatch).length > 0) {
      supabase.from('users').update(dbPatch).eq('id', user.id).then(({ error }) => {
        if (error) console.warn('updateUser DB write failed:', error.message);
      });
    }
    if (patch.profileComplete !== undefined) {
      await supabase.auth.updateUser({ data: { profile_complete: patch.profileComplete } });
    }
    return updated;
  }

  async function logout() {
    isLoggingOut.current = true;
    const currentUser = user;
    try {
      setUser(null);
      lastBuiltUserId.current = null;

      if (currentUser?.role === 'doctor' && currentUser?.id) {
        supabase.from('doctors').update({ online: false }).eq('id', currentUser.id).then(() => {});
      }

      const signOut = supabase.auth.signOut({ scope: 'local' });
      await Promise.race([
        signOut,
        new Promise(resolve => setTimeout(resolve, 1200)),
      ]).catch(() => {});

      try {
        Object.keys(window.localStorage)
          .filter(key => key.startsWith('sb-') && key.endsWith('-auth-token'))
          .forEach(key => window.localStorage.removeItem(key));
      } catch {}
    } finally {
      isLoggingOut.current = false;
    }
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() { return useContext(AuthContext); }
