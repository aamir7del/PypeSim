import React, { useRef, useState } from 'react';
import { sampleProfileAtX } from '../engine/solver';
import {
  fmtP,
  kToTemp,
  lenUnit,
  mToLen,
  pUnit,
  paToDisplay,
  tempUnit,
  velToDisplay,
  velUnit,
} from '../engine/units';
import { ProfilePoint, SolverResult, ThemeMode, UnitSystem } from '../types/fluid';

interface ProfileChartProps {
  result: SolverResult;
  units: UnitSystem;
  theme: ThemeMode;
}

export const ProfileChart: React.FC<ProfileChartProps> = ({ result: r, units, theme }) => {
  const isDark = theme === 'dark';
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hover, setHover] = useState<{
    cx: number;
    tipLeft: number;
    point: ProfilePoint;
  } | null>(null);

  const W = 600;
  const H = 310;
  const mL = 56;
  const mR = 58;
  const mT = 20;
  const mB = 40;
  const pW = W - mL - mR;
  const pH = H - mT - mB;

  const prof = r.profile;
  const xMax = Math.max(1e-6, r.totalPipeLen);
  const pVals = prof.map((pt) => paToDisplay(pt.P, units));
  const vVals = prof.map((pt) => velToDisplay(pt.v, units));

  let pMin = Math.min(...pVals);
  let pMax = Math.max(...pVals);
  if (Math.abs(pMax - pMin) < 1e-4) {
    pMin -= 0.5;
    pMax += 0.5;
  } else {
    const pad = (pMax - pMin) * 0.1;
    pMin -= pad;
    pMax += pad;
  }

  const vMin = 0;
  const vMax = Math.max(0.1, ...vVals) * 1.15;

  const sx = (x: number) => mL + (x / xMax) * pW;
  const syP = (p: number) => mT + pH * (1 - (p - pMin) / (pMax - pMin));
  const syV = (v: number) => mT + pH * (1 - (v - vMin) / (vMax - vMin));
  const maMaxAxis =
    r.phase === 'gas' ? Math.max(1.1, ...prof.map((pt) => pt.ma * 1.1)) : 1;
  const syMa = (ma: number) => mT + pH * (1 - ma / maMaxAxis);

  const pPts = prof.map((pt, i) => `${sx(pt.x).toFixed(1)},${syP(pVals[i]).toFixed(1)}`);
  const vPts = prof.map((pt, i) => `${sx(pt.x).toFixed(1)},${syV(vVals[i]).toFixed(1)}`);
  const maPts =
    r.phase === 'gas'
      ? prof.map((pt) => `${sx(pt.x).toFixed(1)},${syMa(pt.ma).toFixed(1)}`)
      : [];

  const updateProbe = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = W / Math.max(1, rect.width);
    const mx = (clientX - rect.left) * scaleX;
    const frac = Math.max(0, Math.min(1, (mx - mL) / pW));
    const pt = sampleProfileAtX(r, frac * r.totalPipeLen);
    if (!pt) return;
    setHover({
      cx: mL + frac * pW,
      tipLeft: Math.max(8, Math.min(rect.width - 172, clientX - rect.left + 12)),
      point: pt,
    });
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    updateProbe(e.clientX);
  };

  const handleTouch = (e: React.TouchEvent<SVGSVGElement>) => {
    if (e.touches.length > 0) updateProbe(e.touches[0].clientX);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden transition-colors min-w-0">
      <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-slate-900 dark:text-slate-100">
          2. Axial Pressure, Velocity &amp; Mach Profile
        </span>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-sky-600 dark:bg-sky-400" />
            P(x)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-teal-600 dark:bg-teal-400" />
            v(x)
          </span>
          {r.phase === 'gas' && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-red-600 dark:bg-red-400" />
              Ma(x)
            </span>
          )}
        </div>
      </div>

      <div className="relative w-full p-2 sm:p-2.5 overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="block w-full h-auto overflow-hidden cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHover(null)}
          onTouchStart={handleTouch}
          onTouchMove={handleTouch}
          onTouchEnd={() => setHover(null)}
        >
          {/* Horizontal grid & Y ticks */}
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const f = i / 5;
            const y = mT + f * pH;
            const pTick = pMax - f * (pMax - pMin);
            const vTick = vMax - f * (vMax - vMin);
            return (
              <g key={i}>
                <line
                  x1={mL}
                  y1={y}
                  x2={W - mR}
                  y2={y}
                  stroke={isDark ? '#1e293b' : '#e2e8f0'}
                  strokeWidth={1}
                />
                <text
                  x={mL - 7}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={10}
                  className="font-mono fill-sky-700 dark:fill-sky-400"
                >
                  {pTick.toFixed(2)}
                </text>
                <text
                  x={W - mR + 7}
                  y={y + 4}
                  textAnchor="start"
                  fontSize={10}
                  className="font-mono fill-teal-700 dark:fill-teal-400"
                >
                  {vTick.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Vertical grid & X ticks */}
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const f = i / 5;
            const x = mL + f * pW;
            const xVal = mToLen(f * xMax, units);
            return (
              <g key={i}>
                <line
                  x1={x}
                  y1={mT}
                  x2={x}
                  y2={mT + pH}
                  stroke={isDark ? '#1e293b' : '#f1f5f9'}
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={mT + pH + 16}
                  textAnchor="middle"
                  fontSize={10}
                  className="font-mono fill-slate-600 dark:fill-slate-400"
                >
                  {xVal.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Axis frame & titles */}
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
            y={H - 6}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            className="fill-slate-600 dark:fill-slate-300"
          >
            Axial Position x ({lenUnit(units)})
          </text>
          <text
            x={14}
            y={mT + pH / 2}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            className="fill-sky-700 dark:fill-sky-400"
            transform={`rotate(-90 14 ${mT + pH / 2})`}
          >
            Pressure P ({pUnit(units)})
          </text>
          <text
            x={W - 12}
            y={mT + pH / 2}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            className="fill-teal-700 dark:fill-teal-400"
            transform={`rotate(90 ${W - 12} ${mT + pH / 2})`}
          >
            Velocity v ({velUnit(units)})
          </text>

          {/* Pressure area & curve */}
          <polygon
            points={`${sx(0).toFixed(1)},${(mT + pH).toFixed(1)} ${pPts.join(' ')} ${sx(
              r.totalPipeLen
            ).toFixed(1)},${(mT + pH).toFixed(1)}`}
            fill={isDark ? 'rgba(56,189,248,0.14)' : 'rgba(2,132,199,0.08)'}
          />
          <polyline
            points={pPts.join(' ')}
            fill="none"
            stroke={isDark ? '#38bdf8' : '#0284c7'}
            strokeWidth={2.4}
          />

          {/* Velocity curve */}
          <polyline
            points={vPts.join(' ')}
            fill="none"
            stroke={isDark ? '#2dd4bf' : '#0d9488'}
            strokeWidth={2}
            strokeDasharray="5,3"
          />

          {/* Mach curve & sonic limit */}
          {r.phase === 'gas' && r.maCrit !== null && (
            <>
              <line
                x1={mL}
                y1={syMa(r.maCrit)}
                x2={W - mR}
                y2={syMa(r.maCrit)}
                stroke={isDark ? '#991b1b' : '#fca5a5'}
                strokeWidth={1.2}
                strokeDasharray="4,3"
              />
              <text
                x={mL + 6}
                y={syMa(r.maCrit) - 4}
                fontSize={9.5}
                className="font-mono fill-red-600 dark:fill-red-400"
              >
                Sonic Limit Ma={r.maCrit.toFixed(3)}
              </text>
              <polyline
                points={maPts.join(' ')}
                fill="none"
                stroke={isDark ? '#f87171' : '#dc2626'}
                strokeWidth={2}
              />
            </>
          )}

          {/* Crosshair */}
          {hover && (
            <line
              x1={hover.cx}
              y1={mT}
              x2={hover.cx}
              y2={mT + pH}
              stroke={isDark ? '#94a3b8' : '#64748b'}
              strokeWidth={1}
              strokeDasharray="3,2"
            />
          )}
        </svg>

        {hover && (
          <div
            style={{ left: hover.tipLeft, top: 16 }}
            className="absolute pointer-events-none bg-slate-900/95 dark:bg-slate-800/95 border border-transparent dark:border-slate-600 text-slate-50 px-2.5 py-1.5 rounded-md font-mono tabular-nums text-[11px] leading-snug shadow-md z-20"
          >
            <div>
              x: {mToLen(hover.point.x, units).toFixed(2)} {lenUnit(units)}
            </div>
            <div>
              P: {fmtP(hover.point.P, units)} {pUnit(units)}
            </div>
            <div>
              v: {velToDisplay(hover.point.v, units).toFixed(2)} {velUnit(units)}
            </div>
            {r.phase === 'gas' && (
              <div>
                Ma: {hover.point.ma.toFixed(3)} · T:{' '}
                {kToTemp(hover.point.T, units).toFixed(1)} {tempUnit(units)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
