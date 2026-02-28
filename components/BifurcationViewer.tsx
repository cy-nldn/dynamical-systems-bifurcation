"use client";

import {
  useRef, useMemo, useEffect, useState, useCallback, useTransition
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Line } from "@react-three/drei";
import * as THREE from "three";
import { motion, AnimatePresence } from "framer-motion";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
export type MapType = "logistic" | "sine" | "cubic" | "tent";

interface BifData {
  points: Float32Array;   // interleaved x,y,z
  colors: Float32Array;   // interleaved r,g,b  (same length as points)
  count: number;
  lyapunov: Float32Array; // interleaved x,y,z for Lyapunov surface
  lyapColors: Float32Array;
  lyapCount: number;
  r_min: number; r_max: number;
  x0_min: number; x0_max: number;
  R_STEPS: number; X0_STEPS: number;
  mapType: MapType;
}

// ─────────────────────────────────────────────────────────────────────────────
// Map functions
// ─────────────────────────────────────────────────────────────────────────────
function applyMap(mapType: MapType, r: number, x: number): number {
  switch (mapType) {
    case "logistic": return r * x * (1 - x);
    case "sine":     return r * Math.sin(Math.PI * x);
    case "cubic":    return r * x * (1 - x * x);
    case "tent":     return x < 0.5 ? r * x : r * (1 - x);
  }
}

