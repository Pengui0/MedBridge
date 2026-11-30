import React, { useRef, useState, useEffect } from 'react';
import { motion, useInView, useScroll, useTransform, animate } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, Users, Clock, ArrowDown, Brain,
  Phone, ArrowRight, Map, ShieldAlert, Navigation, Video,
  PieChart, Heart, Globe, CheckCircle, Zap
} from 'lucide-react';

function CountUp({ to, from = 0, duration = 2.5, suffix = '', prefix = '', decimals = 0 }) {
  const ref = useRef(null);
  const isInView = useInView(ref, { once: true, margin: '-50px' });
  const [value, setValue] = useState(from);
  useEffect(() => {
    if (!isInView) return;
    const ctrl = animate(from, to, { duration, ease: 'easeOut', onUpdate: v => setValue(v) });
    return () => ctrl.stop();
  }, [isInView, from, to, duration]);
  return <span ref={ref}>{prefix}{value.toFixed(decimals)}{suffix}</span>;
}

const fadeUp = {
  hidden: { opacity: 0, y: 60 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.9, ease: [0.16, 1, 0.3, 1] } },
};
const fadeLeft = {
  hidden: { opacity: 0, x: -80 },
  visible: { opacity: 1, x: 0, transition: { duration: 0.9, ease: [0.16, 1, 0.3, 1] } },
};
const fadeRight = {
  hidden: { opacity: 0, x: 80 },
  visible: { opacity: 1, x: 0, transition: { duration: 0.9, ease: [0.16, 1, 0.3, 1] } },
};
const scaleUp = {
  hidden: { opacity: 0, scale: 0.78, y: 30 },
  visible: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.7, ease: [0.16, 1, 0.3, 1] } },
};
const stagger = (d = 0.13) => ({
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: d } },
});

