import React from 'react';
import {
  G,
  computeFitContribution,
  dpUnit,
  fmtNum,
  fmtP,
  kToTemp,
  lenUnit,
  mToLen,
  pUnit,
  rhoToDisplay,
  tempUnit,
  velToDisplay,
  velUnit,
} from '../engine/units';
import { SolverResult, UnitSystem } from '../types/fluid';

interface KpiStripProps {
  result: SolverResult;
  units: UnitSystem;
  showFitContribution: boolean;
}

export const KpiStrip: React.FC<KpiStripProps> = ({
  result: r,
  units,
  showFitContribution,
}) => {
  const m_kgh = r.mdot * 3600;
  const qAct_m3h = (r.mdot / Math.max(1e-6, r.rho1)) * 3600;
  const qAct_gpm = (r.mdot / Math.max(1e-6, r.rho1)) * (60 / 0.003785411784);

  const primaryFlowText =
    units === 'SI'
      ? r.phase === 'gas'
        ? `${fmtNum(m_kgh, 1)} kg/h`
        : `${fmtNum(qAct_m3h, 2)} m³/h`
      : r.phase === 'gas'
        ? `${fmtNum(m_kgh / 0.45359237, 1)} lb/h`
        : `${fmtNum(qAct_gpm, 1)} GPM`;

  const dpPct = (r.dpTotal / Math.max(1, r.P1)) * 100;
  const headM = r.dpTotal / (Math.max(1, r.rho1) * G);
  const fitShare = computeFitContribution(r);

  const absSum = Math.max(
    1e-6,
    Math.abs(r.dpPipe) + Math.abs(r.dpFit) + Math.abs(r.dpElev)
  );
  const pipeBarPct = (Math.abs(r.dpPipe) / absSum) * 100;
  const fitBarPct = (Math.abs(r.dpFit) / absSum) * 100;
  const elevBarPct = (Math.abs(r.dpElev) / absSum) * 100;

  const fitOverallBadge =
    fitShare.fitPctOfTotal !== null
      ? `Fit ${fitShare.fitPctOfTotal.toFixed(1)}% ΔP`
      : `Fit ${fitShare.fitPctOfAbsBudget.toFixed(1)}% |ΔP|`;

  const fitInlinePct =
    fitShare.fitPctOfTotal !== null
      ? `${fitShare.fitPctOfTotal.toFixed(1)}%`
      : `${fitShare.fitPctOfAbsBudget.toFixed(1)}% |ΔP|`;

  const regimeColor =
    r.regime.key === 'laminar'
      ? 'text-sky-700 dark:text-sky-400'
      : r.regime.key === 'transitional'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-emerald-700 dark:text-emerald-400';

  const regimeGlyph = r.regime.key === 'transitional' ? '▲' : '●';

  return (
    <section className="grid grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
      {/* 1. Total Pressure Drop */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 sm:px-3.5 py-2.5 flex flex-col justify-between min-w-0 transition-colors">
        <div className="text-[10.5px] sm:text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
          <span>Total ΔP</span>
          {showFitContribution ? (
            <span
              title="Percentage contribution of pipe fittings (fit length) to overall pressure drop"
              className="font-mono text-[10px] font-semibold normal-case text-amber-700 dark:text-amber-400 truncate"
            >
              {fitOverallBadge}
            </span>
          ) : (
            <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
              {units === 'SI' ? `${(r.dpTotal / 1000).toFixed(1)} kPa` : dpUnit(units)}
            </span>
          )}
        </div>
        <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50 mt-1 leading-tight break-words">
          {fmtP(r.dpTotal, units)}{' '}
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{dpUnit(units)}</span>
        </div>
        <div className="font-mono tabular-nums text-[10.5px] sm:text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-1.5">
          <span>Pipe {fmtP(r.dpPipe, units)}</span>
          <span className="text-slate-300 dark:text-slate-600">·</span>
          <span className={showFitContribution ? 'text-amber-700 dark:text-amber-400 font-semibold' : ''}>
            Fit {fmtP(r.dpFit, units)}
            {showFitContribution ? ` (${fitInlinePct})` : ''}
          </span>
          <span className="text-slate-300 dark:text-slate-600">·</span>
          <span>Elev {fmtP(r.dpElev, units)}</span>
        </div>
        {showFitContribution && (
          <div
            className="mt-1.5 h-1.5 w-full rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800 flex"
            title={`Magnitude share — Pipe: ${pipeBarPct.toFixed(1)}%, Fittings: ${fitBarPct.toFixed(
              1
            )}%, Elevation: ${elevBarPct.toFixed(1)}%`}
          >
            <div className="bg-sky-500 dark:bg-sky-400 h-full" style={{ width: `${pipeBarPct}%` }} />
            <div className="bg-amber-500 dark:bg-amber-400 h-full" style={{ width: `${fitBarPct}%` }} />
            <div className="bg-slate-400 dark:bg-slate-500 h-full" style={{ width: `${elevBarPct}%` }} />
          </div>
        )}
      </div>

      {/* 2. Inlet -> Outlet Pressure */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 sm:px-3.5 py-2.5 flex flex-col justify-between min-w-0 transition-colors">
        <div className="text-[10.5px] sm:text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400">
          Inlet → Outlet P
        </div>
        <div className="font-mono tabular-nums text-[15px] sm:text-lg font-bold text-slate-900 dark:text-slate-50 mt-1 leading-tight">
          {fmtP(r.P1, units)} → {fmtP(r.P2, units)}{' '}
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{pUnit(units)}</span>
        </div>
        <div className="font-mono tabular-nums text-[10.5px] sm:text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-2">
          <span>ΔP/P₁: {dpPct.toFixed(1)}%</span>
          <span className="text-slate-300 dark:text-slate-600">·</span>
          <span>
            {r.phase === 'gas'
              ? `T₂: ${kToTemp(r.T2, units).toFixed(1)} ${tempUnit(units)}`
              : `Δz: ${r.totalDz >= 0 ? '+' : ''}${mToLen(r.totalDz, units).toFixed(1)} ${lenUnit(units)}`}
          </span>
        </div>
      </div>

      {/* 3. Flow Rate & Velocity */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 sm:px-3.5 py-2.5 flex flex-col justify-between min-w-0 transition-colors">
        <div className="text-[10.5px] sm:text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400">
          Flow &amp; Velocity
        </div>
        <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50 mt-1 leading-tight truncate">
          {primaryFlowText}
        </div>
        <div className="font-mono tabular-nums text-[10.5px] sm:text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-1.5">
          <span>v₁: {velToDisplay(r.v1, units).toFixed(2)}</span>
          <span>→</span>
          <span>
            v₂: {velToDisplay(r.v2, units).toFixed(2)} {velUnit(units)}
          </span>
        </div>
      </div>

      {/* 4. Reynolds & Friction */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 sm:px-3.5 py-2.5 flex flex-col justify-between min-w-0 transition-colors">
        <div className="text-[10.5px] sm:text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
          <span>Re &amp; f</span>
          <span className={`text-[10px] sm:text-[10.5px] font-semibold normal-case truncate ${regimeColor}`}>
            {regimeGlyph} {r.regime.label}
          </span>
        </div>
        <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50 mt-1 leading-tight truncate">
          {r.Re >= 10000 ? r.Re.toExponential(2) : Math.round(r.Re)}{' '}
          <span className="text-slate-300 dark:text-slate-600 font-normal">|</span>{' '}
          <span className="text-sky-700 dark:text-sky-400">{r.f.toFixed(4)}</span>
        </div>
        <div className="font-mono tabular-nums text-[10.5px] sm:text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-1.5">
          <span>ε/D: {r.relRough.toExponential(2)}</span>
          <span className="text-slate-300 dark:text-slate-600">·</span>
          <span>
            ρ: {rhoToDisplay(r.rho1, units).toFixed(1)}→{rhoToDisplay(r.rho2, units).toFixed(1)}
          </span>
        </div>
      </div>

      {/* 5. Equivalent Length */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 sm:px-3.5 py-2.5 flex flex-col justify-between min-w-0 transition-colors">
        <div className="text-[10.5px] sm:text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
          <span className="truncate">Equiv. Length</span>
          {showFitContribution && (
            <span
              title="Fitting equivalent length share of total hydraulic length"
              className="font-mono text-[10px] font-semibold normal-case text-amber-700 dark:text-amber-400 shrink-0"
            >
              {fitShare.fitPctOfLength.toFixed(1)}% L_tot
            </span>
          )}
        </div>
        <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50 mt-1 leading-tight truncate">
          {mToLen(r.totalLeq, units).toFixed(2)}{' '}
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{lenUnit(units)}</span>
        </div>
        <div className="font-mono tabular-nums text-[10.5px] sm:text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-1.5">
          <span>Pipe {mToLen(r.totalPipeLen, units).toFixed(1)}</span>
          <span className="text-slate-300 dark:text-slate-600">·</span>
          <span className={showFitContribution ? 'text-amber-700 dark:text-amber-400 font-semibold' : ''}>
            Fit {mToLen(r.totalFitLeq, units).toFixed(1)} {lenUnit(units)}
            {showFitContribution && fitShare.fitPctOfTotal !== null
              ? ` (${fitShare.fitPctOfTotal.toFixed(1)}% ΔP)`
              : ''}
          </span>
        </div>
      </div>

      {/* 6. Mach / Sonic or Static Head Status */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 sm:px-3.5 py-2.5 flex flex-col justify-between min-w-0 transition-colors">
        <div className="text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
          <span>{r.phase === 'gas' ? 'Mach & Sonic' : 'Head & Margin'}</span>
          {r.phase === 'gas' ? (
            <span
              className={`text-[10.5px] font-semibold normal-case ${
                r.choked ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {r.choked ? '✖ Choked' : '● Subsonic'}
            </span>
          ) : (
            <span
              className={`text-[10.5px] font-semibold normal-case ${
                r.vacuumRisk ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {r.vacuumRisk ? '✖ Vacuum' : '● Positive'}
            </span>
          )}
        </div>
        {r.phase === 'gas' ? (
          <>
            <div className="font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-slate-50 mt-1 truncate">
              {r.ma1.toFixed(3)} → {r.ma2.toFixed(3)}{' '}
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Ma</span>
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-2">
              <span>Ma_max: {r.maCrit?.toFixed(3)}</span>
              {r.lStar !== null && (
                <>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span>
                    L*: {mToLen(r.lStar, units).toFixed(1)} {lenUnit(units)}
                  </span>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-slate-50 mt-1 truncate">
              {mToLen(headM, units).toFixed(2)}{' '}
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{lenUnit(units)} H₂O/fl</span>
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap gap-x-2">
              <span>
                P₂: {fmtP(r.P2, units)} {pUnit(units)}
              </span>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