function mapLabel(m: MapType): string {
  switch (m) {
    case "logistic": return "r·x·(1−x)";
    case "sine":     return "r·sin(πx)";
    case "cubic":    return "r·x·(1−x²)";
    case "tent":     return "r·min(x, 1−x)";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Color maps
// ─────────────────────────────────────────────────────────────────────────────
function orbitColor(rNorm: number): [number, number, number] {
  const stops: [number, [number, number, number]][] = [
    [0.00, [20,  10, 120]],
    [0.28, [60,  20, 200]],
    [0.45, [120,  0, 180]],
    [0.58, [200, 30, 100]],
    [0.72, [240, 80,  20]],
    [0.85, [255,160,   0]],
    [1.00, [255,240, 180]],
  ];
  for (let i = 1; i < stops.length; i++) {
    const [t0, c0] = stops[i - 1];
    const [t1, c1] = stops[i];
    if (rNorm <= t1) {
      const f = (rNorm - t0) / (t1 - t0);
      return [c0[0]+f*(c1[0]-c0[0]), c0[1]+f*(c1[1]-c0[1]), c0[2]+f*(c1[2]-c0[2])];
    }
  }
  return [255, 240, 180];
}

// Lyapunov: blue (negative/periodic) → black (zero/boundary) → red (positive/chaos)
function lyapColor(lambda: number): [number, number, number] {
  const t = Math.max(-3, Math.min(1, lambda));
  if (t < 0) {
    const f = t / -3; // 0..1 as lambda goes -3..0
    return [
      Math.round(10 + f * 20),
      Math.round(40 + f * 100),
      Math.round(180 + f * 60),
    ];
  } else {
    const f = Math.min(t, 1);
    return [
      Math.round(180 + f * 75),
      Math.round(20 - f * 20),
      Math.round(20 - f * 20),
    ];
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Core computation (runs in useEffect, chunked)
// ─────────────────────────────────────────────────────────────────────────────
interface ComputeOptions {
  mapType: MapType;
  resolution: number; // 1..100 percentage → scales R_STEPS / X0_STEPS
  onProgress: (p: number) => void;
  onDone: (d: BifData) => void;
}

function startCompute({ mapType, resolution, onProgress, onDone }: ComputeOptions): () => void {
  let cancelled = false;

  const R_MIN = 2.5, R_MAX = 4.0, X0_MIN = 0.1, X0_MAX = 0.9;
  const R_STEPS  = Math.max(60,  Math.round(60  + (resolution / 100) * 260));
  const X0_STEPS = Math.max(15,  Math.round(15  + (resolution / 100) * 45));
  const TRANSIENT = 500, SAMPLES = 100;

  const r_vals  = Array.from({length: R_STEPS},  (_, i) => R_MIN  + (i/(R_STEPS -1))*(R_MAX -R_MIN));
  const x0_vals = Array.from({length: X0_STEPS}, (_, i) => X0_MIN + (i/(X0_STEPS-1))*(X0_MAX-X0_MIN));

  // orbit points
  const MAX_PTS = R_STEPS * X0_STEPS * SAMPLES;
  const positions = new Float32Array(MAX_PTS * 3);
  const colors    = new Float32Array(MAX_PTS * 3);
  let pIdx = 0;

  // lyapunov surface: one point per (r, x0)
  const lyapPos = new Float32Array(R_STEPS * X0_STEPS * 3);
  const lyapCol = new Float32Array(R_STEPS * X0_STEPS * 3);
  let lIdx = 0;

  const WIDTH = 6, HEIGHT = 4, DEPTH = 4;

  let x0Idx = 0;

  function processSlice() {
    if (cancelled) return;
    if (x0Idx >= X0_STEPS) {
      onDone({
        points: positions.slice(0, pIdx * 3),
        colors: colors.slice(0, pIdx * 3),
        count: pIdx,
        lyapunov: lyapPos.slice(0, lIdx * 3),
        lyapColors: lyapCol.slice(0, lIdx * 3),
        lyapCount: lIdx,
        r_min: R_MIN, r_max: R_MAX, x0_min: X0_MIN, x0_max: X0_MAX,
        R_STEPS, X0_STEPS, mapType,
      });
      return;
    }

    const x0 = x0_vals[x0Idx];
    const x0Norm = (x0 - X0_MIN) / (X0_MAX - X0_MIN);
    const wz = (x0Norm - 0.5) * DEPTH;

    for (let j = 0; j < R_STEPS; j++) {
      const r = r_vals[j];
      const rNorm = (r - R_MIN) / (R_MAX - R_MIN);
      const wx = (rNorm - 0.5) * WIDTH;

      // ── orbit ──
      let x = x0;
      for (let t = 0; t < TRANSIENT; t++) x = applyMap(mapType, r, x);
      for (let t = 0; t < SAMPLES; t++) {
        x = applyMap(mapType, r, x);
        const wy = x * HEIGHT - HEIGHT / 2;
        positions[pIdx*3+0] = wx;
        positions[pIdx*3+1] = wy;
        positions[pIdx*3+2] = wz;
        const [cr, cg, cb] = orbitColor(rNorm);
        colors[pIdx*3+0] = cr/255; colors[pIdx*3+1] = cg/255; colors[pIdx*3+2] = cb/255;
        pIdx++;
      }

      // ── lyapunov exponent ──
      let lx = x0 + 1e-10; // tiny offset for finite-diff (fallback)
      let sumLog = 0;
      lx = x0;
      for (let t = 0; t < TRANSIENT; t++) lx = applyMap(mapType, r, lx);
      for (let t = 0; t < 200; t++) {
        lx = applyMap(mapType, r, lx);
        let deriv = 0;
        switch (mapType) {
          case "logistic": deriv = r * (1 - 2 * lx); break;
          case "sine":     deriv = r * Math.PI * Math.cos(Math.PI * lx); break;
          case "cubic":    deriv = r * (1 - 3 * lx * lx); break;
          case "tent":     deriv = lx < 0.5 ? r : -r; break;
        }
        const absDeriv = Math.abs(deriv);
        sumLog += absDeriv > 1e-12 ? Math.log(absDeriv) : -20;
      }
      const lambda = sumLog / 200;
      const lyapHeight = Math.max(-2, Math.min(2, lambda * 1.5));

      lyapPos[lIdx*3+0] = wx;
      lyapPos[lIdx*3+1] = lyapHeight;
      lyapPos[lIdx*3+2] = wz;
      const [lr, lg, lb] = lyapColor(lambda);
      lyapCol[lIdx*3+0] = lr/255; lyapCol[lIdx*3+1] = lg/255; lyapCol[lIdx*3+2] = lb/255;
      lIdx++;
    }

    x0Idx++;
    onProgress(Math.round((x0Idx / X0_STEPS) * 92));
    setTimeout(processSlice, 0);
  }

  processSlice();
  return () => { cancelled = true; };
}

// ─────────────────────────────────────────────────────────────────────────────
// Lyapunov surface mesh (triangulated grid)
// ─────────────────────────────────────────────────────────────────────────────
function LyapunovSurface({ data }: { data: BifData }) {
  const meshRef = useRef<THREE.Mesh>(null);

  const geometry = useMemo(() => {
    const { R_STEPS, X0_STEPS, lyapunov, lyapColors } = data;
    const geo = new THREE.BufferGeometry();

    // We have R_STEPS * X0_STEPS points in row-major order (j=r, i=x0)
    const verts: number[] = [];
    const cols: number[] = [];
    const idxs: number[] = [];

    for (let i = 0; i < X0_STEPS; i++) {
      for (let j = 0; j < R_STEPS; j++) {
        const base = (i * R_STEPS + j) * 3;
        verts.push(lyapunov[base], lyapunov[base+1], lyapunov[base+2]);
        cols.push(lyapColors[base], lyapColors[base+1], lyapColors[base+2]);
      }
    }

    for (let i = 0; i < X0_STEPS - 1; i++) {
      for (let j = 0; j < R_STEPS - 1; j++) {
        const a = i * R_STEPS + j;
        const b = a + 1;
        const c = (i + 1) * R_STEPS + j;
        const d = c + 1;
        idxs.push(a, b, c, b, d, c);
      }
    }

    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    geo.setIndex(idxs);
    geo.computeVertexNormals();
    return geo;
  }, [data]);

  useFrame((_, dt) => {
    if (meshRef.current) meshRef.current.rotation.y += dt * 0.035;
  });

  return (
    <mesh ref={meshRef} geometry={geometry}>
      <meshStandardMaterial vertexColors side={THREE.DoubleSide} roughness={0.5} metalness={0.05} />
    </mesh>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Orbit point cloud
// ─────────────────────────────────────────────────────────────────────────────
function PointCloud({ data, resolution }: { data: BifData; resolution: number }) {
  const pointsRef = useRef<THREE.Points>(null);

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(data.points, 3));
    geo.setAttribute("color",    new THREE.BufferAttribute(data.colors, 3));
    return geo;
  }, [data]);

  useFrame((_, dt) => {
    if (pointsRef.current) pointsRef.current.rotation.y += dt * 0.035;
  });

  const ptSize = 0.007 + (resolution / 100) * 0.006;

  return (
    <points ref={pointsRef} geometry={geometry}>
      <pointsMaterial vertexColors size={ptSize} sizeAttenuation transparent opacity={0.8} depthWrite={false} />
    </points>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Cross-section slicer — 2D canvas inside 3D overlay
// ─────────────────────────────────────────────────────────────────────────────
function SlicerPlane({ sliceX0Norm, data }: { sliceX0Norm: number; data: BifData }) {
  const WIDTH = 6, DEPTH = 4;
  const wz = (sliceX0Norm - 0.5) * DEPTH;

  // Translucent slice plane
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(WIDTH, 4);
    g.rotateY(Math.PI / 2);
    return g;
  }, []);

  return (
    <mesh position={[0, 0, wz]} geometry={geo}>
      <meshBasicMaterial color="#00f5c4" transparent opacity={0.06} side={THREE.DoubleSide} />
    </mesh>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2D cross-section canvas
// ─────────────────────────────────────────────────────────────────────────────
function CrossSection({ x0: targetX0, data, mapType }: { x0: number; data: BifData; mapType: MapType }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = canvas.width, H = canvas.height;

    ctx.fillStyle = "#050508";
    ctx.fillRect(0, 0, W, H);

    // Grid lines
    ctx.strokeStyle = "#0f0f18";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = (i / 4) * H;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    for (let i = 0; i <= 6; i++) {
      const x = (i / 6) * W;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }

    const R_MIN = 2.5, R_MAX = 4.0;
    const R2D = 600;
    const r_vals = Array.from({length: R2D}, (_, i) => R_MIN + (i/(R2D-1))*(R_MAX-R_MIN));

    let x = targetX0;
    for (let t = 0; t < 500; t++) x = applyMap(mapType, r_vals[0], x);

    for (let j = 0; j < R2D; j++) {
      let xr = targetX0;
      for (let t = 0; t < 500; t++) xr = applyMap(mapType, r_vals[j], xr);
      const rNorm = j / (R2D - 1);
      const [cr, cg, cb] = orbitColor(rNorm);
      ctx.fillStyle = `rgba(${Math.round(cr)},${Math.round(cg)},${Math.round(cb)},0.4)`;
      for (let t = 0; t < 150; t++) {
        xr = applyMap(mapType, r_vals[j], xr);
        if (isNaN(xr) || xr < 0 || xr > 1) break;
        const px = rNorm * W;
        const py = (1 - xr) * H;
        ctx.fillRect(px, py, 1.5, 1.5);
      }
    }

    // Label
    ctx.fillStyle = "rgba(90,90,114,0.9)";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.fillText(`x₀ = ${targetX0.toFixed(3)}`, 6, 12);
  }, [targetX0, data, mapType]);

  return (
    <canvas ref={canvasRef} width={320} height={180}
      style={{ width: "100%", height: "100%", display: "block" }} />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Orbit tracer panel — animates a single (r, x0) orbit
// ─────────────────────────────────────────────────────────────────────────────
function OrbitTracer({ r, x0, mapType }: { r: number; x0: number; mapType: MapType }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef   = useRef<number>(0);
  const stateRef  = useRef<{ x: number; pts: [number,number][]; step: number }>({
    x: x0, pts: [], step: 0
  });

  useEffect(() => {
    const s = stateRef.current;
    s.x = x0; s.pts = []; s.step = 0;
    // burn transients
    for (let t = 0; t < 200; t++) s.x = applyMap(mapType, r, s.x);

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rawCtx = canvas.getContext("2d");
    if (!rawCtx) return;
    const ctx = rawCtx;
    const W = canvas.width, H = canvas.height;

    function frame() {
      // add a few points per frame
      for (let k = 0; k < 3; k++) {
        s.x = applyMap(mapType, r, s.x);
        if (isNaN(s.x) || s.x < 0 || s.x > 1) { s.x = x0; }
        s.pts.push([s.step, s.x]);
        s.step++;
      }
      if (s.pts.length > 80) s.pts.shift();

      ctx.fillStyle = "rgba(5,5,8,0.35)";
      ctx.fillRect(0, 0, W, H);

      // cobweb
      const mapLine = (xv: number) => applyMap(mapType, r, xv);
      ctx.strokeStyle = "rgba(0,245,196,0.12)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let xi = 0; xi < 100; xi++) {
        const xp = xi / 99;
        const yp = mapLine(xp);
        const px = xp * W, py = (1 - yp) * H;
        if (xi === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // diagonal
      ctx.strokeStyle = "rgba(90,90,114,0.2)";
      ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(W, 0); ctx.stroke();

      // orbit path
      if (s.pts.length > 1) {
        ctx.strokeStyle = "rgba(255,120,0,0.7)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        s.pts.forEach(([step, xv], i) => {
          const px = ((step % 80) / 79) * W;
          const py = (1 - xv) * H;
          i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        });
        ctx.stroke();
      }

      // current point
      const cur = s.pts[s.pts.length - 1];
      if (cur) {
        const px = ((cur[0] % 80) / 79) * W;
        const py = (1 - cur[1]) * H;
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fillStyle = "#ff4500";
        ctx.fill();
      }

      // labels
      ctx.fillStyle = "rgba(90,90,114,0.9)";
      ctx.font = "9px 'DM Mono', monospace";
      ctx.fillText(`r=${r.toFixed(3)}  x₀=${x0.toFixed(3)}`, 5, 12);

      animRef.current = requestAnimationFrame(frame);
    }

    animRef.current = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(animRef.current);
  }, [r, x0, mapType]);

  return (
    <canvas ref={canvasRef} width={320} height={180}
      style={{ width: "100%", height: "100%", display: "block" }} />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Hover readout
// ─────────────────────────────────────────────────────────────────────────────
function HoverReadout({ data, onHover, onClickPoint }: {
  data: BifData;
  onHover: (v: { r: number; x: number; x0: number } | null) => void;
  onClickPoint: (v: { r: number; x: number; x0: number }) => void;
}) {
  const { camera, gl, scene } = useThree();
  const raycaster = useMemo(() => {
    const rc = new THREE.Raycaster();
    rc.params.Points = { threshold: 0.08 };
    return rc;
  }, []);
  const mouse = useMemo(() => new THREE.Vector2(), []);

  useEffect(() => {
    const canvas = gl.domElement;
    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const pts = scene.children.filter(c => c instanceof THREE.Points) as THREE.Points[];
      const hits = raycaster.intersectObjects(pts, true);
      if (hits.length > 0 && hits[0].index !== undefined) {
        const hit = hits[0] as THREE.Intersection<THREE.Points>;
        const idx = hit.index!;
        const geom = hit.object.geometry as THREE.BufferGeometry;
        const pos = geom.attributes.position as THREE.BufferAttribute;
        const wx = pos.getX(idx), wy = pos.getY(idx), wz = pos.getZ(idx);
        const r  = 2.5 + (wx / 6 + 0.5) * 1.5;
        const x  = (wy + 2) / 4;
        const x0 = 0.1 + (wz / 4 + 0.5) * 0.8;
        onHover({ r, x, x0 });
      } else {
        onHover(null);
      }
    };
    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const pts = scene.children.filter(c => c instanceof THREE.Points) as THREE.Points[];
      const hits = raycaster.intersectObjects(pts, true);
      if (hits.length > 0 && hits[0].index !== undefined) {
        const hit = hits[0] as THREE.Intersection<THREE.Points>;
        const idx = hit.index!;
        const geom = hit.object.geometry as THREE.BufferGeometry;
        const pos = geom.attributes.position as THREE.BufferAttribute;
        const wx = pos.getX(idx), wy = pos.getY(idx), wz = pos.getZ(idx);
        const r  = 2.5 + (wx / 6 + 0.5) * 1.5;
        const x  = (wy + 2) / 4;
        const x0 = 0.1 + (wz / 4 + 0.5) * 0.8;
        onClickPoint({ r, x, x0 });
      }
    };
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("click", onClick);
    return () => {
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("click", onClick);
    };
  }, [camera, gl, scene, data, onHover, onClickPoint, raycaster, mouse]);

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Scene
// ─────────────────────────────────────────────────────────────────────────────
type ViewMode = "orbits" | "lyapunov";

function Scene({ data, viewMode, sliceX0Norm, showSlicer, resolution, onHover, onClickPoint }: {
  data: BifData; viewMode: ViewMode; sliceX0Norm: number; showSlicer: boolean;
  resolution: number;
  onHover: (v: { r: number; x: number; x0: number } | null) => void;
  onClickPoint: (v: { r: number; x: number; x0: number }) => void;
}) {
  return (
    <>
      <color attach="background" args={["#050508"]} />
      <fog attach="fog" args={["#050508", 16, 28]} />
      <ambientLight intensity={viewMode === "lyapunov" ? 0.6 : 1} />
      {viewMode === "lyapunov" && (
        <>
          <directionalLight position={[5, 8, 5]} intensity={0.8} />
          <directionalLight position={[-5, 3, -3]} intensity={0.3} color="#4466ff" />
        </>
      )}
      {viewMode === "orbits"   && <PointCloud    data={data} resolution={resolution} />}
      {viewMode === "lyapunov" && <LyapunovSurface data={data} />}
      {showSlicer && <SlicerPlane sliceX0Norm={sliceX0Norm} data={data} />}
      <gridHelper args={[8, 20, "#111120", "#0d0d18"]} position={[0, -2.02, 0]} />
      <HoverReadout data={data} onHover={onHover} onClickPoint={onClickPoint} />
      <OrbitControls enablePan minDistance={3} maxDistance={20}
        minPolarAngle={0.05} maxPolarAngle={Math.PI / 1.8} makeDefault />
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Colour legend
// ─────────────────────────────────────────────────────────────────────────────
function ColourLegend({ viewMode }: { viewMode: ViewMode }) {
  const stops = Array.from({length: 100}, (_, i) => {
    if (viewMode === "lyapunov") {
      const lambda = -3 + (i / 99) * 4;
      const [r, g, b] = lyapColor(lambda);
      return `rgb(${r},${g},${b})`;
    }
    const [r, g, b] = orbitColor(i / 99);
    return `rgb(${r},${g},${b})`;
  });

  return (
    <div className="absolute right-6 top-1/2 -translate-y-1/2 flex flex-col items-end gap-2">
      <span className="font-mono text-[9px] tracking-widest uppercase"
        style={{ color: "var(--muted)", writingMode: "vertical-rl", transform: "rotate(180deg)", marginBottom: 4 }}>
        {viewMode === "lyapunov" ? "λ exponent" : "r → chaos"}
      </span>
      <div style={{ width: 8, height: 180,
        background: `linear-gradient(to top,${stops.join(",")})`,
        borderRadius: 4, border: "1px solid rgba(255,255,255,0.07)" }} />
      <div className="flex flex-col justify-between"
        style={{ height: 180, position: "absolute", right: 22, top: 28 }}>
        {viewMode === "lyapunov"
          ? ["λ>0 chaos", "λ=0 edge", "λ<0 order"].map((l, i) => (
              <span key={i} className="font-mono text-[8px]" style={{ color: "var(--muted)" }}>{l}</span>
            ))
          : ["r=4.0", "", "r=2.5"].map((l, i) => (
              <span key={i} className="font-mono text-[8px]" style={{ color: "var(--muted)" }}>{l}</span>
            ))
        }
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Loading screen
// ─────────────────────────────────────────────────────────────────────────────
function LoadingScreen({ progress, mapType, resolution }: { progress: number; mapType: MapType; resolution: number }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 z-10"
      style={{ background: "var(--bg)" }}>
      <p className="font-mono text-[10px] tracking-[0.4em] uppercase" style={{ color: "var(--muted)" }}>
        Computing {mapType} map
      </p>
      <h2 className="font-display text-6xl" style={{ color: "var(--text)", letterSpacing: "0.1em" }}>
        {Math.round(progress)}%
      </h2>
      <div className="w-56 h-px relative" style={{ background: "var(--surface)" }}>
        <motion.div className="absolute inset-y-0 left-0" style={{ background: "var(--accent)" }}
          animate={{ width: `${progress}%` }} transition={{ duration: 0.2 }} />
      </div>
      <p className="font-mono text-[9px] tracking-widest" style={{ color: "var(--muted)" }}>
        Resolution {resolution}% · f(x) = {mapLabel(mapType)}
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Control panel pill
// ─────────────────────────────────────────────────────────────────────────────
interface ControlsProps {
  viewMode: ViewMode; setViewMode: (v: ViewMode) => void;
  mapType: MapType; setMapType: (m: MapType) => void;
  resolution: number; setResolution: (r: number) => void;
  sweeping: boolean; setSweeping: (s: boolean) => void;
  showSlicer: boolean; setShowSlicer: (s: boolean) => void;
  sliceX0Norm: number; setSliceX0Norm: (v: number) => void;
}

function ControlPanel(p: ControlsProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3, duration: 0.5 }}
      className="absolute bottom-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-4 py-2.5 rounded-full"
      style={{ background: "rgba(13,13,20,0.92)", border: "1px solid var(--border)", backdropFilter: "blur(16px)", flexWrap: "wrap", justifyContent: "center", maxWidth: "96vw" }}
    >
      {/* View mode */}
      <div className="flex gap-1">
        {(["orbits", "lyapunov"] as ViewMode[]).map(v => (
          <button key={v} onClick={() => p.setViewMode(v)}
            className="px-3 py-1 rounded-full font-mono text-[10px] tracking-wider uppercase transition-all"
            style={{
              background: p.viewMode === v ? "var(--accent)" : "transparent",
              color: p.viewMode === v ? "var(--bg)" : "var(--muted)",
              border: p.viewMode === v ? "none" : "1px solid var(--border)"
            }}>
            {v === "orbits" ? "Orbits" : "Lyapunov λ"}
          </button>
        ))}
      </div>

      <div style={{ width: 1, height: 20, background: "var(--border)" }} />

      {/* Map type */}
      <div className="flex gap-1">
        {(["logistic", "sine", "cubic", "tent"] as MapType[]).map(m => (
          <button key={m} onClick={() => p.setMapType(m)}
            className="px-2.5 py-1 rounded-full font-mono text-[10px] tracking-wider uppercase transition-all"
            style={{
              background: p.mapType === m ? "var(--accent2)" : "transparent",
              color: p.mapType === m ? "#fff" : "var(--muted)",
              border: p.mapType === m ? "none" : "1px solid var(--border)"
            }}>
            {m}
          </button>
        ))}
      </div>

      <div style={{ width: 1, height: 20, background: "var(--border)" }} />

      {/* Resolution sweep */}
      <div className="flex items-center gap-2">
        <span className="font-mono text-[9px]" style={{ color: "var(--muted)" }}>RES</span>
        <input type="range" min={10} max={100} step={5} value={p.resolution}
          onChange={e => { p.setSweeping(false); p.setResolution(Number(e.target.value)); }}
          className="w-20 accent-[var(--accent)]" style={{ accentColor: "var(--accent)" }} />
        <span className="font-mono text-[9px] w-7" style={{ color: "var(--accent)" }}>{p.resolution}%</span>
        <button onClick={() => p.setSweeping(!p.sweeping)}
          className="px-2.5 py-1 rounded-full font-mono text-[9px] uppercase tracking-wider transition-all"
          style={{
            background: p.sweeping ? "var(--accent3)" : "transparent",
            color: p.sweeping ? "#fff" : "var(--muted)",
            border: p.sweeping ? "none" : "1px solid var(--border)"
          }}>
          {p.sweeping ? "■ Stop" : "▶ Sweep"}
        </button>
      </div>

      <div style={{ width: 1, height: 20, background: "var(--border)" }} />

      {/* Slicer */}
      <div className="flex items-center gap-2">
        <button onClick={() => p.setShowSlicer(!p.showSlicer)}
          className="px-2.5 py-1 rounded-full font-mono text-[9px] uppercase tracking-wider transition-all"
          style={{
            background: p.showSlicer ? "var(--accent)" : "transparent",
            color: p.showSlicer ? "var(--bg)" : "var(--muted)",
            border: p.showSlicer ? "none" : "1px solid var(--border)"
          }}>
          Slicer
        </button>
        {p.showSlicer && (
          <input type="range" min={0} max={100} step={1} value={Math.round(p.sliceX0Norm * 100)}
            onChange={e => p.setSliceX0Norm(Number(e.target.value) / 100)}
            className="w-20" style={{ accentColor: "var(--accent)" }} />
        )}
      </div>
    </motion.div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main export
// ─────────────────────────────────────────────────────────────────────────────
export default function BifurcationViewer() {
  const [data, setData]         = useState<BifData | null>(null);
  const [progress, setProgress] = useState(0);
  const [hover, setHover]       = useState<{ r: number; x: number; x0: number } | null>(null);
  const [tracedPoint, setTracedPoint] = useState<{ r: number; x: number; x0: number } | null>(null);

  // Controls
  const [viewMode, setViewMode]       = useState<ViewMode>("orbits");
  const [mapType, setMapType]         = useState<MapType>("logistic");
  const [resolution, setResolution]   = useState(40);
  const [sweeping, setSweeping]       = useState(false);
  const [showSlicer, setShowSlicer]   = useState(false);
  const [sliceX0Norm, setSliceX0Norm] = useState(0.5);

  const cancelRef = useRef<(() => void) | null>(null);

  // Recompute whenever map or resolution changes
  useEffect(() => {
    if (cancelRef.current) cancelRef.current();
    setData(null);
    setProgress(0);

    cancelRef.current = startCompute({
      mapType,
      resolution,
      onProgress: setProgress,
      onDone: setData,
    });

    return () => { if (cancelRef.current) cancelRef.current(); };
  }, [mapType, resolution]);

  // Sweep animation — slowly increases resolution
  useEffect(() => {
    if (!sweeping) return;
    if (resolution >= 100) { setSweeping(false); return; }
    const tid = setTimeout(() => {
      setResolution(r => Math.min(100, r + 5));
    }, 1800); // wait for compute to finish roughly
    return () => clearTimeout(tid);
  }, [sweeping, resolution, data]); // re-trigger when data arrives

  const handleHover     = useCallback((v: typeof hover) => setHover(v), []);
  const handleClickPt   = useCallback((v: typeof tracedPoint) => setTracedPoint(v), []);
  const sliceX0 = 0.1 + sliceX0Norm * 0.8;

  return (
    <div className="relative w-full h-full" style={{ paddingTop: 64 }}>
      {!data && <LoadingScreen progress={progress} mapType={mapType} resolution={resolution} />}

      {data && (
        <>
          <Canvas camera={{ position: [5, 1.5, 7], fov: 48 }} dpr={[1, 2]}
            style={{ width: "100%", height: "calc(100vh - 64px)" }}>
            <Scene data={data} viewMode={viewMode} sliceX0Norm={sliceX0Norm}
              showSlicer={showSlicer} resolution={resolution}
              onHover={handleHover} onClickPoint={handleClickPt} />
          </Canvas>

          <ColourLegend viewMode={viewMode} />

          {/* ── Hover tooltip ── */}
          <AnimatePresence>
            {hover && (
              <motion.div key="tip" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="absolute left-6 bottom-28 pointer-events-none"
                style={{ background: "rgba(10,10,18,0.92)", border: "1px solid var(--border)",
                  backdropFilter: "blur(12px)", borderRadius: 8, padding: "10px 16px" }}>
                <p className="font-mono text-[8px] tracking-widest uppercase mb-1.5" style={{ color: "var(--muted)" }}>
                  Click to trace orbit
                </p>
                {[
                  { label: "r",  value: hover.r.toFixed(4),  color: "var(--accent)" },
                  { label: "x₀", value: hover.x0.toFixed(4), color: "var(--accent2)" },
                  { label: "x",  value: hover.x.toFixed(4),  color: "var(--accent3)" },
                ].map(({ label, value, color }) => (
                  <div key={label} className="flex items-center justify-between gap-8 font-mono text-xs">
                    <span style={{ color: "var(--muted)" }}>{label}</span>
                    <span style={{ color }}>{value}</span>
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Orbit tracer panel ── */}
          <AnimatePresence>
            {tracedPoint && (
              <motion.div key="tracer"
                initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}
                className="absolute top-24 right-6 rounded-lg overflow-hidden"
                style={{ width: 280, border: "1px solid var(--border)", background: "rgba(10,10,18,0.95)", backdropFilter: "blur(12px)" }}>
                <div className="flex items-center justify-between px-3 py-2"
                  style={{ borderBottom: "1px solid var(--border)" }}>
                  <span className="font-mono text-[9px] tracking-widest uppercase" style={{ color: "var(--accent3)" }}>
                    Orbit Tracer
                  </span>
                  <button onClick={() => setTracedPoint(null)}
                    className="font-mono text-xs" style={{ color: "var(--muted)" }}>×</button>
                </div>
                <div style={{ height: 160 }}>
                  <OrbitTracer r={tracedPoint.r} x0={tracedPoint.x0} mapType={mapType} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Cross-section slicer panel ── */}
          <AnimatePresence>
            {showSlicer && (
              <motion.div key="slicer"
                initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}
                className="absolute rounded-lg overflow-hidden"
                style={{
                  top: tracedPoint ? "calc(24px + 64px + 180px + 48px)" : "96px",
                  right: 24, width: 280,
                  border: "1px solid var(--border)", background: "rgba(10,10,18,0.95)", backdropFilter: "blur(12px)"
                }}>
                <div className="flex items-center justify-between px-3 py-2"
                  style={{ borderBottom: "1px solid var(--border)" }}>
                  <span className="font-mono text-[9px] tracking-widest uppercase" style={{ color: "var(--accent)" }}>
                    Slice · x₀ = {sliceX0.toFixed(3)}
                  </span>
                </div>
                <div style={{ height: 160 }}>
                  <CrossSection x0={sliceX0} data={data} mapType={mapType} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Info badge ── */}
          <div className="absolute left-6 top-20 font-mono text-[10px] tracking-widest uppercase" style={{ color: "var(--muted)" }}>
            <div style={{ color: "var(--text)" }}>
              {viewMode === "orbits" ? "3D Bifurcation Diagram" : "Lyapunov Exponent Surface"}
            </div>
            <div className="mt-0.5" style={{ color: "var(--accent)", fontSize: 9 }}>
              {(data.count).toLocaleString()} pts · {mapType} · {resolution}% res
            </div>
            <div className="mt-1 flex flex-col gap-0.5" style={{ fontSize: 9 }}>
              <span>X: r (growth rate 2.5→4.0)</span>
              <span>Y: {viewMode === "lyapunov" ? "λ (Lyapunov exponent)" : "x (attractor value)"}</span>
              <span>Z: x₀ (initial condition)</span>
            </div>
          </div>

          <ControlPanel
            viewMode={viewMode} setViewMode={setViewMode}
            mapType={mapType} setMapType={m => { setMapType(m); setTracedPoint(null); }}
            resolution={resolution} setResolution={setResolution}
            sweeping={sweeping} setSweeping={setSweeping}
            showSlicer={showSlicer} setShowSlicer={setShowSlicer}
            sliceX0Norm={sliceX0Norm} setSliceX0Norm={setSliceX0Norm}
          />
        </>
      )}
    </div>
  );
}
