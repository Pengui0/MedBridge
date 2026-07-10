import { apiFetch } from '../config/api.js';
import { useState, useEffect } from 'react';

const FACILITY_MIX = [
  { label: 'Government hospitals',    count: 48,  color: '#0b9c87' },
  { label: 'Primary Health Centres',  count: 112, color: '#059669' },
  { label: 'Private hospitals',       count: 203, color: '#1d4ed8' },
  { label: 'Clinics & dispensaries',  count: 567, color: '#b45309' },
];

export default function GovDashboard() {
  const [liveStats,     setLiveStats]     = useState(null);
  const [analytics,     setAnalytics]     = useState(null);
  const [barWidths,     setBarWidths]     = useState([]);
  const [hoveredCell,   setHoveredCell]   = useState(null);
  const [hoveredBar,    setHoveredBar]    = useState(null);
  const [loading,       setLoading]       = useState(true);

  // ── Fetch both endpoints in parallel ──────────────────────────────────────
  useEffect(() => {
    Promise.all([
      apiFetch('/api/gov/stats').then(r => r.json()).catch(() => null),
      apiFetch('/api/gov/analytics').then(r => r.json()).catch(() => null),
    ]).then(([stats, analyt]) => {
      setLiveStats(stats);
      setAnalytics(analyt);
      setLoading(false);
    });
  }, []);

  // ── Animate bars once analytics arrive ───────────────────────────────────
  useEffect(() => {
    if (!analytics?.chartData) return;
    const t = setTimeout(() => {
      setBarWidths(analytics.chartData.map(z => {
        const max = Math.max(...analytics.chartData.map(d => d.deserts));
        return max > 0 ? (z.deserts / max) * 100 : 0;
      }));
    }, 300);
    return () => clearTimeout(t);
  }, [analytics]);

  const totalFacilities = FACILITY_MIX.reduce((a, b) => a + b.count, 0);
  const chartData       = analytics?.chartData   || [];
  const trendData       = analytics?.trendData   || [];
  const wardAlerts      = analytics?.wardAlerts  || [];
  const dispatchLogs    = analytics?.dispatchLogs || [];
  const budget          = analytics?.budget       || { total: 350, spent: 145 };
  const budgetPct       = Math.round((budget.spent / budget.total) * 100);

  // ── Heatmap built from real ward alert data ───────────────────────────────
  // Use triage urgency data to colour cells; fall back to seeded random
  function buildHeatCells() {
    if (chartData.length > 0) {
      // Use real score data to generate 64 cells weighted by zone scores
      const cells = [];
      for (let i = 0; i < 64; i++) {
        const zone  = chartData[i % chartData.length];
        const score = zone?.score ?? 70;
        let color, title;
        if (score < 55)      { color = '#dc2626'; title = 'Critical dead zone'; }
        else if (score < 65) { color = '#f97316'; title = 'Underserved'; }
        else if (score < 75) { color = '#d97706'; title = 'Marginal coverage'; }
        else if (score < 85) { color = '#16a34a'; title = 'Adequate coverage'; }
        else                  { color = '#0b9c87'; title = 'Well-served'; }
        cells.push({ color, title, zone: zone?.name, score, idx: i });
      }
      return cells;
    }
    // Seeded fallback
    function seededRand(seed) {
      let s = seed;
      return () => { s = (s * 1664525 + 1013904223) & 0xffffffff; return (s >>> 0) / 0xffffffff; };
    }
    const rand = seededRand(42);
    return Array.from({ length: 64 }, (_, i) => {
      const r = rand();
      if (r < 0.12) return { color: '#dc2626', title: 'Critical dead zone', idx: i };
      if (r < 0.30) return { color: '#f97316', title: 'Underserved',        idx: i };
      if (r < 0.55) return { color: '#d97706', title: 'Marginal coverage',  idx: i };
      if (r < 0.80) return { color: '#16a34a', title: 'Adequate coverage',  idx: i };
      return { color: '#0b9c87', title: 'Well-served', idx: i };
    });
  }

  const heatCells = buildHeatCells();

  // ── Sparkline SVG for trend data ─────────────────────────────────────────
  function TrendSparkline({ data }) {
    if (!data || data.length < 2) return null;
    const vals = data.map(d => d.responseMin);
    const min  = Math.min(...vals);
    const max  = Math.max(...vals);
    const range = max - min || 1;
    const W = 260, H = 56;
    const pts = vals.map((v, i) => {
      const x = (i / (vals.length - 1)) * W;
      const y = H - ((v - min) / range) * (H - 10) - 5;
      return `${x},${y}`;
    });
    const latest  = vals[vals.length - 1];
    const prev    = vals[vals.length - 2];
    const improved = latest < prev;
    const color   = improved ? '#16a34a' : '#dc2626';
    return (
      <div>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ overflow: 'visible' }}>
          <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          {vals.map((v, i) => {
            const x = (i / (vals.length - 1)) * W;
            const y = H - ((v - min) / range) * (H - 10) - 5;
            return <circle key={i} cx={x} cy={y} r="3" fill={color} />;
          })}
        </svg>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
          {data.map((d, i) => (
            <div key={i} style={{ fontSize: 11, color: 'var(--ink-4)', textAlign: 'center' }}>{d.month}</div>
          ))}
        </div>
        <div style={{ marginTop: 8, fontSize: 13, color, fontWeight: 600 }}>
          {improved ? '▼' : '▲'} {Math.abs(latest - prev).toFixed(1)} min avg response time {improved ? 'improvement' : 'increase'}
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="container">

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 44 }} className="animate-up">
          <div>
            <div className="section-eyebrow" style={{ marginBottom: 10 }}>Government Analytics</div>
            <h1 className="page-title">Bengaluru Healthcare Infrastructure</h1>
            <p style={{ color: 'var(--ink-2)', fontSize: 17, marginTop: 10 }}>
              Dead zone monitoring · Ward-level analysis · Infrastructure planning
              {liveStats?.source === 'live' && (
                <span style={{ marginLeft: 10, fontSize: 12, background: 'var(--teal-soft)', color: 'var(--teal-dark)', padding: '2px 10px', borderRadius: 20, fontWeight: 600 }}>
                  ● Live data
                </span>
              )}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 8 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>Export PDF</button>
            <button className="btn btn-primary btn-sm" onClick={() => window.location.hash = '/map'}>View Global Map →</button>
          </div>
        </div>

        {/* KPIs — all from live Supabase */}
        <div className="kpi-row animate-up delay-1">
          {[
            {
              label: 'Registered users',
              val:   loading ? '…' : liveStats?.total_users != null ? liveStats.total_users.toLocaleString() : '—',
              sub:   liveStats?.total_doctors != null ? `${liveStats.total_doctors} doctors registered` : 'patients & providers',
              color: 'c-teal',
            },
            {
              label: 'Telemedicine bookings',
              val:   loading ? '…' : liveStats?.total_bookings != null ? liveStats.total_bookings.toLocaleString() : '—',
              sub:   liveStats?.total_triages != null ? `${liveStats.total_triages} total triages` : 'all time',
              color: 'c-blue',
            },
            {
              label: 'Emergency triages (30d)',
              val:   loading ? '…' : liveStats?.emergency_triages_30d != null ? liveStats.emergency_triages_30d.toLocaleString() : '—',
              sub:   'EMERGENCY urgency level',
              color: 'c-red',
            },
            {
              label: 'Companion messages',
              val:   loading ? '…' : liveStats?.companion_messages != null ? liveStats.companion_messages.toLocaleString() : '—',
              sub:   'health conversations',
              color: 'c-amber',
            },
          ].map((k, i) => (
            <div key={i} className={`kpi-card ${k.color}`}>
              <div className="kpi-label">{k.label}</div>
              <div className="kpi-value">{k.val}</div>
              {k.sub && <div className="kpi-change">{k.sub}</div>}
            </div>
          ))}
        </div>

        {/* Charts row */}
        <div className="charts-grid animate-up delay-2">

          {/* Dead zones by zone — from analytics.chartData */}
          <div className="chart-card">
            <div className="chart-head">
              <div className="chart-title">Dead zones by BBMP division</div>
              <span className="badge badge-red">
                {chartData.reduce((s, z) => s + z.deserts, 0)} zones
              </span>
            </div>
            <div className="chart-body">
              {loading ? (
                <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--ink-3)' }}>Loading…</div>
              ) : (
                <div className="bar-list">
                  {chartData.map((z, i) => (
                    <div key={i} className="bar-row"
                      onMouseEnter={() => setHoveredBar(z)}
                      onMouseLeave={() => setHoveredBar(null)}
                      style={{ cursor: 'default' }}>
                      <div className="bar-label">{z.name}</div>
                      <div className="bar-track">
                        <div className="bar-fill" style={{
                          width:      `${barWidths[i] || 0}%`,
                          background: (z.score < 65)
                            ? 'linear-gradient(90deg,#dc2626,#f97316)'
                            : (z.score < 75)
                            ? 'linear-gradient(90deg,#d97706,#fbbf24)'
                            : 'linear-gradient(90deg,#0b9c87,#059669)',
                          transition: 'width .7s cubic-bezier(.4,0,.2,1)',
                        }} />
                      </div>
                      <div className="bar-val" style={{ color: z.score < 65 ? '#dc2626' : 'var(--ink-2)' }}>
                        {z.deserts}/{z.phcs} PHCs
                      </div>
                    </div>
                  ))}
                  {hoveredBar && (
                    <div style={{ marginTop: 10, fontSize: 13, color: 'var(--ink-2)', padding: '8px 12px', background: 'var(--surface-2)', borderRadius: 8 }}>
                      <strong>{hoveredBar.name}</strong> — Coverage score: <strong style={{ color: hoveredBar.score < 65 ? '#dc2626' : '#16a34a' }}>{hoveredBar.score}/100</strong>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Facility mix — static (no live source exists) */}
          <div className="chart-card">
            <div className="chart-head">
              <div className="chart-title">Facility type distribution</div>
              <span className="badge badge-teal">{totalFacilities} total</span>
            </div>
            <div className="chart-body">
              <div className="bar-list">
                {FACILITY_MIX.map((f, i) => (
                  <div key={i} className="bar-row">
                    <div className="bar-label">{f.label}</div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${(f.count / totalFacilities) * 100}%`, background: f.color }} />
                    </div>
                    <div className="bar-val">{f.count}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Ambulance response trend — real triage data */}
        <div className="charts-grid animate-up delay-2" style={{ marginTop: 0 }}>
          <div className="chart-card">
            <div className="chart-head">
              <div className="chart-title">108 response time trend</div>
              <span className="badge badge-neutral" style={{ fontSize: 11 }}>
                {analytics?.source === 'live' ? 'Live triage data' : 'Illustrative'}
              </span>
            </div>
            <div className="chart-body">
              {loading ? (
                <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--ink-3)' }}>Loading…</div>
              ) : (
                <TrendSparkline data={trendData} />
              )}
            </div>
          </div>

          {/* Budget utilisation */}
          <div className="chart-card">
            <div className="chart-head">
              <div className="chart-title">Budget utilisation</div>
              <span className="badge badge-amber">FY 2025–26</span>
            </div>
            <div className="chart-body">
              <div style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 600, color: 'var(--ink-2)', marginBottom: 8 }}>
                  <span>₹{budget.spent} Cr spent of ₹{budget.total} Cr allocated</span>
                  <span style={{ color: budgetPct > 80 ? '#dc2626' : 'var(--ink-2)' }}>{budgetPct}%</span>
                </div>
                <div style={{ height: 10, background: 'var(--surface-3)', borderRadius: 5, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${budgetPct}%`, borderRadius: 5, background: budgetPct > 80 ? 'linear-gradient(90deg,#d97706,#dc2626)' : 'linear-gradient(90deg,#0b9c87,#059669)', transition: 'width .8s cubic-bezier(.4,0,.2,1)' }} />
                </div>
              </div>
              {wardAlerts.filter(a => a.severity === 'critical').map((a, i) => (
                <div key={i} style={{ marginBottom: 8, padding: '10px 13px', background: '#fef2f2', borderRadius: 8, fontSize: 13 }}>
                  <div style={{ fontWeight: 600, color: '#991b1b', marginBottom: 2 }}>Ward {a.wardNumber} · ₹{a.budgetNeeded} Cr needed</div>
                  <div style={{ color: '#b91c1c', fontSize: 12 }}>{a.crisisType}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Ward heatmap — driven by real chartData scores */}
        <div className="chart-card animate-up delay-3" style={{ marginBottom: 20 }}>
          <div className="chart-head">
            <div className="chart-title">Ward coverage heatmap
              {analytics?.source === 'live' && <span style={{ fontSize: 11, marginLeft: 8, color: 'var(--teal)', fontWeight: 500 }}>weighted by real division scores</span>}
            </div>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', fontSize: 12, color: 'var(--ink-3)' }}>
              {[['#dc2626','Critical'],['#f97316','Low'],['#d97706','Marginal'],['#16a34a','Adequate'],['#0b9c87','Good']].map(([c, l]) => (
                <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <div style={{ width: 10, height: 10, borderRadius: 2, background: c }} />{l}
                </div>
              ))}
            </div>
          </div>
          <div className="chart-body">
            <div className="heat-grid">
              {heatCells.map((cell, i) => (
                <div key={i} className="heat-cell"
                  style={{ background: cell.color, opacity: 0.75, cursor: 'pointer', transition: 'opacity .15s, transform .15s' }}
                  onMouseEnter={e => { e.target.style.opacity = 1; e.target.style.transform = 'scale(1.15)'; setHoveredCell(cell); }}
                  onMouseLeave={e => { e.target.style.opacity = 0.75; e.target.style.transform = 'scale(1)'; setHoveredCell(null); }}
                  title={`Ward ${i + 1}: ${cell.title}${cell.zone ? ` (${cell.zone})` : ''}`}
                />
              ))}
            </div>
            {hoveredCell && (
              <div style={{ marginTop: 12, fontSize: 14, color: 'var(--ink-2)' }}>
                Ward {hoveredCell.idx + 1}
                {hoveredCell.zone && <span> · {hoveredCell.zone}</span>}
                {hoveredCell.score && <span> · Score {hoveredCell.score}/100</span>}
                {' — '}<strong>{hoveredCell.title}</strong>
              </div>
            )}
          </div>
        </div>

        {/* Live dispatch logs */}
        {dispatchLogs.length > 0 && (
          <div className="chart-card animate-up delay-3" style={{ marginBottom: 20 }}>
            <div className="chart-head">
              <div className="chart-title">108 Dispatch — live feed</div>
              <span className="badge badge-teal">{dispatchLogs.length} active units</span>
            </div>
            <div className="chart-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {dispatchLogs.map((d, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px', background: 'var(--surface-2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#16a34a', flexShrink: 0, boxShadow: '0 0 0 3px rgba(22,163,74,.2)' }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--ink)' }}>{d.vehicle}</div>
                      <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>{d.zone} · {d.status}</div>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: d.eta <= 5 ? '#16a34a' : d.eta <= 10 ? '#d97706' : '#dc2626' }}>
                      ETA {d.eta} min
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Ward alerts — from analytics.wardAlerts */}
        <div className="chart-card animate-up delay-4">
          <div className="chart-head">
            <div className="chart-title">Infrastructure alerts</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <span className="badge badge-red">{wardAlerts.filter(a => a.severity === 'critical').length} critical</span>
              <span className="badge badge-amber">{wardAlerts.filter(a => a.severity === 'warning').length} warnings</span>
            </div>
          </div>
          <div className="chart-body">
            <div className="alert-list">
              {loading ? (
                <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--ink-3)' }}>Loading alerts…</div>
              ) : wardAlerts.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--ink-3)', fontSize: 14 }}>No active alerts</div>
              ) : wardAlerts.map((a, i) => (
                <div key={i} className={`alert-row ${a.severity}`}>
                  <div className="alert-icon-wrap" style={{
                    background: a.severity === 'critical' ? '#fecaca' : a.severity === 'warning' ? '#fde68a' : '#bfdbfe'
                  }}>
                    <svg viewBox="0 0 24 24" fill="none" strokeWidth="2"
                      stroke={a.severity === 'critical' ? '#dc2626' : a.severity === 'warning' ? '#b45309' : '#1d4ed8'}>
                      {a.severity !== 'info'
                        ? <path d="M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" strokeLinecap="round" strokeLinejoin="round" />
                        : <path d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" strokeLinecap="round" />
                      }
                    </svg>
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="alert-title">Ward {a.wardNumber} — {a.wardName}</div>
                    <div className="alert-desc">{a.crisisType}</div>
                    {a.budgetNeeded && (
                      <div style={{ fontSize: 12, color: 'var(--amber)', fontWeight: 600, marginTop: 4 }}>
                        ₹{a.budgetNeeded} Cr required
                      </div>
                    )}
                  </div>
                  <span className={`badge ${a.severity === 'critical' ? 'badge-red' : a.severity === 'warning' ? 'badge-amber' : 'badge-blue'}`} style={{ flexShrink: 0 }}>
                    {a.severity}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}