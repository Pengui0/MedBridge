import { useState, useRef, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useVoice } from '../context/VoiceContext';
import { VOICE_LANGUAGES } from '../utils/languages';
import { supabase } from '../lib/supabase';
import MedicalProfilePanel from './Medicalprofilepanel';
import MedicalIntakeModal from './MedicalIntakeModal';

const NAV_CITIZEN = [
  { to: '/voice', label: 'Voice Hub' },
  { to: '/symptoms', label: 'Symptoms' },
  { to: '/companion', label: 'Companion' },
  { to: '/telemedicine', label: 'Consult' },
  { to: '/medications', label: 'Meds' },
  { to: '/care-chain', label: 'Care Chain' },
  { to: '/timeline', label: 'History' },
  { to: '/diagnostics', label: 'Scans' },
  { to: '/mood', label: 'Mood' },
  { to: '/map', label: 'Map' },
];
const NAV_GOV = [
  { to: '/gov', label: 'Dashboard' },
  { to: '/gov-analytics', label: 'Analytics' },
  { to: '/map', label: 'Dead Zone Map' },
];
const NAV_DOCTOR = [
  { to: '/telemedicine', label: 'Teleconsult Portal' },
  { to: '/doctor', label: 'Scan Reviews' },
  { to: '/companion', label: 'Companion' },
  { to: '/map', label: 'Map' },
];