const S = {
  page: { fontFamily: "'Inter',sans-serif", background: '#f5f6f8', color: '#0c1220', overflowX: 'hidden' },
  nav: { position: 'fixed', top: 0, left: 0, right: 0, zIndex: 50, background: 'rgba(255,255,255,0.88)', backdropFilter: 'blur(14px)', borderBottom: '1px solid #e4e8f0', padding: '14px 32px' },
  navInner: { maxWidth: 1200, margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  logo: { display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', fontWeight: 700, fontSize: 22, color: '#0c1220' },
  navLink: { color: '#374357', textDecoration: 'none', fontSize: 14, fontWeight: 500, padding: '6px 12px', borderRadius: 8, transition: 'background 0.2s' },
  btnPrimary: { background: '#187E5F', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 24px', fontWeight: 600, fontSize: 15, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, boxShadow: '0 6px 24px rgba(24,126,95,0.28)' },
  btnOutline: { background: 'transparent', color: '#187E5F', border: '1.5px solid #187E5F', borderRadius: 10, padding: '11px 24px', fontWeight: 600, fontSize: 15, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 },
  hero: { position: 'relative', minHeight: '100vh', display: 'flex', alignItems: 'center', overflow: 'hidden', paddingTop: 80 },
  heroBg: { position: 'absolute', inset: 0, zIndex: 1 },
  heroBgImg: { width: '100%', height: '100%', objectFit: 'cover' },
  heroOverlay: { position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(245,246,248,0.97) 0%, rgba(245,246,248,0.88) 40%, rgba(245,246,248,0.5) 70%, rgba(245,246,248,0.1) 100%)' },
  heroContent: { position: 'relative', zIndex: 10, maxWidth: 1200, margin: '0 auto', padding: '80px 32px', display: 'flex', alignItems: 'center', gap: 60 },
  heroLeft: { flex: 1, maxWidth: 560 },
  heroPill: { display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 14px', background: '#e0f0ea', border: '1px solid #7dbfa8', borderRadius: 999, fontSize: 12.5, fontWeight: 600, color: '#00381F', letterSpacing: 0.3, marginBottom: 28 },
  heroDot: { width: 6, height: 6, background: '#187E5F', borderRadius: '50%' },
  heroTitle: { fontSize: 'clamp(44px,5vw,72px)', fontWeight: 700, lineHeight: 1.05, letterSpacing: -2, color: '#0c1220', marginBottom: 24 },
  heroTitleAccent: { color: '#187E5F', fontStyle: 'italic' },
  heroDesc: { fontSize: 18, color: '#374357', lineHeight: 1.75, marginBottom: 40, maxWidth: 480 },
  heroCtaRow: { display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 48 },
  heroStats: { display: 'flex', gap: 32, flexWrap: 'wrap' },
  heroStatNum: { fontSize: 30, fontWeight: 700, color: '#0c1220', letterSpacing: -0.5, lineHeight: 1 },
  heroStatLabel: { fontSize: 13, color: '#6b7a95', marginTop: 4 },
  heroRight: { flex: 1, display: 'flex', justifyContent: 'center' },
  heroCard: { background: '#fff', border: '1px solid #e4e8f0', borderRadius: 20, padding: 28, boxShadow: '0 20px 60px rgba(0,0,0,0.1)', minWidth: 280 },
  section: { padding: '100px 32px' },
  sectionLight: { padding: '100px 32px', background: '#fff' },
  sectionTeal: { padding: '88px 32px', background: 'linear-gradient(145deg,#043a31,#187E5F)', color: '#fff' },
  container: { maxWidth: 1200, margin: '0 auto' },
  eyebrow: { fontSize: 11, fontWeight: 700, letterSpacing: 2, textTransform: 'uppercase', color: '#187E5F', marginBottom: 12, display: 'block' },
  sectionTitle: { fontSize: 'clamp(32px,4vw,48px)', fontWeight: 700, color: '#0c1220', letterSpacing: -1, lineHeight: 1.1, marginBottom: 16 },
  sectionSub: { fontSize: 17, color: '#374357', lineHeight: 1.7, maxWidth: 600, marginBottom: 56 },
  grid3: { display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 24 },
  grid2: { display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 32, alignItems: 'center' },
  card: { background: '#fff', border: '1px solid #e4e8f0', borderRadius: 16, padding: 32, boxShadow: '0 2px 12px rgba(0,0,0,0.04)', position: 'relative', overflow: 'hidden' },
  cardAccentBar: { position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: 'linear-gradient(90deg,#187E5F,#34d399)' },
  iconBox: { width: 48, height: 48, borderRadius: 10, background: '#e0f0ea', border: '1px solid #7dbfa8', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  statNum: { fontSize: 44, fontWeight: 800, letterSpacing: -1, lineHeight: 1, marginBottom: 8 },
  statLabel: { fontSize: 15, color: '#374357', fontWeight: 500 },
  statDesc: { fontSize: 13, color: '#6b7a95', marginTop: 6 },
  featureGrid: { display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 24 },
  featureTile: { background: '#fff', border: '1px solid #e4e8f0', borderRadius: 16, padding: 28, position: 'relative', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.04)' },
  flowGrid: { display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 40, position: 'relative', zIndex: 10 },
  flowCircle: { width: 64, height: 64, borderRadius: '50%', background: '#e0f0ea', border: '2px solid #187E5F', color: '#187E5F', fontSize: 22, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px', boxShadow: '0 4px 16px rgba(24,126,95,0.2)' },
  impactGrid: { display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 32, textAlign: 'center' },
  impactNum: { fontSize: 52, fontWeight: 800, color: '#fff', marginBottom: 8, textShadow: '0 0 20px rgba(255,255,255,0.3)' },
  impactLabel: { fontSize: 13, color: 'rgba(255,255,255,0.75)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: 0.5 },
  footer: { background: '#0c1220', padding: '60px 32px 28px', color: '#9aa3b5' },
  footerInner: { maxWidth: 1200, margin: '0 auto', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 40, marginBottom: 40 },
  footerLink: { color: '#9aa3b5', textDecoration: 'none', fontSize: 14, display: 'block', marginBottom: 8, transition: 'color 0.2s' },
  footerBottom: { borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 20, display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'rgba(148,163,184,0.5)', flexWrap: 'wrap', gap: 10 },
};

export default function Landing() {
  const navigate = useNavigate();
  const heroRef = useRef(null);
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] });
  const heroImgY = useTransform(scrollYProgress, [0, 1], ['0%', '20%']);
  const heroOpacity = useTransform(scrollYProgress, [0, 0.8], [1, 0]);

  return (
    <div style={S.page}>

      {/* NAV */}
      <motion.header style={S.nav} initial={{ y: -70, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.7, ease: [0.16,1,0.3,1] }}>
        <div style={S.navInner}>
          <a href="#hero" style={S.logo}>
            <div style={{ width: 32, height: 32, background: '#187E5F', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Activity size={18} color="#fff" />
            </div>
            MedBridge
          </a>
          <nav style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            {['#crisis:The Crisis','#solution:The Solution','#features:Features','#flow:The Flow','#impact:Impact'].map(s => {
              const [href, label] = s.split(':');
              return <a key={href} href={href} style={S.navLink}>{label}</a>;
            })}
            <motion.button onClick={() => navigate('/gov-login')} style={{ ...S.btnPrimary, marginLeft: 12 }}
              whileHover={{ scale: 1.04, boxShadow: '0 8px 28px rgba(24,126,95,0.4)' }} whileTap={{ scale: 0.97 }}>
              Government Portal
            </motion.button>
          </nav>
        </div>
      </motion.header>

      {/* HERO */}
      <section id="hero" ref={heroRef} style={S.hero}>
        <motion.div style={{ ...S.heroBg, y: heroImgY }}>
          <img style={S.heroBgImg} src="/hero-loop.webp" alt="MedBridge" />
          <div style={S.heroOverlay} />
        </motion.div>

        <motion.div style={{ ...S.heroContent, opacity: heroOpacity }}>
          <div style={S.heroLeft}>
            <motion.div style={S.heroPill} initial={{ opacity:0, y:-20 }} animate={{ opacity:1, y:0 }} transition={{ duration:0.6, delay:0.15 }}>
              Voice-First Telemedicine for India · Wispr Flow Ready
            </motion.div>

            <motion.h1 style={S.heroTitle} initial={{ opacity:0, y:40 }} animate={{ opacity:1, y:0 }} transition={{ duration:1, delay:0.25, ease:[0.16,1,0.3,1] }}>
              Healthcare<br />
              Reaches{' '}
              <motion.em style={S.heroTitleAccent} initial={{ opacity:0, x:30 }} animate={{ opacity:1, x:0 }} transition={{ duration:0.9, delay:0.55 }}>
                Everyone
              </motion.em>
            </motion.h1>

            <motion.p style={S.heroDesc} initial={{ opacity:0, y:20 }} animate={{ opacity:1, y:0 }} transition={{ duration:0.8, delay:0.45 }}>
              Speak your symptoms in English, Hindi, or Kannada — confirm your details, match with real doctors, and consult without complex menus or typing.
            </motion.p>

            <motion.div style={S.heroCtaRow} initial={{ opacity:0, y:16 }} animate={{ opacity:1, y:0 }} transition={{ duration:0.7, delay:0.65 }}>
              <motion.button onClick={() => navigate('/login')} style={S.btnPrimary}
                whileHover={{ scale:1.05, boxShadow:'0 10px 30px rgba(24,126,95,0.45)' }} whileTap={{ scale:0.97 }}>
                Get Started <ArrowRight size={17} />
              </motion.button>
              <motion.button onClick={() => navigate('/gov-login')} style={S.btnOutline}
                whileHover={{ background:'#e0f0ea' }} whileTap={{ scale:0.97 }}>
                Government Portal
              </motion.button>
            </motion.div>

            <motion.div style={S.heroStats} initial={{ opacity:0 }} animate={{ opacity:1 }} transition={{ delay:0.9 }}>
              {[{n:'23+', l:'Dead Zones Identified'}, {n:'2.4M+', l:'Citizens at Risk'}, {n:'198', l:'Wards Monitored'}].map((s,i) => (
                <div key={i}>
                  <div style={S.heroStatNum}>{s.n}</div>
                  <div style={S.heroStatLabel}>{s.l}</div>
                </div>
              ))}
            </motion.div>
          </div>

          {/* Floating card right side */}
          <motion.div style={S.heroRight}
            initial={{ opacity:0, x:60 }} animate={{ opacity:1, x:0 }}
            transition={{ duration:1, delay:0.5, ease:[0.16,1,0.3,1] }}>
            <motion.div style={S.heroCard} animate={{ y:[0,-8,0] }} transition={{ duration:4, repeat:Infinity, ease:'easeInOut' }}>
              <div style={{ fontSize:13, fontWeight:700, color:'#187E5F', textTransform:'uppercase', letterSpacing:1, marginBottom:16 }}>Live System Status</div>
              {[
                { label:'AI Triage Engine', status:'Online', ok:true },
                { label:'Dead Zone Monitor', status:'Active — 23 zones', ok:true },
                { label:'Emergency Routing', status:'Online', ok:true },
                { label:'Telemedicine', status:'Available', ok:true },
              ].map((item,i) => (
                <motion.div key={i} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'10px 0', borderBottom: i<3 ? '1px solid #e4e8f0' : 'none' }}
                  initial={{ opacity:0, x:20 }} animate={{ opacity:1, x:0 }} transition={{ delay: 0.8 + i*0.1 }}>
                  <span style={{ fontSize:14, color:'#374357' }}>{item.label}</span>
                  <span style={{ fontSize:12, fontWeight:600, color:'#187E5F', background:'#e0f0ea', padding:'3px 10px', borderRadius:999 }}>{item.status}</span>
                </motion.div>
              ))}
            </motion.div>
          </motion.div>
        </motion.div>

        <a href="#crisis" style={{ position:'absolute', bottom:32, left:'50%', transform:'translateX(-50%)', zIndex:10, color:'#6b7a95', fontSize:12, textDecoration:'none', display:'flex', flexDirection:'column', alignItems:'center', gap:6 }}>
          <span>Explore Platform</span>
          <motion.div animate={{ y:[0,6,0] }} transition={{ duration:1.5, repeat:Infinity }}>
            <ArrowDown size={18} />
          </motion.div>
        </a>
      </section>

      {/* CRISIS */}
      <section id="crisis" style={S.sectionLight}>
        <div style={S.container}>
          <motion.div initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={fadeUp}
            style={{ textAlign:'center', display:'flex', flexDirection:'column', alignItems:'center' }}>
            <span style={S.eyebrow}>The Crisis</span>
            <h2 style={S.sectionTitle}>Bengaluru's Healthcare Gap<br />Is a Matter of Life and Death</h2>
            <p style={{ ...S.sectionSub, textAlign:'center' }}>Millions live in medical dead zones — no reachable emergency care within the golden hour.</p>
          </motion.div>

          <motion.div style={S.grid3} initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={stagger(0.18)}>
            {[
              { color:'#ef4444', bg:'rgba(239,68,68,0.07)', border:'rgba(239,68,68,0.2)', icon:<ShieldAlert size={22} color="#ef4444"/>, countProps:{to:23}, title:'Active Dead Zones', desc:'Wards with critical shortages in emergency response coverage.', anim:fadeLeft },
              { color:'#f59e0b', bg:'rgba(245,158,11,0.07)', border:'rgba(245,158,11,0.2)', icon:<Users size={22} color="#f59e0b"/>, countProps:{to:2.4,decimals:1,suffix:'M'}, title:'Underserved Citizens', desc:'Residents lacking access to trauma, specialty, or ambulance routing.', anim:fadeUp },
              { color:'#187E5F', bg:'#e0f0ea', border:'#7dbfa8', icon:<Clock size={22} color="#187E5F"/>, countProps:{to:18,suffix:' min'}, title:'Avg Response Time', desc:'Delays exceeding the critical golden hour safety net.', anim:fadeRight },
            ].map((c,i) => (
              <motion.div key={i} variants={c.anim} style={S.card}
                whileHover={{ y:-8, boxShadow:'0 20px 40px rgba(0,0,0,0.1)' }}>
                <div style={S.cardAccentBar} />
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:16 }}>
                  <span style={{ fontSize:52, fontWeight:800, color:c.color, letterSpacing:-2, lineHeight:1 }}>
                    <CountUp {...c.countProps} />
                  </span>
                  <div style={{ width:44, height:44, borderRadius:10, background:c.bg, border:`1px solid ${c.border}`, display:'flex', alignItems:'center', justifyContent:'center' }}>
                    {c.icon}
                  </div>
                </div>
                <h3 style={{ fontSize:16, fontWeight:700, color:'#0c1220', marginBottom:8 }}>{c.title}</h3>
                <p style={{ fontSize:14, color:'#6b7a95' }}>{c.desc}</p>
              </motion.div>
            ))}
          </motion.div>

          <motion.div
            initial={{ opacity:0, scaleX:0.5 }} whileInView={{ opacity:1, scaleX:1 }}
            viewport={{ once:true }} transition={{ duration:0.8, delay:0.3 }}
            style={{ marginTop:32, textAlign:'center', fontSize:14, color:'#ef4444', fontWeight:600, background:'rgba(239,68,68,0.05)', border:'1px dashed rgba(239,68,68,0.25)', padding:'12px 20px', borderRadius:10 }}>
            <AlertTriangle size={15} style={{ display:'inline', marginRight:8, verticalAlign:'text-bottom' }} />
            Every minute of delay in emergency response increases mortality risk by 10%
          </motion.div>
        </div>
      </section>

      {/* SOLUTION */}
      <section id="solution" style={S.section}>
        <div style={S.container}>
          <motion.div initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={fadeUp}
            style={{ textAlign:'center', display:'flex', flexDirection:'column', alignItems:'center' }}>
            <span style={S.eyebrow}>The Solution</span>
            <h2 style={S.sectionTitle}>MedBridge Closes the Gap</h2>
            <p style={{ ...S.sectionSub, textAlign:'center' }}>One platform. Three roles. Complete healthcare accessibility intelligence.</p>
          </motion.div>

          <motion.div style={S.grid3} initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={stagger(0.2)}>
            {[
              { icon:<Heart size={24} color="#187E5F"/>, title:'For Citizens', items:['AI-guided symptom triage checker','24/7 Llama-powered health companion','Offline-capable first aid directory','Instant tele-consultation booking'], anim:fadeLeft },
              { icon:<Brain size={24} color="#187E5F"/>, title:'For Doctors', items:['Dynamic prioritized patient queue','Llama-synthesized clinical summaries','Integrated tele-consultation panel','Seamless hospital escalations'], anim:fadeUp },
              { icon:<Globe size={24} color="#187E5F"/>, title:'For Government', items:['Ward-level dead zone heatmaps','Real-time clinical event alerts','Infrastructure gap analytics','Emergency dispatch logging'], anim:fadeRight },
            ].map((c,i) => (
              <motion.div key={i} variants={c.anim} style={S.card}
                whileHover={{ y:-8, boxShadow:'0 20px 40px rgba(0,0,0,0.1)' }}>
                <div style={S.cardAccentBar} />
                <motion.div style={S.iconBox} whileHover={{ rotate:8, scale:1.1 }} transition={{ type:'spring', stiffness:300 }}>
                  {c.icon}
                </motion.div>
                <h3 style={{ fontSize:20, fontWeight:700, color:'#0c1220', marginBottom:16 }}>{c.title}</h3>
                <ul style={{ listStyle:'none', padding:0, display:'flex', flexDirection:'column', gap:10 }}>
                  {c.items.map((item,j) => (
                    <motion.li key={j} style={{ display:'flex', alignItems:'flex-start', gap:10, fontSize:14, color:'#374357' }}
                      initial={{ opacity:0, x:-16 }} whileInView={{ opacity:1, x:0 }}
                      viewport={{ once:true }} transition={{ delay:0.1*j+0.2 }}>
                      <CheckCircle size={15} color="#187E5F" style={{ marginTop:2, flexShrink:0 }} />
                      {item}
                    </motion.li>
                  ))}
                </ul>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" style={S.sectionLight}>
        <div style={S.container}>
          <motion.div initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={fadeUp}
            style={{ textAlign:'center', display:'flex', flexDirection:'column', alignItems:'center' }}>
            <span style={S.eyebrow}>Features</span>
            <h2 style={S.sectionTitle}>Everything You Need. Nothing You Don't.</h2>
            <p style={{ ...S.sectionSub, textAlign:'center' }}>Engineered with advanced AI for immediate, robust operational capacity.</p>
          </motion.div>

          <motion.div style={S.featureGrid} initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={stagger(0.1)}>
            {[
              { icon:<Activity size={28} color="#187E5F"/>, title:'Symptom Checker', desc:'AI-guided adaptive triage. Llama 3.3 70B powered — clinical precision for every citizen.' },
              { icon:<Brain size={28} color="#187E5F"/>, title:'Health Companion AI', desc:'24/7 conversational health agent. Indian context, medical abbreviations, 108 emergency aware.' },
              { icon:<Map size={28} color="#187E5F"/>, title:'Dead Zone Map', desc:'Real-time Leaflet map with ward-level coverage gaps, radius overlays, live incident tracking.' },
              { icon:<Navigation size={28} color="#187E5F"/>, title:'Care Chain Routing', desc:'GPS routing to nearest PHC, secondary care, or tier-1 trauma center — fastest path always.' },
              { icon:<Video size={28} color="#187E5F"/>, title:'Telemedicine Portal', desc:'Instant doctor dispatching, calendar bookings, encrypted real-time web consultations.' },
              { icon:<PieChart size={28} color="#187E5F"/>, title:'Government Dashboard', desc:'Coverage maps, responder stats, live emergency streams, dispatch logs for administrators.' },
            ].map((f,i) => (
              <motion.div key={i} variants={scaleUp} style={S.featureTile}
                whileHover={{ y:-8, boxShadow:'0 16px 32px rgba(24,126,95,0.12)', borderColor:'#7dbfa8' }}>
                <div style={S.cardAccentBar} />
                <motion.div style={{ marginBottom:14 }} whileHover={{ scale:1.15, rotate:-5 }} transition={{ type:'spring', stiffness:400 }}>
                  {f.icon}
                </motion.div>
                <h3 style={{ fontSize:17, fontWeight:700, color:'#0c1220', marginBottom:8 }}>{f.title}</h3>
                <p style={{ fontSize:14, color:'#6b7a95', lineHeight:1.6 }}>{f.desc}</p>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="flow" style={S.section}>
        <div style={S.container}>
          <motion.div initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={fadeUp}
            style={{ textAlign:'center', display:'flex', flexDirection:'column', alignItems:'center' }}>
            <span style={S.eyebrow}>The Flow</span>
            <h2 style={S.sectionTitle}>From Symptom to Care in Minutes</h2>
            <p style={{ ...S.sectionSub, textAlign:'center' }}>MedBridge automates the loop to secure triage and routing before delays compound.</p>
          </motion.div>

          <div style={{ position:'relative' }}>
            <svg style={{ position:'absolute', top:32, left:'10%', width:'80%', height:4, zIndex:1, pointerEvents:'none' }}>
              <motion.line x1="0%" y1="50%" x2="100%" y2="50%"
                stroke="#187E5F" strokeWidth="2" strokeDasharray="8 5"
                initial={{ pathLength:0, opacity:0 }}
                whileInView={{ pathLength:1, opacity:1 }}
                viewport={{ once:true }}
                transition={{ duration:2, ease:'easeInOut' }} />
            </svg>

            <motion.div style={S.flowGrid} initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={stagger(0.25)}>
              {[
                { num:'01', icon:<Phone size={13}/>, title:'Citizen Reports', desc:'Open MedBridge. Describe symptoms. AI begins the adaptive clinical interview instantly.' },
                { num:'02', icon:<Brain size={13}/>, title:'AI Triages', desc:'Llama 3.3 70B evaluates urgency, synthesizes diagnostics, routes to appropriate care.' },
                { num:'03', icon:<Activity size={13}/>, title:'Care Delivered', desc:'Nearest PHC or hospital found. GPS directions. Telemedicine if no facility reachable.' },
              ].map((step,i) => (
                <motion.div key={i} variants={fadeUp} style={{ textAlign:'center', padding:'0 16px' }}>
                  <motion.div style={S.flowCircle}
                    whileInView={{ scale:[0.5,1.1,1] }} viewport={{ once:true }}
                    transition={{ duration:0.7, delay:i*0.25 }}>
                    {step.num}
                  </motion.div>
                  <h3 style={{ fontSize:18, fontWeight:700, color:'#0c1220', marginBottom:10 }}>{step.title}</h3>
                  <p style={{ fontSize:14, color:'#6b7a95', lineHeight:1.65 }}>{step.desc}</p>
                </motion.div>
              ))}
            </motion.div>
          </div>
        </div>
      </section>

      {/* IMPACT */}
      <section id="impact" style={S.sectionTeal}>
        <div style={S.container}>
          <motion.div style={S.impactGrid} initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={stagger(0.15)}>
            {[
              { to:198, suffix:'', label:'Wards Monitored' },
              { to:930, suffix:'+', label:'Facilities Mapped' },
              { to:5, prefix:'< ', suffix:' min', label:'AI Triage Time' },
            ].map((item,i) => (
              <motion.div key={i} variants={scaleUp}>
                <div style={S.impactNum}><CountUp {...item} /></div>
                <div style={S.impactLabel}>{item.label}</div>
              </motion.div>
            ))}
            <motion.div variants={scaleUp}>
              <div style={S.impactNum}>24/7</div>
              <div style={S.impactLabel}>System Uptime</div>
            </motion.div>
          </motion.div>
        </div>
      </section>

      {/* CTA BAND */}
      <section style={{ padding:'88px 32px', background:'#fff', textAlign:'center' }}>
        <div style={S.container}>
          <motion.div initial="hidden" whileInView="visible" viewport={{ once:true, margin:'-80px' }} variants={fadeUp}>
            <span style={S.eyebrow}>Get Started</span>
            <h2 style={{ ...S.sectionTitle, marginBottom:16 }}>Ready to close the gap?</h2>
            <p style={{ ...S.sectionSub, margin:'0 auto 40px', textAlign:'center' }}>Join MedBridge and bring healthcare intelligence to every ward in Bengaluru.</p>
            <motion.button onClick={() => navigate('/login')} style={S.btnPrimary}
              whileHover={{ scale:1.06, boxShadow:'0 12px 32px rgba(24,126,95,0.45)' }} whileTap={{ scale:0.97 }}>
              Launch MedBridge <ArrowRight size={17} />
            </motion.button>
          </motion.div>
        </div>
      </section>

      {/* FOOTER */}
      <footer style={S.footer}>
        <div style={{ ...S.container }}>
          <div style={S.footerInner}>
            <div style={{ maxWidth:300 }}>
              <div style={{ display:'flex', alignItems:'center', gap:10, fontWeight:700, fontSize:20, color:'#fff', marginBottom:12 }}>
                <div style={{ width:28, height:28, background:'#187E5F', borderRadius:7, display:'flex', alignItems:'center', justifyContent:'center' }}>
                  <Activity size={16} color="#fff" />
                </div>
                MedBridge
              </div>
              <p style={{ fontSize:14, lineHeight:1.7 }}>Ward-level clinical intelligence for metropolitan emergency dispatch and medical dead zone optimization.</p>
            </div>
            <div style={{ display:'flex', gap:48 }}>
              {[
                { heading:'Navigation', links:['#hero:Home','#crisis:The Crisis','#solution:The Solution'] },
                { heading:'Platform', links:['#features:Features','#flow:The Flow','#impact:Impact'] },
              ].map((col,i) => (
                <div key={i}>
                  <div style={{ fontSize:12, fontWeight:700, textTransform:'uppercase', color:'#fff', marginBottom:12, letterSpacing:1 }}>{col.heading}</div>
                  {col.links.map(s => {
                    const [href, label] = s.split(':');
                    return <a key={href} href={href} style={S.footerLink}>{label}</a>;
                  })}
                </div>
              ))}
            </div>
            <div style={{ textAlign:'right' }}>
              <p style={{ fontWeight:600, color:'#fff', marginBottom:6 }}>MedBridge</p>
              <p style={{ fontSize:14 }}>Bengaluru, India</p>
            </div>
          </div>
          <div style={S.footerBottom}>
            <span>© {new Date().getFullYear()} MedBridge. All rights reserved.</span>
            <span>Powered by Groq · Supabase · React · FastAPI</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
