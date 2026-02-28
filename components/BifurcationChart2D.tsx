"use client";

import { useRef, useEffect, useState } from "react";
import { motion } from "framer-motion";

function densityColor(t: number): string {
  const stops: [number, [number, number, number]][] = [
    [0.00, [2,   0,  20]],
    [0.15, [10,  0,  60]],
    [0.30, [60,  0, 120]],
    [0.50, [140, 0, 100]],
    [0.70, [220, 40,  10]],
    [0.85, [255,120,   0]],
    [1.00, [255,240, 200]],
  ];
  for (let i = 1; i < stops.length; i++) {
    const [t0, c0] = stops[i - 1];
    const [t1, c1] = stops[i];
    if (t <= t1) {
      const f = (t - t0) / (t1 - t0);
      const r = Math.round(c0[0] + f * (c1[0] - c0[0]));
      const g = Math.round(c0[1] + f * (c1[1] - c0[1]));
      const b = Math.round(c0[2] + f * (c1[2] - c0[2]));
      return `rgb(${r},${g},${b})`;
    }
  }
  return "rgb(255,240,200)";
}

export default function BifurcationChart2D() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; r: number; xv: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width, H = canvas.height;
    const R_MIN = 2.5, R_MAX = 4.0;
    const R2D_N = 1200, TRANSIENT = 600, SAMPLES = 400;
    const PAD = { left: 60, right: 20, top: 20, bottom: 50 };
    const pw = W - PAD.left - PAD.right;
    const ph = H - PAD.top - PAD.bottom;

    ctx.fillStyle = "#050508";
    ctx.fillRect(0, 0, W, H);

    // Grid lines
    ctx.strokeStyle = "#0f0f1a";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const y = PAD.top + (i / 5) * ph;
      ctx.beginPath(); ctx.moveTo(PAD.left, y); ctx.lineTo(PAD.left + pw, y); ctx.stroke();
    }

    const r_vals = Array.from({ length: R2D_N }, (_, i) => R_MIN + (i / (R2D_N - 1)) * (R_MAX - R_MIN));
    const xs = new Float64Array(R2D_N).fill(0.5);
    for (let t = 0; t < TRANSIENT; t++) for (let j = 0; j < R2D_N; j++) xs[j] = r_vals[j] * xs[j] * (1 - xs[j]);

    let chunk = 0;
    const CHUNK_SIZE = 20;

    function drawChunk() {
      const end = Math.min(chunk + CHUNK_SIZE, SAMPLES);
      for (let t = chunk; t < end; t++) {
        for (let j = 0; j < R2D_N; j++) {
          xs[j] = r_vals[j] * xs[j] * (1 - xs[j]);
          const px = PAD.left + ((r_vals[j] - R_MIN) / (R_MAX - R_MIN)) * pw;
          const py = PAD.top + (1 - xs[j]) * ph;
          const tNorm = (r_vals[j] - R_MIN) / (R_MAX - R_MIN);
          ctx!.fillStyle = densityColor(tNorm);
          ctx!.globalAlpha = 0.35;
          ctx!.fillRect(px, py, 1.2, 1.2);
        }
      }
      ctx!.globalAlpha = 1;
      chunk = end;

      // Axes
      ctx!.strokeStyle = "#2a2a3a";
      ctx!.lineWidth = 1;
      ctx!.beginPath(); ctx!.moveTo(PAD.left, PAD.top); ctx!.lineTo(PAD.left, PAD.top + ph); ctx!.lineTo(PAD.left + pw, PAD.top + ph); ctx!.stroke();

      ctx!.fillStyle = "#5a5a72";
      ctx!.font = "10px 'DM Mono', monospace";
      for (let r = 2.5; r <= 4.01; r += 0.25) {
        const px = PAD.left + ((r - R_MIN) / (R_MAX - R_MIN)) * pw;
        ctx!.fillText(r.toFixed(2), px - 10, PAD.top + ph + 18);
        ctx!.strokeStyle = "#1a1a2e";
        ctx!.beginPath(); ctx!.moveTo(px, PAD.top + ph); ctx!.lineTo(px, PAD.top + ph + 4); ctx!.stroke();
      }
      for (let v = 0; v <= 1.01; v += 0.2) {
        const py = PAD.top + (1 - v) * ph;
        ctx!.fillStyle = "#5a5a72";
        ctx!.fillText(v.toFixed(1), PAD.left - 34, py + 3);
      }

      ctx!.fillStyle = "#5a5a72";
      ctx!.font = "10px 'DM Mono', monospace";
      ctx!.fillText("r", PAD.left + pw / 2, PAD.top + ph + 40);
      ctx!.save();
      ctx!.translate(14, PAD.top + ph / 2);
      ctx!.rotate(-Math.PI / 2);
      ctx!.fillText("x (attractor)", -30, 0);
      ctx!.restore();

      if (chunk < SAMPLES) requestAnimationFrame(drawChunk);
      else setRendered(true);
    }

    drawChunk();
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (canvas.width / rect.width);
    const cy = (e.clientY - rect.top) * (canvas.height / rect.height);
    const PAD = { left: 60, right: 20, top: 20, bottom: 50 };
    const pw = canvas.width - PAD.left - PAD.right;
    const ph = canvas.height - PAD.top - PAD.bottom;
    if (cx < PAD.left || cx > PAD.left + pw || cy < PAD.top || cy > PAD.top + ph) { setHover(null); return; }
    const r = 2.5 + ((cx - PAD.left) / pw) * 1.5;
    const xv = 1 - (cy - PAD.top) / ph;
    setHover({ x: e.clientX, y: e.clientY, r, xv });
  };

  return (
    <div className="flex flex-col items-center gap-6 px-8 pb-20">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-5xl"
      >
        <div className="mb-4 flex items-end justify-between">
          <div>
            <p className="font-mono text-[10px] tracking-[0.3em] uppercase" style={{ color: "var(--muted)" }}>Classic Reference</p>
            <h2 className="font-display text-3xl" style={{ color: "var(--text)", letterSpacing: "0.05em" }}>
              2D BIFURCATION DIAGRAM
            </h2>
          </div>
          <p className="font-mono text-xs" style={{ color: "var(--muted)" }}>x₀ = 0.5 · 1200 r-values · 400 samples</p>
        </div>

        <div className="relative rounded-lg overflow-hidden" style={{ border: "1px solid var(--border)" }}>
          <canvas
            ref={canvasRef}
            width={1100}
            height={520}
            className="w-full"
            style={{ display: "block" }}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHover(null)}
          />
          {!rendered && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span className="font-mono text-xs tracking-widest animate-pulse" style={{ color: "var(--muted)" }}>
                RENDERING…
              </span>
            </div>
          )}
        </div>

        {hover && (
          <div className="mt-3 font-mono text-xs flex gap-6" style={{ color: "var(--muted)" }}>
            <span>r = <span style={{ color: "var(--accent)" }}>{hover.r.toFixed(4)}</span></span>
            <span>x ≈ <span style={{ color: "var(--accent2)" }}>{hover.xv.toFixed(4)}</span></span>
          </div>
        )}

        {/* Annotations */}
        <div className="mt-6 flex gap-4 flex-wrap">
          {[
            { label: "Period-1", r: "r < 3.0", desc: "Single stable fixed point" },
            { label: "Period-2", r: "r ≈ 3.0", desc: "First bifurcation" },
            { label: "Chaos onset", r: "r ≈ 3.57", desc: "Feigenbaum point" },
            { label: "Full chaos", r: "r = 4.0", desc: "Invariant measure on [0,1]" },
          ].map(({ label, r, desc }) => (
            <div key={label} className="flex-1 min-w-40 rounded-lg p-3" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
              <p className="font-mono text-[10px] tracking-wider uppercase mb-1" style={{ color: "var(--accent)" }}>{label}</p>
              <p className="font-mono text-xs mb-0.5" style={{ color: "var(--text)" }}>{r}</p>
              <p className="font-mono text-[10px]" style={{ color: "var(--muted)" }}>{desc}</p>
            </div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
