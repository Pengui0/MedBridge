/**
 * ReportTimeline.jsx — MedBridge
 *
 * Drop into your Vite/React project.
 * Props:
 *   - apiBase  {string}  e.g. "https://your-backend.com"   (default: import.meta.env.VITE_API_URL)
 *   - token    {string}  JWT from Supabase auth session
 *   - maxItems {number}  max entries to load (default 50)
 *   - compact  {bool}    if true, shows a narrow sidebar version (default false)
 *
 * Usage:
 *   <ReportTimeline apiBase={import.meta.env.VITE_API_URL} token={session.access_token} />
 */

import { useEffect, useState, useCallback } from "react";

// ── helpers ────────────────────────────────────────────────────────────────────

const URGENCY_META = {
  EMERGENCY: { label: "Emergency",  color: "#ef4444", dot: "#ff2d2d" },
  urgent:    { label: "Urgent",     color: "#f97316", dot: "#fb923c" },
  URGENT:    { label: "Urgent",     color: "#f97316", dot: "#fb923c" },
  gp:        { label: "See GP",     color: "#eab308", dot: "#facc15" },
  ROUTINE:   { label: "Routine",    color: "#3b82f6", dot: "#60a5fa" },
  HOME_CARE: { label: "Home Care",  color: "#22c55e", dot: "#4ade80" },
  monitor:   { label: "Monitor",    color: "#22c55e", dot: "#4ade80" },
  low:       { label: "Low",        color: "#22c55e", dot: "#4ade80" },
};

const SOURCE_META = {
  triage: { icon: "🩺", bg: "#1e3a5f" },
  scan:   { icon: "📷", bg: "#1a3a2e" },
};

