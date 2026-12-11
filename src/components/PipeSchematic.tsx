import React, { useEffect, useRef, useState } from 'react';
import { sampleProfileAtX } from '../engine/solver';
import {
  fmtP,
  kToTemp,
  lenUnit,
  mToLen,
  pUnit,
  tempUnit,
  velToDisplay,
  velUnit,
} from '../engine/units';
import { ComputedFitting, ProfilePoint, SolverResult, ThemeMode, UnitSystem } from '../types/fluid';

interface PipeSchematicProps {
  result: SolverResult;
  units: UnitSystem;
  theme: ThemeMode;
  isPlaying: boolean;
  animSpeed: number;
  resetToken: number;
}

interface NodePt {
  x: number;
  z: number;
  sx: number;
  sy: number;
}

interface FittingAnchor {
  sx: number;
  sy: number;
  ang: number;
  ft: ComputedFitting;
  xPhys: number;
}

interface SchematicLayout {
  w: number;
  h: number;
  dpr: number;
  nodes: NodePt[];
  pipeRad: number;
  fittingAnchors: FittingAnchor[];
  padL: number;
  padR: number;
}

interface Particle {
  sNorm: number;
  rNorm: number;
}

function pressureColor(P: number, P1: number, P2: number, isChokedPoint: boolean): string {
  if (isChokedPoint) return '#dc2626';
  const span = Math.max(1000, P1 - P2);
  const t = Math.max(0, Math.min(1, (P1 - P) / span));
  let r: number, g: number, b: number;
  if (t < 0.5) {
    const w = t * 2;
    r = Math.round(2 + (13 - 2) * w);
    g = Math.round(132 + (148 - 132) * w);
    b = Math.round(199 + (136 - 199) * w);
  } else {
    const w = (t - 0.5) * 2;
    r = Math.round(13 + (245 - 13) * w);
    g = Math.round(148 + (158 - 148) * w);
    b = Math.round(136 + (11 - 136) * w);
  }
  return `rgb(${r},${g},${b})`;
}

function drawFittingSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  ang: number,
  pipeRad: number,
  ft: ComputedFitting,
  isDark: boolean
) {
  const icon = ft.calc.def.icon;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(ang);

  const r = pipeRad;
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = isDark ? '#e2e8f0' : '#0f172a';
  ctx.fillStyle = isDark ? '#1e293b' : '#ffffff';

  if (icon.startsWith('valve')) {
    ctx.beginPath();
    ctx.moveTo(-10, -r * 0.75);
    ctx.lineTo(10, r * 0.75);
    ctx.lineTo(10, -r * 0.75);
    ctx.lineTo(-10, r * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r - 10);
    ctx.stroke();

    if (icon === 'valve_ball') {
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#38bdf8' : '#0284c7';
      ctx.fill();
      ctx.stroke();
    } else if (icon === 'valve_globe') {
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
      ctx.fill();
    } else if (icon === 'valve_diaph') {
      ctx.beginPath();
      ctx.arc(0, -r - 10, 7, Math.PI, 0);
      ctx.fillStyle = isDark ? '#0c4a6e' : '#e0f2fe';
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(-7, -r - 10);
      ctx.lineTo(7, -r - 10);
      ctx.stroke();
    }
  } else if (icon === 'check') {
    ctx.beginPath();
    ctx.moveTo(-9, -r * 0.65);
    ctx.lineTo(9, r * 0.65);
    ctx.moveTo(9, -r * 0.75);
    ctx.lineTo(9, r * 0.75);
    ctx.stroke();
  } else if (icon === 'tee') {
    ctx.fillRect(-5, -r - 10, 10, 10);
    ctx.strokeRect(-5, -r - 10, 10, 10);
  } else if (icon === 'reducer' || icon === 'expander') {
    ctx.beginPath();
    if (icon === 'reducer') {
      ctx.moveTo(-8, -r - 2);
      ctx.lineTo(8, -r * 0.65);
      ctx.lineTo(8, r * 0.65);
      ctx.lineTo(-8, r + 2);
    } else {
      ctx.moveTo(-8, -r * 0.65);
      ctx.lineTo(8, -r - 2);
      ctx.lineTo(8, r + 2);
      ctx.lineTo(-8, r * 0.65);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = isDark ? '#334155' : '#e2e8f0';
    ctx.fillRect(-4, -r - 4, 8, (r + 4) * 2);
    ctx.strokeRect(-4, -r - 4, 8, (r + 4) * 2);
  }
  ctx.restore();

  ctx.save();
  ctx.font = '600 10px "IBM Plex Sans", sans-serif';
  ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
  ctx.textAlign = 'center';
  const shortName = ft.calc.def.name.split('(')[0].trim().slice(0, 15);
  ctx.fillText(`${ft.qty > 1 ? ft.qty + '× ' : ''}${shortName}`, sx, sy + r + 15);
  ctx.restore();
}

export const PipeSchematic: React.FC<PipeSchematicProps> = ({
  result,
  units,
  theme,
  isPlaying,
  animSpeed,
  resetToken,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layoutRef = useRef<SchematicLayout | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const stateRef = useRef({ result, units, theme, isPlaying, animSpeed });
  stateRef.current = { result, units, theme, isPlaying, animSpeed };

  const [hoverInfo, setHoverInfo] = useState<{
    left: number;
    point: ProfilePoint;
  } | null>(null);

  // Initialize particles once
  if (particlesRef.current.length === 0) {
    for (let i = 0; i < 95; i++) {
      particlesRef.current.push({
        sNorm: i / 95,
        rNorm: (Math.random() * 2 - 1) * 0.72,
      });
    }
  }

  useEffect(() => {
    particlesRef.current.forEach((pt, idx) => {
      pt.sNorm = idx / particlesRef.current.length;
    });
  }, [resetToken]);

  const computeLayout = () => {
    const canvas = canvasRef.current;
    const r = stateRef.current.result;
    if (!canvas || !r) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(240, rect.width);
    const isNarrow = w < 440;
    const h = isNarrow ? 236 : 288;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const padL = isNarrow ? 42 : 68;
    const padR = isNarrow ? 42 : 68;
    const padT = isNarrow ? 44 : 48;
    const padB = isNarrow ? 44 : 52;
    const drawW = Math.max(60, w - padL - padR);
    const drawH = h - padT - padB;

    let minZ = 0;
    let maxZ = 0;
    let curZ = 0;
    r.segData.forEach((s) => {
      curZ += s.dz;
      minZ = Math.min(minZ, curZ);
      maxZ = Math.max(maxZ, curZ);
    });
    const zSpan = Math.max(0.01, maxZ - minZ);
    const nodes: NodePt[] = [{ x: 0, z: 0, sx: padL, sy: 0 }];
    let accX = 0;
    let accZ = 0;
    r.segData.forEach((s) => {
      accX += s.L;
      accZ += s.dz;
      nodes.push({ x: accX, z: accZ, sx: 0, sy: 0 });
    });

    const hasElev = maxZ - minZ > 0.05;
    nodes.forEach((n) => {
      n.sx = padL + (n.x / Math.max(0.01, r.totalPipeLen)) * drawW;
      if (!hasElev) {
        n.sy = padT + drawH * 0.5;
      } else {
        const zNorm = (n.z - minZ) / zSpan;
        n.sy = padT + drawH * (1 - zNorm);
      }
    });

    const pipeRad = isNarrow
      ? Math.max(11, Math.min(18, 9 + r.D * 60))
      : Math.max(14, Math.min(23, 10 + r.D * 80));
    const fittingAnchors: FittingAnchor[] = [];
    r.segData.forEach((s, idx) => {
      const a = nodes[idx];
      const b = nodes[idx + 1];
      const ang = Math.atan2(b.sy - a.sy, b.sx - a.sx);
      const count = s.fittings.length;
      s.fittings.forEach((ft, fi) => {
        const frac = (fi + 1) / (count + 1);
        fittingAnchors.push({
          sx: a.sx + (b.sx - a.sx) * frac,
          sy: a.sy + (b.sy - a.sy) * frac,
          ang,
          ft,
          xPhys: s.xStart + frac * s.L,
        });
      });
    });

    layoutRef.current = { w, h, dpr, nodes, pipeRad, fittingAnchors, padL, padR };
  };

  useEffect(() => {
    computeLayout();
  }, [result, units]);

  useEffect(() => {
    const onResize = () => computeLayout();
    window.addEventListener('resize', onResize);
    const canvas = canvasRef.current;
    let observer: ResizeObserver | null = null;
    if (canvas && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => computeLayout());
      observer.observe(canvas);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTs = 0;

    const getPointOnPolyline = (sNorm: number, L: SchematicLayout, r: SolverResult) => {
      const targetX = Math.max(0, Math.min(1, sNorm)) * r.totalPipeLen;
      for (let i = 0; i < r.segData.length; i++) {
        const seg = r.segData[i];
        if (targetX <= seg.xEnd + 1e-9 || i === r.segData.length - 1) {
          const f = Math.max(0, Math.min(1, (targetX - seg.xStart) / seg.L));
          const a = L.nodes[i];
          const b = L.nodes[i + 1];
          return {
            sx: a.sx + (b.sx - a.sx) * f,
            sy: a.sy + (b.sy - a.sy) * f,
            ang: Math.atan2(b.sy - a.sy, b.sx - a.sx),
          };
        }
      }
      return { sx: L.nodes[0].sx, sy: L.nodes[0].sy, ang: 0 };
    };

    const draw = (ts: number) => {
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;

      const canvas = canvasRef.current;
      const L = layoutRef.current;
      const { result: r, units: u, theme: curTheme, isPlaying: playing, animSpeed: speed } = stateRef.current;
      const isDark = curTheme === 'dark';

      if (canvas && L && r) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(L.dpr, L.dpr);
          ctx.clearRect(0, 0, L.w, L.h);

          // Engineering grid
          ctx.strokeStyle = isDark ? '#1e293b' : '#f1f5f9';
          ctx.lineWidth = 1;
          for (let gx = 0; gx < L.w; gx += 32) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, L.h);
            ctx.stroke();
          }
          for (let gy = 0; gy < L.h; gy += 32) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(L.w, gy);
            ctx.stroke();
          }

          // Datum line
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = isDark ? '#475569' : '#cbd5e1';
          ctx.beginPath();
          ctx.moveTo(L.nodes[0].sx, L.nodes[0].sy);
          ctx.lineTo(L.nodes[L.nodes.length - 1].sx, L.nodes[0].sy);
          ctx.stroke();
          ctx.restore();

          const { nodes, pipeRad } = L;

          // Outer pipe wall
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = isDark ? '#64748b' : '#334155';
          ctx.lineWidth = pipeRad * 2 + 6;
          ctx.beginPath();
          ctx.moveTo(nodes[0].sx, nodes[0].sy);
          for (let i = 1; i < nodes.length; i++) ctx.lineTo(nodes[i].sx, nodes[i].sy);
          ctx.stroke();

          // Inner fluid pressure gradient
          const slices = 48;
          for (let k = 0; k < slices; k++) {
            const f0 = k / slices;
            const f1 = (k + 1) / slices;
            const p0 = getPointOnPolyline(f0, L, r);
            const p1 = getPointOnPolyline(f1, L, r);
            const st0 = sampleProfileAtX(r, f0 * r.totalPipeLen);
            const st1 = sampleProfileAtX(r, f1 * r.totalPipeLen);
            if (!st0 || !st1) continue;
            const isCh =
              r.choked && r.chokeX !== null && f0 * r.totalPipeLen >= r.chokeX * 0.96;
            ctx.strokeStyle = pressureColor(0.5 * (st0.P + st1.P), r.P1, r.P2, isCh);
            ctx.lineWidth = pipeRad * 2;
            ctx.lineCap = k === 0 || k === slices - 1 ? 'butt' : 'round';
            ctx.beginPath();
            ctx.moveTo(p0.sx, p0.sy);
            ctx.lineTo(p1.sx, p1.sy);
            ctx.stroke();
          }
          ctx.restore();

          // Fluid particles & velocity vectors
          const vMean = Math.max(1e-6, 0.5 * (r.v1 + r.v2));
          const baseScreenSpeed =
            0.09 * Math.pow(Math.max(0.05, Math.min(400, vMean)), 0.42) * speed;

          ctx.save();
          for (const pt of particlesRef.current) {
            const xPhys = pt.sNorm * r.totalPipeLen;
            const local = sampleProfileAtX(r, xPhys);
            const vRatio = local ? local.v / vMean : 1;

            let radFactor = 1.0;
            if (r.regime.key === 'laminar') {
              radFactor = 1.4 * (1 - pt.rNorm * pt.rNorm);
            } else {
              radFactor = 1.12 * Math.pow(Math.max(0.05, 1 - Math.abs(pt.rNorm)), 1 / 7);
            }

            if (playing && r.mdot > 0) {
              pt.sNorm += baseScreenSpeed * vRatio * radFactor * dt;
              if (pt.sNorm > 1) pt.sNorm -= 1;
            }

            const pos = getPointOnPolyline(pt.sNorm, L, r);
            const nx = -Math.sin(pos.ang);
            const ny = Math.cos(pos.ang);
            const px = pos.sx + nx * pt.rNorm * (pipeRad - 3);
            const py = pos.sy + ny * pt.rNorm * (pipeRad - 3);

            const streakLen =
              r.mdot > 0 ? Math.max(4, Math.min(18, 7 * vRatio * radFactor)) : 3;
            const dx = Math.cos(pos.ang) * streakLen;
            const dy = Math.sin(pos.ang) * streakLen;

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(px - dx * 0.5, py - dy * 0.5);
            ctx.lineTo(px + dx * 0.5, py + dy * 0.5);
            ctx.stroke();

            if (r.mdot > 0) {
              ctx.fillStyle = '#ffffff';
              ctx.beginPath();
              ctx.arc(px + dx * 0.5, py + dy * 0.5, 1.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();

          // Flanges at segment junctions
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i];
            const ang =
              i < nodes.length - 1
                ? Math.atan2(nodes[i + 1].sy - n.sy, nodes[i + 1].sx - n.sx)
                : Math.atan2(n.sy - nodes[i - 1].sy, n.sx - nodes[i - 1].sx);
            ctx.save();
            ctx.translate(n.sx, n.sy);
            ctx.rotate(ang);
            ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
            ctx.fillRect(-3, -pipeRad - 6, 6, (pipeRad + 6) * 2);
            ctx.restore();
          }

          // Fitting symbols
          for (const fa of L.fittingAnchors) {
            drawFittingSymbol(ctx, fa.sx, fa.sy, fa.ang, pipeRad, fa.ft, isDark);
          }

          // Choke Shock Plane
          if (r.choked && r.chokeX !== null) {
            const cPos = getPointOnPolyline(r.chokeX / Math.max(0.01, r.totalPipeLen), L, r);
            ctx.save();
            ctx.translate(cPos.sx, cPos.sy);
            ctx.rotate(cPos.ang);
            ctx.strokeStyle = isDark ? '#f87171' : '#dc2626';
            ctx.lineWidth = 2.4;
            ctx.setLineDash([3, 2]);
            ctx.beginPath();
            ctx.moveTo(0, -pipeRad - 16);
            ctx.lineTo(0, pipeRad + 16);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = isDark ? '#f87171' : '#dc2626';
            ctx.font = '700 10.5px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`CHOKED (Ma=${r.maCrit?.toFixed(2)})`, 0, -pipeRad - 20);
            ctx.restore();
          }

          // Inlet / Outlet Callouts
          ctx.save();
          const n0 = nodes[0];
          const nEnd = nodes[nodes.length - 1];
          const isNarrow = L.w < 440;
          const calloutPad = isNarrow ? 34 : 48;
          const pFont = isNarrow ? '700 10px "IBM Plex Mono", monospace' : '700 11px "IBM Plex Mono", monospace';
          const vFont = isNarrow ? '600 9.5px "IBM Plex Mono", monospace' : '600 10.5px "IBM Plex Mono", monospace';

          ctx.font = pFont;
          ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
          ctx.textAlign = 'left';
          ctx.fillText(`P₁: ${fmtP(r.P1, u)} ${pUnit(u)}`, Math.max(8, n0.sx - calloutPad), n0.sy - pipeRad - 18);
          ctx.font = vFont;
          ctx.fillStyle = isDark ? '#38bdf8' : '#0369a1';
          ctx.fillText(
            `v₁: ${velToDisplay(r.v1, u).toFixed(2)} ${velUnit(u)}`,
            Math.max(8, n0.sx - calloutPad),
            n0.sy - pipeRad - 6
          );

          ctx.textAlign = 'right';
          ctx.fillStyle = r.choked
            ? isDark ? '#f87171' : '#dc2626'
            : isDark ? '#f1f5f9' : '#0f172a';
          ctx.font = pFont;
          ctx.fillText(
            `P₂: ${fmtP(r.P2, u)} ${pUnit(u)}`,
            Math.min(L.w - 8, nEnd.sx + calloutPad),
            nEnd.sy - pipeRad - 18
          );
          ctx.font = vFont;
          ctx.fillStyle = isDark ? '#2dd4bf' : '#0d9488';
          ctx.fillText(
            `v₂: ${velToDisplay(r.v2, u).toFixed(2)} ${velUnit(u)}`,
            Math.min(L.w - 8, nEnd.sx + calloutPad),
            nEnd.sy - pipeRad - 6
          );

          if (Math.abs(r.totalDz) > 0.01) {
            ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
            ctx.font = vFont;
            ctx.textAlign = 'right';
            ctx.fillText(
              `Δz = ${r.totalDz >= 0 ? '+' : ''}${mToLen(r.totalDz, u).toFixed(2)} ${lenUnit(u)}`,
              Math.min(L.w - 8, nEnd.sx + calloutPad),
              n0.sy + 15
            );
          }

          ctx.restore();
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const updatePointerProbe = (clientX: number) => {
    const L = layoutRef.current;
    const canvas = canvasRef.current;
    if (!L || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const sNorm = Math.max(0, Math.min(1, (mx - L.padL) / Math.max(1, L.w - L.padL - L.padR)));
    const pt = sampleProfileAtX(result, sNorm * result.totalPipeLen);
    if (!pt) return;
    setHoverInfo({
      left: Math.max(8, Math.min(rect.width - 176, mx + 12)),
      point: pt,
    });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    updatePointerProbe(e.clientX);
  };

  const handleTouch = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length > 0) {
      updatePointerProbe(e.touches[0].clientX);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden transition-colors">
      <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-slate-900 dark:text-slate-100">
          1. Live Pipe Schematic &amp; Elevation Profile
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1 rounded-sm bg-sky-600 dark:bg-sky-400" />
            High P
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1 rounded-sm bg-teal-600 dark:bg-teal-400" />
            Mid P
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1 rounded-sm bg-amber-500 dark:bg-amber-400" />
            Low P
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1 rounded-sm bg-red-600 dark:bg-red-400" />
            Sonic / Critical
          </span>
        </div>
      </div>
      <div className="relative w-full bg-white dark:bg-slate-900 overflow-hidden">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
          onTouchStart={handleTouch}
          onTouchMove={handleTouch}
          onTouchEnd={() => setHoverInfo(null)}
          className="block w-full h-[236px] sm:h-[288px] cursor-crosshair"
        />
        {hoverInfo && (
          <div
            style={{ left: hoverInfo.left, top: 12 }}
            className="absolute pointer-events-none bg-slate-900/95 dark:bg-slate-800/95 border border-transparent dark:border-slate-600 text-slate-50 px-2.5 py-1.5 rounded-md font-mono tabular-nums text-[11px] leading-snug shadow-md z-20"
          >
            <div>
              x: {mToLen(hoverInfo.point.x, units).toFixed(2)} {lenUnit(units)} · z:{' '}
              {mToLen(hoverInfo.point.z, units).toFixed(2)} {lenUnit(units)}
            </div>
            <div>
              P: {fmtP(hoverInfo.point.P, units)} {pUnit(units)}
            </div>
            <div>
              v: {velToDisplay(hoverInfo.point.v, units).toFixed(2)} {velUnit(units)}
            </div>
            {result.phase === 'gas' && (
              <div>
                Ma: {hoverInfo.point.ma.toFixed(3)} · T:{' '}
                {kToTemp(hoverInfo.point.T, units).toFixed(1)} {tempUnit(units)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
