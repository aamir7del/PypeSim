import React, { useMemo, useRef, useState } from 'react';
import { colebrookWhite } from '../engine/solver';
import { SolverResult, ThemeMode } from '../types/fluid';

interface MoodyDiagramProps {
  result: SolverResult;
  theme: ThemeMode;
}

const MOODY_EPS = [
  0.05, 0.03, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005, 0.0002, 0.0001, 0.00001, 0,
];
const F_TICKS = [0.008, 0.01, 0.015, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1];

export const MoodyDiagram: React.FC<MoodyDiagramProps> = ({ result: r, theme }) => {
  const isDark = theme === 'dark';
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [probe, setProbe] = useState<{
    left: number;
    top: number;
    re: number;
    f: number;
  } | null>(null);

  const W = 500;
  const H = 310;
  const mL = 50;
  const mR = 46;
  const mT = 18;
  const mB = 38;
  const pW = W - mL - mR;
  const pH = H - mT - mB;

  const logReMin = Math.log10(600);
  const logReMax = Math.log10(1e8);
  const logFMin = Math.log10(0.008);
  const logFMax = Math.log10(0.1);

  const sx = (re: number) =>
    mL +
    ((Math.log10(Math.max(600, Math.min(1e8, re))) - logReMin) /
      (logReMax - logReMin)) *
      pW;
  const sy = (f: number) =>
    mT +
    pH *
      (1 -
        (Math.log10(Math.max(0.008, Math.min(0.1, f))) - logFMin) /
          (logFMax - logFMin));

  // Precompute static curves
  const staticCurves = useMemo(() => {
    const lamPts: string[] = [];
    for (let re = 640; re <= 2300; re += 100) {
      const f = 64 / re;
      if (f <= 0.1) lamPts.push(`${sx(re).toFixed(1)},${sy(f).toFixed(1)}`);
    }

    const roughCurves = MOODY_EPS.map((eps) => {
      const pts: string[] = [];
      for (let lr = Math.log10(4000); lr <= 8.001; lr += 0.12) {
        const re = Math.pow(10, lr);
        const f = colebrookWhite(re, eps);
        pts.push(`${sx(re).toFixed(1)},${sy(f).toFixed(1)}`);
      }
      const fEnd = colebrookWhite(1e8, eps);
      return {
        eps,
        points: pts.join(' '),
        endY: sy(fEnd),
        label: eps === 0 ? 'Smooth' : eps.toString(),
      };
    });

    return { lamPoints: lamPts.join(' '), roughCurves };
  }, []);

  const activeCurvePoints = useMemo(() => {
    const pts: string[] = [];
    for (let lr = Math.log10(4000); lr <= 8.001; lr += 0.12) {
      const re = Math.pow(10, lr);
      const f = colebrookWhite(re, r.relRough);
      pts.push(`${sx(re).toFixed(1)},${sy(f).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [r.relRough]);

  const x2300 = sx(2300);
  const x4000 = sx(4000);
  const ox = sx(r.Re);
  const oy = sy(r.f);

  const updateProbe = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = W / Math.max(1, rect.width);
    const scaleY = H / Math.max(1, rect.height);
    const mx = (clientX - rect.left) * scaleX;
    const my = (clientY - rect.top) * scaleY;
    if (mx < mL || mx > W - mR || my < mT || my > mT + pH) {
      setProbe(null);
      return;
    }
    const logRe = logReMin + ((mx - mL) / pW) * (logReMax - logReMin);
    const logF = logFMin + (1 - (my - mT) / pH) * (logFMax - logFMin);
    setProbe({
      left: Math.max(8, Math.min(rect.width - 144, clientX - rect.left + 12)),
      top: Math.max(8, clientY - rect.top - 10),
      re: Math.pow(10, logRe),
      f: Math.pow(10, logF),
    });
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    updateProbe(e.clientX, e.clientY);
  };

  const handleTouch = (e: React.TouchEvent<SVGSVGElement>) => {
    if (e.touches.length > 0) updateProbe(e.touches[0].clientX, e.touches[0].clientY);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden transition-colors min-w-0">
      <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-slate-900 dark:text-slate-100">
          3. Interactive Moody Diagram
        </span>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-red-600 dark:bg-red-400" />
            Operating Point
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-sky-600 dark:bg-sky-400" />
            Active ε/D
          </span>
        </div>
      </div>

      <div className="relative w-full p-2 sm:p-2.5 overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="block w-full h-auto overflow-hidden cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setProbe(null)}
          onTouchStart={handleTouch}
          onTouchMove={handleTouch}
          onTouchEnd={() => setProbe(null)}
        >
          {/* Transitional shaded band */}
          <rect
            x={x2300}
            y={mT}
            width={x4000 - x2300}
            height={pH}
            fill={isDark ? 'rgba(245,158,11,0.16)' : 'rgba(245,158,11,0.12)'}
          />
          <text
            x={(x2300 + x4000) / 2}
            y={mT + 11}
            textAnchor="middle"
            fontSize={8.5}
            fontWeight={700}
            className="fill-amber-700 dark:fill-amber-400"
          >
            Trans.
          </text>

          {/* Horizontal log grid (f) */}
          {F_TICKS.map((ft) => {
            const y = sy(ft);
            return (
              <g key={ft}>
                <line
                  x1={mL}
                  y1={y}
                  x2={W - mR}
                  y2={y}
                  stroke={isDark ? '#1e293b' : '#e2e8f0'}
                  strokeWidth={0.9}
                />
                <text
                  x={mL - 5}
                  y={y + 3}
                  textAnchor="end"
                  fontSize={9}
                  className="font-mono fill-slate-600 dark:fill-slate-400"
                >
                  {ft.toFixed(3)}
                </text>
              </g>
            );
          })}

          {/* Vertical log grid (Re) */}
          {[3, 4, 5, 6, 7, 8].map((exp) => {
            const x = sx(Math.pow(10, exp));
            return (
              <g key={exp}>
                <line
                  x1={x}
                  y1={mT}
                  x2={x}
                  y2={mT + pH}
                  stroke={isDark ? '#1e293b' : '#e2e8f0'}
                  strokeWidth={0.9}
                />
                <text
                  x={x}
                  y={mT + pH + 14}
                  textAnchor="middle"
                  fontSize={9.5}
                  className="font-mono fill-slate-600 dark:fill-slate-400"
                >
                  10^{exp}
                </text>
              </g>
            );
          })}

          {/* Laminar line */}
          <polyline
            points={staticCurves.lamPoints}
            fill="none"
            stroke={isDark ? '#e2e8f0' : '#0f172a'}
            strokeWidth={1.8}
          />

          {/* Relative roughness family */}
          {staticCurves.roughCurves.map((c) => (
            <g key={c.eps}>
              <polyline
                points={c.points}
                fill="none"
                stroke={isDark ? '#475569' : '#94a3b8'}
                strokeWidth={1}
              />
              <text
                x={W - mR + 3}
                y={c.endY + 3}
                fontSize={8}
                className="font-mono fill-slate-500 dark:fill-slate-400"
              >
                {c.label}
              </text>
            </g>
          ))}

          {/* Active pipe roughness curve */}
          <polyline
            points={activeCurvePoints}
            fill="none"
            stroke={isDark ? '#38bdf8' : '#0284c7'}
            strokeWidth={2}
          />

          {/* Outer frame & axis labels */}
          <rect
            x={mL}
            y={mT}
            width={pW}
            height={pH}
            fill="none"
            stroke={isDark ? '#475569' : '#94a3b8'}
            strokeWidth={1}
          />
          <text
            x={mL + pW / 2}
            y={H - 5}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            className="fill-slate-600 dark:fill-slate-300"
          >
            Reynolds Number (Re)
          </text>
          <text
            x={13}
            y={mT + pH / 2}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            className="fill-slate-600 dark:fill-slate-300"
            transform={`rotate(-90 13 ${mT + pH / 2})`}
          >
            Darcy Friction Factor (f)
          </text>
          <text
            x={W - 4}
            y={mT - 4}
            textAnchor="end"
            fontSize={9}
            fontWeight={600}
            className="fill-slate-500 dark:fill-slate-400"
          >
            ε/D
          </text>

          {/* Live operating point marker */}
          {r.mdot > 0 && (
            <g>
              <line
                x1={mL}
                y1={oy}
                x2={ox}
                y2={oy}
                stroke={isDark ? '#f87171' : '#dc2626'}
                strokeWidth={1}
                strokeDasharray="3,2"
              />
              <line
                x1={ox}
                y1={oy}
                x2={ox}
                y2={mT + pH}
                stroke={isDark ? '#f87171' : '#dc2626'}
                strokeWidth={1}
                strokeDasharray="3,2"
              />
              <circle cx={ox} cy={oy} r={7} fill={isDark ? 'rgba(248,113,113,0.25)' : 'rgba(220,38,38,0.2)'} />
              <circle
                cx={ox}
                cy={oy}
                r={4}
                fill={isDark ? '#f87171' : '#dc2626'}
                stroke={isDark ? '#0f172a' : '#ffffff'}
                strokeWidth={1.5}
              />
              <text
                x={ox > W - 150 ? ox - 10 : ox + 10}
                y={oy < mT + 30 ? oy + 16 : oy - 10}
                textAnchor={ox > W - 150 ? 'end' : 'start'}
                fontSize={10}
                fontWeight={700}
                className="font-mono fill-red-800 dark:fill-red-300"
              >
                Re={r.Re >= 1e4 ? r.Re.toExponential(2) : Math.round(r.Re)}, f={r.f.toFixed(4)}
              </text>
            </g>
          )}
        </svg>

        {probe && (
          <div
            style={{ left: probe.left, top: probe.top }}
            className="absolute pointer-events-none bg-slate-900/95 dark:bg-slate-800/95 border border-transparent dark:border-slate-600 text-slate-50 px-2 py-1 rounded font-mono tabular-nums text-[10.5px] shadow-md z-20"
          >
            Re: {probe.re >= 1e4 ? probe.re.toExponential(2) : Math.round(probe.re)} · f:{' '}
            {probe.f.toFixed(4)}
          </div>
        )}
      </div>
    </div>
  );
};
