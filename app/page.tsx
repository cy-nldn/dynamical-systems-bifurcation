"use client";

import dynamic from "next/dynamic";
import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

// ── Info Panel ────────────────────────────────────────────────────────────────
function InfoPanel({ onClose }: { onClose: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] flex items-center justify-center p-6"
      style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(8px)" }}
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.97 }}
        transition={{ type: "spring", stiffness: 300, damping: 28 }}
        className="relative w-full max-w-2xl rounded-xl overflow-hidden"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-8 py-5"
          style={{ borderBottom: "1px solid var(--border)" }}>
          <div>
            <p className="font-mono text-[10px] tracking-[0.3em] uppercase" style={{ color: "var(--muted)" }}>
              About this visualisation
            </p>
            <h2 className="font-display text-2xl mt-0.5" style={{ color: "var(--text)", letterSpacing: "0.06em" }}>
              CHAOS & DYNAMICAL SYSTEMS
            </h2>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full font-mono text-lg transition-colors"
            style={{ color: "var(--muted)", background: "rgba(255,255,255,0.04)", border: "1px solid var(--border)" }}
          >
            ×
          </button>
        </div>

        {/* Content */}
        <div className="px-8 py-6 flex flex-col gap-5 overflow-y-auto" style={{ maxHeight: "65vh" }}>
          {[
            {
              label: "What is a Dynamical System?",
              accent: "var(--accent)",
              body: "A dynamical system is any rule that describes how a state evolves over time. The logistic map xₙ₊₁ = r·xₙ·(1−xₙ) is one of the simplest: a single number x in [0,1] is updated each step using a growth rate r. Despite its apparent simplicity, it produces extraordinarily rich behaviour."
            },
            {
              label: "Period-Doubling & Bifurcations",
              accent: "var(--accent2)",
              body: "As r increases from 2.5 to ~3.57, the long-run behaviour of the system changes. At r≈3 the attractor splits from 1 point to 2 (period-2 orbit), then splits again to 4, 8, 16… each split is a bifurcation. The ratio between consecutive bifurcation thresholds converges to Feigenbaum’s constant δ ≈ 4.669, a universal constant appearing in all smooth unimodal maps."
            },
            {
              label: "The Onset of Chaos",
              accent: "var(--accent3)",
              body: "Beyond r ≈ 3.57 the bifurcations accumulate infinitely fast and chaos emerges. The orbit never repeats, is exquisitely sensitive to initial conditions (the “butterfly effect”), and fills a fractal Cantor-set-like attractor. Yet windows of order persist — the white vertical bands you see are stable period-3, period-5 orbits hidden inside the chaotic regime."
            },
            {
              label: "What the 3D Surface Shows",
              accent: "var(--accent)",
              body: "The Z-axis measures peak attractor density: for each (r, x₀) pair we run 500 transient iterations then bin 200 more into 50 buckets. A high peak means the orbit is periodic and concentrates visits into a few bins. A low, flat peak means the orbit is chaotic and visits are spread broadly. The surface therefore encodes the entire bifurcation structure across initial conditions simultaneously — something the classic 2D diagram cannot show."
            },
            {
              label: "My Inspiration",
              accent: "var(--muted)",
              body: "This project started from a fascination with how order and chaos coexist in the simplest possible rules. The logistic map is a perfect lens: one equation, one parameter, and yet it contains period-doubling cascades, Feigenbaum universality, intermittency, and fully developed chaos. Adding the x₀ axis as a third dimension reveals that the route to chaos is remarkably stable across initial conditions — the geometry of the surface itself tells that story."
            },
          ].map(({ label, accent, body }) => (
            <div key={label} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span className="w-1 h-1 rounded-full" style={{ background: accent, flexShrink: 0 }} />
                <p className="font-mono text-[11px] tracking-widest uppercase" style={{ color: accent }}>{label}</p>
              </div>
              <p className="font-body text-sm leading-relaxed pl-3" style={{ color: "rgba(232,232,240,0.75)", fontFamily: "DM Sans, sans-serif" }}>{body}</p>
            </div>
          ))}
        </div>

        {/* Footer equation */}
        <div className="px-8 py-4 flex items-center gap-3"
          style={{ borderTop: "1px solid var(--border)", background: "rgba(0,0,0,0.2)" }}>
          <span className="font-mono text-[10px] tracking-widest uppercase" style={{ color: "var(--muted)" }}>Logistic Map</span>
          <span style={{ color: "var(--border)" }}>·</span>
          <span className="font-mono text-sm" style={{ color: "var(--accent)" }}>
            x<sub style={{ fontSize: "0.65em" }}>n+1</sub>
            <span style={{ margin: "0 0.4em" }}>=</span>
            r
            <span style={{ margin: "0 0.4em" }}>·</span>
            x<sub style={{ fontSize: "0.65em" }}>n</sub>
            <span style={{ margin: "0 0.4em" }}>·</span>
            (1 − x<sub style={{ fontSize: "0.65em" }}>n</sub>)
          </span>
        </div>
      </motion.div>
    </motion.div>
  );
}

const BifurcationViewer = dynamic(() => import("../components/BifurcationViewer"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center">
      <span className="text-[var(--muted)] font-mono text-sm tracking-widest animate-pulse">
        INITIALISING RENDERER…
      </span>
    </div>
  ),
});