function relativeTime(iso) {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60)  return "just now";
  if (s < 3600) return `${Math.floor(s/60)}m ago`;
  if (s < 86400) return `${Math.floor(s/3600)}h ago`;
  if (s < 86400*7) return `${Math.floor(s/86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day:"numeric", month:"short" });
}

function UrgencyBadge({ urgency }) {
  const meta = URGENCY_META[urgency] || { label: urgency || "—", color: "#6b7280", dot: "#9ca3af" };
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4,
      padding: "2px 8px", borderRadius: 999,
      fontSize: 10, fontWeight: 700, letterSpacing: "0.05em",
      textTransform: "uppercase",
      background: meta.color + "22",
      color: meta.color,
      border: `1px solid ${meta.color}44`,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: meta.dot, display:"inline-block" }} />
      {meta.label}
    </span>
  );
}

function RepeatBadge({ count }) {
  if (count <= 1) return null;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 3,
      padding: "2px 7px", borderRadius: 999,
      fontSize: 10, fontWeight: 700,
      background: "#7c3aed22", color: "#a78bfa",
      border: "1px solid #7c3aed44",
    }}>
      ↻ ×{count}
    </span>
  );
}

// ── main component ─────────────────────────────────────────────────────────────

export default function ReportTimeline({ apiBase, token, maxItems = 50, compact = false }) {
  const base = apiBase || (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL) || "";

  const [timeline, setTimeline]   = useState([]);
  const [loading,  setLoading]    = useState(true);
  const [error,    setError]      = useState(null);
  const [expanded, setExpanded]   = useState(null); // id of expanded item

  const fetchTimeline = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${base}/api/timeline/report-timeline?limit=${maxItems}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setTimeline(data.timeline || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [base, token, maxItems]);

  useEffect(() => { if (token) fetchTimeline(); }, [fetchTimeline, token]);

  // ── styles ─────────────────────────────────────────────────────────────────
  const styles = {
    wrapper: {
      fontFamily: "'DM Sans', 'Geist', system-ui, sans-serif",
      background: "#0d1117",
      borderRadius: 16,
      padding: compact ? "12px 0" : "20px 0",
      minWidth: compact ? 280 : 320,
      maxWidth: compact ? 320 : 480,
      color: "#e6edf3",
      border: "1px solid #21262d",
      overflow: "hidden",
    },
    header: {
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: compact ? "0 16px 12px" : "0 20px 16px",
      borderBottom: "1px solid #21262d",
    },
    title: {
      fontSize: compact ? 13 : 14,
      fontWeight: 700,
      color: "#e6edf3",
      letterSpacing: "-0.01em",
      margin: 0,
      display: "flex", alignItems: "center", gap: 6,
    },
    count: {
      fontSize: 11, color: "#8b949e",
      background: "#21262d", borderRadius: 999,
      padding: "2px 8px", fontWeight: 600,
    },
    refreshBtn: {
      background: "none", border: "1px solid #30363d",
      color: "#8b949e", borderRadius: 8,
      padding: "4px 8px", cursor: "pointer", fontSize: 11,
      transition: "all 0.15s",
    },
    list: {
      position: "relative",
      padding: compact ? "12px 16px" : "16px 20px",
      display: "flex", flexDirection: "column", gap: 0,
      maxHeight: compact ? 400 : 520,
      overflowY: "auto",
    },
    // vertical line
    line: {
      position: "absolute",
      left: compact ? 28 : 32,
      top: compact ? 12 : 16,
      bottom: compact ? 12 : 16,
      width: 1,
      background: "linear-gradient(to bottom, #21262d 0%, #30363d 50%, #21262d 100%)",
    },
    item: (isLast, isExpanded) => ({
      display: "flex", alignItems: "flex-start", gap: 12,
      paddingBottom: isLast ? 0 : 16,
      cursor: "pointer",
    }),
    dotWrap: {
      flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
      width: 24, height: 24, zIndex: 1,
      marginTop: 2,
    },
    dot: (src) => ({
      width: 24, height: 24, borderRadius: "50%",
      background: SOURCE_META[src]?.bg || "#1c2128",
      border: "2px solid #30363d",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: 11, lineHeight: 1,
      flexShrink: 0,
    }),
    card: (isExpanded) => ({
      flex: 1,
      background: isExpanded ? "#161b22" : "transparent",
      border: isExpanded ? "1px solid #30363d" : "1px solid transparent",
      borderRadius: 10,
      padding: isExpanded ? "10px 12px" : "2px 0",
      transition: "all 0.2s",
    }),
    cardTop: {
      display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap",
    },
    label: {
      fontSize: 10, fontWeight: 700, color: "#8b949e",
      textTransform: "uppercase", letterSpacing: "0.06em",
    },
    titleText: {
      fontSize: compact ? 12 : 13,
      fontWeight: 600,
      color: "#e6edf3",
      marginTop: 2,
      lineHeight: 1.3,
      display: "-webkit-box",
      WebkitLineClamp: 2,
      WebkitBoxOrient: "vertical",
      overflow: "hidden",
    },
    subtitle: {
      fontSize: 11, color: "#6e7681", marginTop: 2,
      display: "-webkit-box",
      WebkitLineClamp: 1,
      WebkitBoxOrient: "vertical",
      overflow: "hidden",
    },
    meta: {
      display: "flex", alignItems: "center", gap: 6, marginTop: 4, flexWrap: "wrap",
    },
    time: { fontSize: 10, color: "#484f58" },
    summary: {
      fontSize: 11, color: "#8b949e",
      marginTop: 8, lineHeight: 1.5,
      borderTop: "1px solid #21262d", paddingTop: 8,
    },
    emptyState: {
      textAlign: "center", padding: "32px 20px",
      color: "#484f58", fontSize: 13,
    },
    emptyIcon: { fontSize: 28, marginBottom: 8 },
    loadingWrap: {
      display: "flex", alignItems: "center", justifyContent: "center",
      padding: 32, color: "#484f58", fontSize: 12, gap: 8,
    },
    errorMsg: {
      padding: "16px 20px", fontSize: 12, color: "#f85149",
      background: "#ff000011", borderRadius: 8, margin: "8px 20px",
      border: "1px solid #f8514922",
    },
  };

  return (
    <div style={styles.wrapper}>
      {/* Header */}
      <div style={styles.header}>
        <h3 style={styles.title}>
          <span>📋</span>
          Report Timeline
          {!loading && <span style={styles.count}>{timeline.length}</span>}
        </h3>
        <button
          style={styles.refreshBtn}
          onClick={fetchTimeline}
          title="Refresh"
        >
          ↻ Refresh
        </button>
      </div>

      {/* Body */}
      {loading ? (
        <div style={styles.loadingWrap}>
          <span style={{ animation: "spin 1s linear infinite", display: "inline-block" }}>◌</span>
          Loading reports…
        </div>
      ) : error ? (
        <div style={styles.errorMsg}>⚠ {error}</div>
      ) : timeline.length === 0 ? (
        <div style={styles.emptyState}>
          <div style={styles.emptyIcon}>🩻</div>
          <div>No AI reports generated yet.</div>
          <div style={{ fontSize: 11, marginTop: 4 }}>Run a scan or triage to get started.</div>
        </div>
      ) : (
        <div style={styles.list}>
          <div style={styles.line} />
          {timeline.map((entry, idx) => {
            const isLast     = idx === timeline.length - 1;
            const isExpanded = expanded === entry.id;
            const srcMeta    = SOURCE_META[entry.source] || SOURCE_META.scan;

            return (
              <div
                key={entry.id}
                style={styles.item(isLast, isExpanded)}
                onClick={() => setExpanded(isExpanded ? null : entry.id)}
              >
                {/* Dot */}
                <div style={styles.dotWrap}>
                  <div style={styles.dot(entry.source)}>
                    {srcMeta.icon}
                  </div>
                </div>

                {/* Card */}
                <div style={styles.card(isExpanded)}>
                  <div style={styles.cardTop}>
                    <span style={styles.label}>{entry.label}</span>
                    {entry.urgency && <UrgencyBadge urgency={entry.urgency} />}
                    <RepeatBadge count={entry.repeat_count} />
                  </div>
                  <div style={styles.titleText}>{entry.title}</div>
                  {entry.subtitle && (
                    <div style={styles.subtitle}>{entry.subtitle}</div>
                  )}
                  <div style={styles.meta}>
                    <span style={styles.time}>{relativeTime(entry.created_at)}</span>
                    {entry.confidence != null && (
                      <span style={{ fontSize: 10, color: "#484f58" }}>
                        · {Math.round(entry.confidence * 100)}% confidence
                      </span>
                    )}
                  </div>

                  {/* Expanded summary */}
                  {isExpanded && entry.summary && (
                    <div style={styles.summary}>{entry.summary}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: #30363d; border-radius: 999px; }
      `}</style>
    </div>
  );
}