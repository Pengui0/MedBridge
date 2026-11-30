import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import MedicalIntakeModal from './components/MedicalIntakeModal';
import { Component } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { VoiceProvider } from './context/VoiceContext';
import Navbar from './components/Navbar';
import VoiceHubDock from './components/VoiceHubDock';
import Landing from './pages/Landing';
import VoiceCareHub from './pages/VoiceCareHub';
import VoiceSymptomIntake from './pages/VoiceSymptomIntake';
import HealthCompanion from './pages/HealthCompanion';
import DeadZoneMap from './pages/DeadZoneMap';
import GovDashboard from './pages/GovDashboard';
import { CareChainView, MoodTracker, Medications, Telemedicine, HealthTimeline, Login, DoctorLogin, GovLogin, DoctorProfileSetup, ClinicalTriage, GovernmentAnalytics } from './pages/AllPages';
import Diagnostics from './pages/Diagnostics';
import DoctorDashboard from './pages/DoctorDashboard';
class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { hasError: false, error: null }; }
  static getDerivedStateFromError(error) { return { hasError: true, error }; }
  componentDidCatch(error, info) { console.error('MedBridge error:', error, info); }
  render() {
    if (this.state.hasError) return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', padding: '40px 20px', textAlign: 'center' }}>
        <div style={{ fontSize: 48, marginBottom: 20 }}>⚕️</div>
        <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 12 }}>Something went wrong</div>
        <div style={{ fontSize: 15, color: 'var(--ink-2)', marginBottom: 24, maxWidth: 400 }}>
          {this.state.error?.message || 'An unexpected error occurred. Please try refreshing the page.'}
        </div>
        <button className="btn btn-primary" onClick={() => { this.setState({ hasError: false, error: null }); window.location.href = '/'; }}>
          Return home
        </button>
      </div>
    );
    return this.props.children;
  }
}

function Protected({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="loading-screen"><div className="spinner"></div></div>;
  if (!user) return <Navigate to="/login" replace/>;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace/>;
  return children;
}

function AppRoutes() {
  const { user } = useAuth();

  function homeRedirect() {
    if (!user) return <Landing/>;
    if (user.role === 'government') return <Navigate to="/gov" replace/>;
    if (user.role === 'doctor') {
      if (!user.profileComplete) return <Navigate to="/doctor-setup" replace/>;
      return <Navigate to="/telemedicine" replace/>;
    }
    return <Navigate to="/voice" replace/>;
  }

  if (user && user.role === 'citizen' && !user.profileComplete) {
    return <MedicalIntakeModal onComplete={() => { window.location.replace('/voice'); }} />;
  }
  if (user && user.role === 'citizen' && window.location.pathname === '/symptoms' && !user.profileComplete) {
    return null;
  }

  return (
    <div className="app">
      {/* Floating bubbles */}
      <div className="bubble-container" style={{ zIndex: 0, pointerEvents: 'none' }}>
        <div className="bubble"></div><div className="bubble"></div><div className="bubble"></div>
        <div className="bubble"></div><div className="bubble"></div><div className="bubble"></div>
        <div className="bubble"></div><div className="bubble"></div><div className="bubble"></div>
        <div className="bubble"></div><div className="bubble"></div><div className="bubble"></div>
      </div>
      {user && <Navbar/>}
      <main className={user ? 'main-content' : ''}>
        <Routes>
          <Route path="/" element={homeRedirect()}/>
          <Route path="/login" element={user ? <Navigate to="/" replace/> : <Login/>}/>
          <Route path="/doctor-login" element={user ? <Navigate to="/" replace/> : <DoctorLogin/>}/>
          <Route path="/gov-login"    element={user ? <Navigate to="/" replace/> : <GovLogin/>}/>
          <Route path="/voice"       element={<Protected><ErrorBoundary><VoiceCareHub/></ErrorBoundary></Protected>}/>
          <Route path="/symptoms"    element={<Protected><ErrorBoundary><VoiceSymptomIntake/></ErrorBoundary></Protected>}/>
          <Route path="/companion"   element={<Protected><ErrorBoundary><HealthCompanion/></ErrorBoundary></Protected>}/>
          <Route path="/care-chain"  element={<Protected><ErrorBoundary><CareChainView/></ErrorBoundary></Protected>}/>
          <Route path="/mood"        element={<Protected><ErrorBoundary><MoodTracker/></ErrorBoundary></Protected>}/>
          <Route path="/diagnostics" element={<Protected><ErrorBoundary><Diagnostics/></ErrorBoundary></Protected>}/>
          <Route path="/medications" element={<Protected><ErrorBoundary><Medications/></ErrorBoundary></Protected>}/>
          <Route path="/telemedicine"element={<Protected><ErrorBoundary><Telemedicine/></ErrorBoundary></Protected>}/>
          <Route path="/doctor-setup"element={<Protected roles={['doctor']}><ErrorBoundary><DoctorProfileSetup/></ErrorBoundary></Protected>}/>
          <Route path="/timeline"    element={<Protected><ErrorBoundary><HealthTimeline/></ErrorBoundary></Protected>}/>
          <Route path="/triage"      element={<Protected><ErrorBoundary><VoiceSymptomIntake/></ErrorBoundary></Protected>}/>
          <Route path="/classic-triage" element={<Protected><ErrorBoundary><ClinicalTriage/></ErrorBoundary></Protected>}/>
          <Route path="/gov-analytics" element={<Protected roles={['government']}><ErrorBoundary><GovernmentAnalytics/></ErrorBoundary></Protected>}/>
          <Route path="/map"         element={<Protected><ErrorBoundary><DeadZoneMap/></ErrorBoundary></Protected>}/>
          <Route path="/gov"         element={<Protected roles={['government']}><ErrorBoundary><GovDashboard/></ErrorBoundary></Protected>}/>
          <Route path="/doctor"      element={<Protected roles={['doctor']}><ErrorBoundary><DoctorDashboard/></ErrorBoundary></Protected>}/>
          <Route path="*"            element={<Navigate to="/" replace/>}/>
        </Routes>
      </main>
      {user && <VoiceHubDock/>}
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <VoiceProvider>
          <ErrorBoundary>
            <AppRoutes/>
          </ErrorBoundary>
        </VoiceProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