const BifurcationChart2D = dynamic(() => import("../components/BifurcationChart2D"), {
  ssr: false,
});

export default function Home() {
  const [loaded, setLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<"3d" | "2d">("3d");
  const [infoOpen, setInfoOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setLoaded(true), 100);
    return () => clearTimeout(t);
  }, []);

  return (
    <main className="min-h-screen w-full" style={{ background: "var(--bg)" }}>
      {/* ── Top bar ── */}
      <motion.header
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
        className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-8 py-5"
        style={{ borderBottom: "1px solid var(--border)", backdropFilter: "blur(16px)", background: "rgba(5,5,8,0.8)" }}
      >
        <div className="flex items-center gap-4">
          {/* Logo mark */}
          <div className="w-7 h-7 rounded-sm flex items-center justify-center"
            style={{ background: "linear-gradient(135deg, var(--accent2), var(--accent))" }}>
            <span className="text-black font-mono text-xs font-bold">λ</span>
          </div>
          <div>
            <p className="font-mono text-[10px] tracking-[0.25em] uppercase" style={{ color: "var(--muted)" }}>
              Dynamical Systems Lab
            </p>
            <h1 className="font-display text-xl leading-none" style={{ letterSpacing: "0.05em", color: "var(--text)" }}>
              LOGISTIC MAP
            </h1>
          </div>
        </div>

        {/* Equation */}
        <div className="hidden md:flex items-baseline gap-0 px-4 py-2 rounded-md font-mono text-sm"
          style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--accent)", letterSpacing: "0.02em" }}>
          <span>x</span>
          <sub style={{ fontSize: "0.6em", marginRight: "0.35em", color: "var(--muted)" }}>n+1</sub>
          <span style={{ margin: "0 0.4em" }}>=</span>
          <span>r</span>
          <span style={{ margin: "0 0.4em" }}>·</span>
          <span>x</span>
          <sub style={{ fontSize: "0.6em", marginRight: "0.35em", color: "var(--muted)" }}>n</sub>
          <span style={{ margin: "0 0.4em" }}>·</span>
          <span>(1</span>
          <span style={{ margin: "0 0.3em" }}>−</span>
          <span>x</span>
          <sub style={{ fontSize: "0.6em", color: "var(--muted)" }}>n</sub>
          <span>)</span>
        </div>

        {/* Help button + Tab switcher */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setInfoOpen(true)}
            className="w-7 h-7 rounded-full flex items-center justify-center font-mono text-xs transition-all"
            style={{ color: "var(--muted)", border: "1px solid var(--border)", background: "var(--surface)" }}
            title="About this visualisation"
          >
            ?
          </button>
        <div className="flex items-center gap-1 p-1 rounded-lg" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          {(["3d", "2d"] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className="relative px-4 py-1.5 rounded-md font-mono text-xs tracking-widest uppercase transition-colors"
              style={{ color: activeTab === tab ? "var(--bg)" : "var(--muted)" }}
            >
              {activeTab === tab && (
                <motion.div
                  layoutId="tab-bg"
                  className="absolute inset-0 rounded-md"
                  style={{ background: "var(--accent)" }}
                  transition={{ type: "spring", stiffness: 400, damping: 30 }}
                />
              )}
              <span className="relative z-10">{tab === "3d" ? "3D Surface" : "2D Classic"}</span>
            </button>
          ))}
        </div>
        </div>
      </motion.header>

      {/* ── Main canvas area ── */}
      <AnimatePresence mode="wait">
        {activeTab === "3d" ? (
          <motion.div
            key="3d"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
            className="w-full"
            style={{ height: "100vh" }}
          >
            <BifurcationViewer />
          </motion.div>
        ) : (
          <motion.div
            key="2d"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
            className="w-full pt-20"
            style={{ minHeight: "100vh" }}
          >
            <BifurcationChart2D />
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Bottom legend ── */}
      <motion.footer
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.2, duration: 0.8 }}
        className="fixed bottom-0 left-0 right-0 z-50 flex items-center justify-between px-8 py-3"
        style={{ borderTop: "1px solid var(--border)", backdropFilter: "blur(16px)", background: "rgba(5,5,8,0.7)" }}
      >
        <div className="flex items-center gap-5">
          {[
            { label: "Orbits / Lyapunov λ", color: "var(--accent)" },
            { label: "4 map types", color: "var(--accent2)" },
            { label: "Resolution sweep", color: "var(--accent3)" },
            { label: "Orbit tracer — click any point", color: "var(--accent)" },
            { label: "x₀ slicer", color: "var(--accent2)" },
          ].map(({ label, color }) => (
            <div key={label} className="flex items-center gap-1.5">
              <span className="w-1 h-1 rounded-full" style={{ background: color }} />
              <span className="font-mono text-[9px] tracking-wider" style={{ color: "var(--muted)" }}>{label}</span>
            </div>
          ))}
        </div>
        <div className="font-mono text-[10px] tracking-widest uppercase" style={{ color: "var(--muted)" }}>
          Drag · Scroll · Click to trace
        </div>
      </motion.footer>
      {/* ── Info Panel ── */}
      <AnimatePresence>
        {infoOpen && <InfoPanel onClose={() => setInfoOpen(false)} />}
      </AnimatePresence>
    </main>
  );
}