export default function Navbar() {
  const { user: authUser } = useAuth();
  const [theme, setTheme] = useState('dark'); // default until Supabase loads

  // Load theme from Supabase on mount
  useEffect(() => {
    if (!authUser?.id) return;
    async function loadTheme() {
      const { data } = await supabase
        .from('user_settings')
        .select('theme')
        .eq('user_id', authUser.id)
        .maybeSingle();
      if (data?.theme) setTheme(data.theme);
    }
    loadTheme();
  }, [authUser?.id]);

  // Apply theme to DOM and save to Supabase
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    if (!authUser?.id) return;
    supabase.from('user_settings').upsert(
      { user_id: authUser.id, theme },
      { onConflict: 'user_id' }
    );
  }, [theme, authUser?.id]);

  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark');

  const { user, logout } = useAuth();
  const { language, setLanguage } = useVoice() || { language: 'en-IN', setLanguage: () => {} };
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [showMedicalProfile, setShowMedicalProfile] = useState(false);
  const [showMedicalIntake, setShowMedicalIntake] = useState(false);
  const [doctorInRoom, setDoctorInRoom] = useState(false);
  const dropdownRef = useRef(null);
  const logoutInProgressRef = useRef(false);
  const links = user?.role === 'government' ? NAV_GOV : user?.role === 'doctor' ? NAV_DOCTOR : NAV_CITIZEN;
  const initials = user?.name ? user.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() : 'U';

  // Poll Supabase every 5s — check if any booking for this patient is live-call
  useEffect(() => {
    if (!user || user.role === 'doctor' || user.role === 'government') return;
    async function check() {
      try {
        const { data } = await supabase
          .from('bookings')
          .select('id')
          .eq('patient_id', user.id)
          .eq('status', 'live-call')
          .limit(1);
        setDoctorInRoom(!!(data && data.length > 0));
      } catch {}
    }
    check();
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, [user]);

  // Click-outside to close profile dropdown
  useEffect(() => {
    if (!profileOpen) return;
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [profileOpen]);

  async function handleLogout(e) {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (logoutInProgressRef.current) return;
    logoutInProgressRef.current = true;
    setProfileOpen(false);
    setMobileOpen(false);
    await logout();
    window.location.replace('/login');
  }
  function openMedicalProfile() { setShowMedicalProfile(true); setProfileOpen(false); }
  function openMedicalIntake() { setShowMedicalIntake(true); setProfileOpen(false); }
  function openDoctorProfileEdit() {
    setProfileOpen(false);
    navigate('/telemedicine?doctorView=edit');
  }

  return (
    <>
      <nav className="navbar">
        <div className="navbar-inner">
          <NavLink to="/" className="navbar-logo">
            <div className="navbar-logo-mark">
              <svg viewBox="0 0 24 24" fill="none" strokeWidth="2.5">
                <path d="M12 22C6.477 22 2 17.523 2 12S6.477 2 12 2s10 4.477 10 10-4.477 10-10 10z" stroke="white"/>
                <path d="M12 8v8M8 12h8" stroke="white" strokeLinecap="round"/>
              </svg>
            </div>
            MedBridge
          </NavLink>

          <div className="navbar-links">
            {links.map(l => (
              <NavLink key={l.to} to={l.to}
                className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                {l.label}
              </NavLink>
            ))}
          </div>

          <div className="navbar-actions">
            <select
              aria-label="Global Voice Language"
              value={language}
              onChange={e => setLanguage(e.target.value)}
              style={{
                padding: '5px 10px',
                borderRadius: 99,
                border: '1px solid var(--border)',
                background: 'var(--surface-2)',
                color: 'var(--ink-2)',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {VOICE_LANGUAGES.map(l => (
                <option key={l.code} value={l.code}>{l.nativeLabel}</option>
              ))}
            </select>
            <div style={{ position: 'relative' }} ref={dropdownRef}>
              <div className="navbar-avatar" onClick={() => setProfileOpen(p => !p)} title="Profile">
                {initials}
              </div>
              {profileOpen && (
                <div className="profile-dropdown">
                  <div className="profile-dropdown-user">
                    <div className="profile-name">{user?.name}</div>
                    <div className="profile-email">{user?.email}</div>
                    <div style={{ marginTop: 8 }}>
                      <span className={`badge badge-${user?.role === 'government' ? 'blue' : 'teal'}`}>
                        {user?.role === 'government' ? 'Government' : user?.role === 'doctor' ? 'Doctor' : 'Citizen'}
                      </span>
                    </div>
                  </div>
                  <button className="dropdown-item" onClick={toggleTheme} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {theme === 'dark' ? (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" strokeLinecap="round"/></svg>
                    ) : (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" strokeLinecap="round" strokeLinejoin="round"/></svg>
                    )}
                    {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                  </button>
                  {user?.role === 'doctor' ? (
                    <>
                      <button className="dropdown-item" onClick={() => { setProfileOpen(false); navigate('/telemedicine'); }}>
                        View doctor portal
                      </button>
                      <button className="dropdown-item" onClick={openDoctorProfileEdit}>
                        Edit doctor profile
                      </button>
                    </>
                  ) : (
                    <>
                      <button className="dropdown-item" onClick={openMedicalProfile}>
                        View health profile
                      </button>
                      <button className="dropdown-item" onClick={openMedicalIntake}>
                        Edit health profile
                      </button>
                    </>
                  )}
                  <button type="button" className="dropdown-item danger" onPointerDown={handleLogout} onClick={handleLogout}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" strokeWidth="2" stroke="currentColor">
                      <path d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    Sign out
                  </button>
                </div>
              )}
            </div>
            <div className="navbar-hamburger" onClick={() => setMobileOpen(p => !p)}>
              <div className="hamburger-line" style={{ transform: mobileOpen ? 'rotate(45deg) translate(5px,5px)' : 'none' }}></div>
              <div className="hamburger-line" style={{ opacity: mobileOpen ? 0 : 1 }}></div>
              <div className="hamburger-line" style={{ transform: mobileOpen ? 'rotate(-45deg) translate(5px,-5px)' : 'none' }}></div>
            </div>
          </div>
        </div>
      </nav>

      {showMedicalProfile && (
        <MedicalProfilePanel
          onClose={() => setShowMedicalProfile(false)}
          onEdit={() => { setShowMedicalIntake(true); setShowMedicalProfile(false); }}
        />
      )}
      {showMedicalIntake && (
        <MedicalIntakeModal
          onComplete={() => setShowMedicalIntake(false)}
        />
      )}
      {mobileOpen && (
        <div className="mobile-menu">
          {links.map(l => (
            <NavLink key={l.to} to={l.to}
              className={({ isActive }) => `mobile-nav-link${isActive ? ' active' : ''}`}
              onClick={() => setMobileOpen(false)}>
              {l.label}
            </NavLink>
          ))}
          <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <button type="button" className="mobile-nav-link" style={{ color: 'var(--red)', cursor: 'pointer', background: 'none', border: 'none', textAlign: 'left', width: '100%' }}
              onPointerDown={handleLogout} onClick={handleLogout}>Sign out</button>
          </div>
        </div>
      )}
    </>
  );
}
