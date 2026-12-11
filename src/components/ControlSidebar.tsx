import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import {
  FITTINGS_LIBRARY,
  FLOW_UNITS,
  GAS_PRESETS,
  LIQUID_PRESETS,
  PIPE_TABLES,
  ROUGHNESS_PRESETS,
} from '../data/presets';
import { computeFittingLeq } from '../engine/solver';
import {
  computeFitContribution,
  displayToPa,
  displayToRho,
  dpUnit,
  flowDisplayToMassRate,
  fmtNum,
  fmtP,
  getPipeDimensions,
  getSpeedOfSound,
  kToTemp,
  lenToM,
  lenUnit,
  mToLen,
  mToSmall,
  massRateToFlowDisplay,
  pUnit,
  paToDisplay,
  rhoToDisplay,
  rhoUnit,
  smallToM,
  smallUnit,
  tempToK,
  tempUnit,
  velToDisplay,
  velUnit,
} from '../engine/units';
import {
  ComputedFitting,
  FlowRateUnit,
  PipeStandard,
  SimulationState,
  SolverResult,
} from '../types/fluid';

interface ControlSidebarProps {
  state: SimulationState;
  result: SolverResult;
  showFitContribution: boolean;
  onToggleFitContribution: () => void;
  onChange: (updater: (prev: SimulationState) => SimulationState) => void;
}

interface AccordionProps {
  title: string;
  tag: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

const AccordionPanel: React.FC<AccordionProps> = ({
  title,
  tag,
  defaultOpen = true,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden transition-colors">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-left hover:bg-slate-100/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-900 dark:text-slate-100">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          )}
          {title}
        </span>
        <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate ml-2">
          {tag}
        </span>
      </button>
      {open && <div className="p-3.5 space-y-3">{children}</div>}
    </div>
  );
};

export const ControlSidebar: React.FC<ControlSidebarProps> = ({
  state,
  result,
  showFitContribution,
  onToggleFitContribution,
  onChange,
}) => {
  const [addFitType, setAddFitType] = useState<string>('elbow90_std');
  const [addFitQty, setAddFitQty] = useState<number>(1);
  const [addFitSegId, setAddFitSegId] = useState<number>(state.segments[0]?.id ?? 1);
  const [addCustomLeqDisp, setAddCustomLeqDisp] = useState<number>(5);

  const u = state.units;
  const geo = getPipeDimensions(state);

  const p1Disp = paToDisplay(state.p1, u);
  const p1Max = Math.max(u === 'SI' ? 25 : 350, p1Disp * 1.25);
  const p1Min = u === 'SI' ? 0.2 : 3;

  const p2Disp = paToDisplay(state.p2Target, u);
  const p2Max = Math.max(u === 'SI' ? 25 : 350, p1Disp * 1.25);
  const p2Min = u === 'SI' ? 0.05 : 0.5;

  const flowMax = Math.max(100, state.flowDisplayVal * 2);

  const rhoDisp = rhoToDisplay(state.rho, u);
  const roughDisp = mToSmall(state.roughness, u);
  const roughMax = Math.max(u === 'SI' ? 0.5 : 0.02, roughDisp * 1.5);

  // Flow conversions summary
  const m_kgh = result.mdot * 3600;
  const m_lbh = (result.mdot * 3600) / 0.45359237;
  const qAct1_m3h = (result.mdot / Math.max(1e-6, result.rho1)) * 3600;
  const qAct1_gpm = (result.mdot / Math.max(1e-6, result.rho1)) * (60 / 0.003785411784);
  const qScfm = massRateToFlowDisplay(
    result.mdot,
    'scfm',
    result.phase,
    result.P1,
    result.T1,
    result.rho1,
    state.mw,
    state.z
  );
  const qSm3h = massRateToFlowDisplay(
    result.mdot,
    'sm3h',
    result.phase,
    result.P1,
    result.T1,
    result.rho1,
    state.mw,
    state.z
  );
  const qNm3h = massRateToFlowDisplay(
    result.mdot,
    'nm3h',
    result.phase,
    result.P1,
    result.T1,
    result.rho1,
    state.mw,
    state.z
  );

  const fluidPresets = state.phase === 'liquid' ? LIQUID_PRESETS : GAS_PRESETS;
  const activeFluidPresetId =
    state.phase === 'liquid' ? state.liquidPreset : state.gasPreset;
  const activeFluidName =
    fluidPresets.find((p) => p.id === activeFluidPresetId)?.name.split('@')[0].trim() ||
    'Custom';

  const totalFitItems = state.fittings.reduce((acc, f) => acc + f.qty, 0);
  const fitShare = computeFitContribution(result);
  const solvedFitById = new Map<number, ComputedFitting>();
  for (const seg of result.segData) {
    for (const sf of seg.fittings) {
      solvedFitById.set(sf.id, sf);
    }
  }
  const absSum = Math.max(
    1e-6,
    Math.abs(result.dpPipe) + Math.abs(result.dpFit) + Math.abs(result.dpElev)
  );
  const pipeBarPct = (Math.abs(result.dpPipe) / absSum) * 100;
  const fitBarPct = (Math.abs(result.dpFit) / absSum) * 100;
  const elevBarPct = (Math.abs(result.dpElev) / absSum) * 100;

  return (
    <aside className="flex flex-col gap-3 min-w-0">
      {/* 1. Boundary Conditions & Flow */}
      <AccordionPanel
        title="1. Boundary Conditions & Flow"
        tag={state.solverMode === 'forward' ? 'FORWARD' : 'INVERSE'}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200">Inlet Pressure (P₁ abs)</span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{pUnit(u)}</span>
          </div>
          <div className="grid grid-cols-[1fr_92px] gap-2 items-center">
            <input
              type="range"
              min={p1Min}
              max={p1Max}
              step={u === 'SI' ? 0.05 : 0.5}
              value={p1Disp}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v)) {
                  onChange((prev) => ({ ...prev, p1: displayToPa(v, u) }));
                }
              }}
              className="w-full accent-sky-600 dark:accent-sky-400 cursor-pointer"
            />
            <input
              type="number"
              step="any"
              min={0.01}
              value={Number(p1Disp.toFixed(u === 'SI' ? 3 : 2))}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onChange((prev) => ({ ...prev, p1: displayToPa(v, u) }));
                }
              }}
              className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
            />
          </div>
        </div>

        {state.solverMode === 'forward' ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">Flow Rate Input</span>
              <select
                value={state.flowUnit}
                onChange={(e) => {
                  const nextUnit = e.target.value as FlowRateUnit;
                  onChange((prev) => {
                    const oldMdot = flowDisplayToMassRate(
                      prev.flowDisplayVal,
                      prev.flowUnit,
                      prev.phase,
                      prev.p1,
                      prev.tempK,
                      prev.rho,
                      prev.mw,
                      prev.z
                    );
                    const nextDisp = massRateToFlowDisplay(
                      oldMdot,
                      nextUnit,
                      prev.phase,
                      prev.p1,
                      prev.tempK,
                      prev.rho,
                      prev.mw,
                      prev.z
                    );
                    return {
                      ...prev,
                      flowUnit: nextUnit,
                      flowDisplayVal: Number(nextDisp.toPrecision(4)),
                    };
                  });
                }}
                className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded text-[11px] font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              >
                {FLOW_UNITS[state.phase].map((fu) => (
                  <option key={fu.id} value={fu.id}>
                    {fu.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-[1fr_92px] gap-2 items-center">
              <input
                type="range"
                min={0}
                max={flowMax}
                step={flowMax / 400}
                value={state.flowDisplayVal}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onChange((prev) => ({ ...prev, flowDisplayVal: v }));
                  }
                }}
                className="w-full accent-sky-600 dark:accent-sky-400 cursor-pointer"
              />
              <input
                type="number"
                step="any"
                min={0}
                value={Number(state.flowDisplayVal.toPrecision(4))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v) && v >= 0) {
                    onChange((prev) => ({ ...prev, flowDisplayVal: v }));
                  }
                }}
                className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                Target Outlet Pressure (P₂ abs)
              </span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{pUnit(u)}</span>
            </div>
            <div className="grid grid-cols-[1fr_92px] gap-2 items-center">
              <input
                type="range"
                min={p2Min}
                max={p2Max}
                step={u === 'SI' ? 0.05 : 0.5}
                value={p2Disp}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onChange((prev) => ({ ...prev, p2Target: displayToPa(v, u) }));
                  }
                }}
                className="w-full accent-sky-600 dark:accent-sky-400 cursor-pointer"
              />
              <input
                type="number"
                step="any"
                min={0.001}
                value={Number(p2Disp.toFixed(u === 'SI' ? 3 : 2))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v) && v > 0) {
                    onChange((prev) => ({ ...prev, p2Target: displayToPa(v, u) }));
                  }
                }}
                className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
            </div>
          </div>
        )}

        {/* Live Converted Flow Readout */}
        <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded px-2.5 py-1.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
          <div className="flex justify-between gap-2">
            <span>ṁ: {fmtNum(m_kgh, 1)} kg/h</span>
            <span>{fmtNum(m_lbh, 1)} lb/h</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Q₁: {fmtNum(qAct1_m3h, 2)} m³/h</span>
            <span>{fmtNum(qAct1_gpm, 2)} GPM</span>
          </div>
          {state.phase === 'gas' && (
            <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5 text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-700 pt-0.5 mt-0.5">
              <span>{fmtNum(qSm3h, 1)} Sm³/h</span>
              <span>{fmtNum(qNm3h, 1)} Nm³/h</span>
              <span>{fmtNum(qScfm, 1)} SCFM</span>
            </div>
          )}
        </div>
      </AccordionPanel>

      {/* 2. Fluid & Thermodynamic Properties */}
      <AccordionPanel
        title="2. Fluid & Thermodynamic Properties"
        tag={activeFluidName}
      >
        <div className="space-y-1">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Fluid Preset
          </label>
          <select
            value={activeFluidPresetId}
            onChange={(e) => {
              const id = e.target.value;
              onChange((prev) => {
                if (prev.phase === 'liquid') {
                  const p = LIQUID_PRESETS.find((x) => x.id === id);
                  if (!p || p.id === 'custom') return { ...prev, liquidPreset: id };
                  return {
                    ...prev,
                    liquidPreset: id,
                    rho: p.rho,
                    mu: p.mu,
                    tempK: p.tempC + 273.15,
                  };
                } else {
                  const p = GAS_PRESETS.find((x) => x.id === id);
                  if (!p || p.id === 'custom') return { ...prev, gasPreset: id };
                  return {
                    ...prev,
                    gasPreset: id,
                    mw: p.mw,
                    k: p.k,
                    z: p.z,
                    mu: p.mu,
                    tempK: p.tempC + 273.15,
                  };
                }
              });
            }}
            className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
          >
            {fluidPresets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">Temp (T₁)</span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{tempUnit(u)}</span>
            </div>
            <input
              type="number"
              step="any"
              value={Number(kToTemp(state.tempK, u).toFixed(1))}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v)) {
                  onChange((prev) => ({
                    ...prev,
                    tempK: Math.max(50, tempToK(v, u)),
                  }));
                }
              }}
              className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">Viscosity (μ)</span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">cP</span>
            </div>
            <input
              type="number"
              step="any"
              min={0.0001}
              value={Number((state.mu * 1000).toPrecision(4))}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onChange((prev) => ({
                    ...prev,
                    mu: v / 1000,
                    liquidPreset: prev.phase === 'liquid' ? 'custom' : prev.liquidPreset,
                    gasPreset: prev.phase === 'gas' ? 'custom' : prev.gasPreset,
                  }));
                }
              }}
              className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
            />
          </div>
        </div>

        {state.phase === 'liquid' ? (
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">Density (ρ)</span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{rhoUnit(u)}</span>
            </div>
            <div className="grid grid-cols-[1fr_92px] gap-2 items-center">
              <input
                type="range"
                min={u === 'SI' ? 400 : 25}
                max={u === 'SI' ? 2000 : 125}
                step={u === 'SI' ? 1 : 0.2}
                value={rhoDisp}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onChange((prev) => ({
                      ...prev,
                      rho: displayToRho(v, u),
                      liquidPreset: 'custom',
                    }));
                  }
                }}
                className="w-full accent-sky-600 dark:accent-sky-400 cursor-pointer"
              />
              <input
                type="number"
                step="any"
                min={1}
                value={Number(rhoDisp.toFixed(1))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v) && v > 0) {
                    onChange((prev) => ({
                      ...prev,
                      rho: displayToRho(v, u),
                      liquidPreset: 'custom',
                    }));
                  }
                }}
                className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 min-[380px]:grid-cols-3 gap-2">
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                MW (g/mol)
              </label>
              <input
                type="number"
                step="any"
                min={1}
                value={state.mw}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v) && v >= 1) {
                    onChange((prev) => ({ ...prev, mw: v, gasPreset: 'custom' }));
                  }
                }}
                className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                k (Cp/Cv)
              </label>
              <input
                type="number"
                step={0.01}
                min={1.01}
                max={1.67}
                value={state.k}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v) && v > 1.005) {
                    onChange((prev) => ({ ...prev, k: v, gasPreset: 'custom' }));
                  }
                }}
                className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                Z Factor
              </label>
              <input
                type="number"
                step={0.005}
                min={0.2}
                max={1.5}
                value={state.z}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v) && v > 0.1) {
                    onChange((prev) => ({ ...prev, z: v, gasPreset: 'custom' }));
                  }
                }}
                className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
            </div>
          </div>
        )}

        <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded px-2.5 py-1.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap justify-between gap-2">
          <span>
            ρ₁: {rhoToDisplay(result.rho1, u).toFixed(2)} {rhoUnit(u)}
          </span>
          {state.phase === 'gas' ? (
            <>
              <span>
                c₁:{' '}
                {velToDisplay(
                  getSpeedOfSound(state.k, state.z, state.mw, result.T1),
                  u
                ).toFixed(1)}{' '}
                {velUnit(u)}
              </span>
              <span>Ma_crit: {result.maCrit?.toFixed(3)}</span>
            </>
          ) : (
            <span>ν: {((state.mu / result.rho1) * 1e6).toFixed(3)} cSt</span>
          )}
        </div>
      </AccordionPanel>

      {/* 3. Pipe Standard & Roughness */}
      <AccordionPanel
        title="3. Pipe Standard & Roughness"
        tag={`ID ${mToSmall(geo.id, u).toFixed(2)} ${smallUnit(u)}`}
      >
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
          <div className="space-y-1 min-w-0">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Pipe Standard
            </label>
            <select
              value={state.pipeStd}
              onChange={(e) => {
                const std = e.target.value as PipeStandard;
                onChange((prev) => ({
                  ...prev,
                  pipeStd: std,
                  roughnessPreset: std === 'bpe' ? '0.0005' : prev.roughnessPreset,
                  roughness: std === 'bpe' ? 0.0005 / 1000 : prev.roughness,
                }));
              }}
              className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
            >
              <option value="sch40">Steel Schedule 40</option>
              <option value="sch80">Steel Schedule 80</option>
              <option value="bpe">ASME BPE Tubing</option>
              <option value="custom">Custom ID</option>
            </select>
          </div>

          {state.pipeStd !== 'custom' ? (
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                Nominal Size
              </label>
              <select
                value={Math.min(
                  state.pipeSizeIdx,
                  PIPE_TABLES[state.pipeStd].length - 1
                )}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  onChange((prev) => ({ ...prev, pipeSizeIdx: idx }));
                }}
                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              >
                {PIPE_TABLES[state.pipeStd].map((row, idx) => {
                  const idMm = row.od - 2 * row.wall;
                  const dispId =
                    u === 'SI'
                      ? `${idMm.toFixed(1)} mm`
                      : `${(idMm / 25.4).toFixed(3)}"`;
                  return (
                    <option key={row.label} value={idx}>
                      {row.label} — {dispId}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">Custom ID</span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {smallUnit(u)}
                </span>
              </div>
              <input
                type="number"
                step="any"
                min={0.5}
                value={Number(mToSmall(state.customID, u).toFixed(2))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v) && v > 0) {
                    onChange((prev) => ({ ...prev, customID: smallToM(v, u) }));
                  }
                }}
                className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
            </div>
          )}
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Surface Roughness (ε) Preset
          </label>
          <select
            value={state.roughnessPreset}
            onChange={(e) => {
              const id = e.target.value;
              const preset = ROUGHNESS_PRESETS.find((r) => r.id === id);
              onChange((prev) => ({
                ...prev,
                roughnessPreset: id,
                roughness:
                  id === 'custom' || !preset
                    ? prev.roughness
                    : preset.roughnessMm / 1000,
              }));
            }}
            className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
          >
            {ROUGHNESS_PRESETS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200">Roughness (ε)</span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{smallUnit(u)}</span>
          </div>
          <div className="grid grid-cols-[1fr_92px] gap-2 items-center">
            <input
              type="range"
              min={0}
              max={roughMax}
              step={u === 'SI' ? 0.001 : 0.0001}
              value={roughDisp}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v)) {
                  onChange((prev) => ({
                    ...prev,
                    roughness: smallToM(v, u),
                    roughnessPreset: 'custom',
                  }));
                }
              }}
              className="w-full accent-sky-600 dark:accent-sky-400 cursor-pointer"
            />
            <input
              type="number"
              step="any"
              min={0}
              value={Number(roughDisp.toFixed(u === 'SI' ? 4 : 5))}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v >= 0) {
                  onChange((prev) => ({
                    ...prev,
                    roughness: smallToM(v, u),
                    roughnessPreset: 'custom',
                  }));
                }
              }}
              className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
            />
          </div>
        </div>

        <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded px-2.5 py-1.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 flex justify-between gap-2">
          <span>
            ID: {mToSmall(result.D, u).toFixed(2)} {smallUnit(u)}
          </span>
          <span>
            Area: {(result.A * (u === 'SI' ? 1e4 : 1550.0031)).toFixed(2)}{' '}
            {u === 'SI' ? 'cm²' : 'in²'}
          </span>
          <span>ε/D: {result.relRough.toExponential(2)}</span>
        </div>
      </AccordionPanel>

      {/* 4. Pipe Segments & Elevation */}
      <AccordionPanel
        title="4. Pipe Segments & Elevation (Δz)"
        tag={`L ${mToLen(result.totalPipeLen, u).toFixed(1)} · Δz ${mToLen(
          result.totalDz,
          u
        ).toFixed(1)} ${lenUnit(u)}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Positive Δz = uphill · Negative Δz = downhill
          </span>
          <button
            type="button"
            onClick={() => {
              onChange((prev) => ({
                ...prev,
                segments: [
                  ...prev.segments,
                  { id: prev.nextSegId, length: 20, dz: 0 },
                ],
                nextSegId: prev.nextSegId + 1,
              }));
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Segment
          </button>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
          <div className="grid grid-cols-[32px_1fr_1fr_28px] gap-1.5 px-2 py-1.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
            <span>#</span>
            <span>Length ({lenUnit(u)})</span>
            <span>Δz ({lenUnit(u)})</span>
            <span />
          </div>
          {state.segments.map((seg, idx) => (
            <div
              key={seg.id}
              className="grid grid-cols-[32px_1fr_1fr_28px] gap-1.5 px-2 py-1.5 border-b last:border-b-0 border-slate-200 dark:border-slate-800 items-center"
            >
              <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                #{idx + 1}
              </span>
              <input
                type="number"
                step="any"
                min={0.1}
                value={Number(mToLen(seg.length, u).toFixed(2))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isFinite(v)) return;
                  onChange((prev) => ({
                    ...prev,
                    segments: prev.segments.map((s) =>
                      s.id === seg.id
                        ? { ...s, length: Math.max(0.1, lenToM(v, u)) }
                        : s
                    ),
                  }));
                }}
                className="w-full px-1.5 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
              <input
                type="number"
                step="any"
                value={Number(mToLen(seg.dz, u).toFixed(2))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isFinite(v)) return;
                  onChange((prev) => ({
                    ...prev,
                    segments: prev.segments.map((s) =>
                      s.id === seg.id ? { ...s, dz: lenToM(v, u) } : s
                    ),
                  }));
                }}
                className="w-full px-1.5 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
              <button
                type="button"
                disabled={state.segments.length <= 1}
                onClick={() => {
                  if (state.segments.length <= 1) return;
                  onChange((prev) => {
                    const remaining = prev.segments.filter((s) => s.id !== seg.id);
                    const fallback = remaining[0].id;
                    return {
                      ...prev,
                      segments: remaining,
                      fittings: prev.fittings.map((f) =>
                        f.segId === seg.id ? { ...f, segId: fallback } : f
                      ),
                    };
                  });
                }}
                title="Remove segment"
                className="p-1 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </AccordionPanel>

      {/* 5. Fittings & Equivalent Lengths */}
      <AccordionPanel
        title="5. Fittings & Equivalent Lengths"
        tag={
          showFitContribution
            ? `${totalFitItems} item${totalFitItems === 1 ? '' : 's'} · ${
                fitShare.fitPctOfTotal !== null
                  ? `${fitShare.fitPctOfTotal.toFixed(1)}% ΔP`
                  : `${fitShare.fitPctOfAbsBudget.toFixed(1)}% |ΔP|`
              }`
            : `${totalFitItems} item${totalFitItems === 1 ? '' : 's'}`
        }
      >
        <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-xs cursor-pointer select-none">
          <span className="font-medium text-slate-700 dark:text-slate-200">
            Show fittings % of overall ΔP
          </span>
          <input
            type="checkbox"
            checked={showFitContribution}
            onChange={onToggleFitContribution}
            className="h-3.5 w-3.5 rounded accent-amber-600 dark:accent-amber-400 cursor-pointer"
          />
        </label>

        {showFitContribution && (
          <div className="bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-800/60 rounded-md px-2.5 py-2 space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-900 dark:text-amber-300">
                Fittings Contribution
              </span>
              <span className="font-mono tabular-nums text-xs font-bold text-amber-800 dark:text-amber-300">
                {fitShare.fitPctOfTotal !== null
                  ? `${fitShare.fitPctOfTotal.toFixed(1)}% of ΔP`
                  : `${fitShare.fitPctOfAbsBudget.toFixed(1)}% of |ΔP|`}
              </span>
            </div>

            <div className="h-1.5 w-full rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 flex">
              <div className="bg-sky-500 dark:bg-sky-400 h-full" style={{ width: `${pipeBarPct}%` }} />
              <div className="bg-amber-500 dark:bg-amber-400 h-full" style={{ width: `${fitBarPct}%` }} />
              <div className="bg-slate-400 dark:bg-slate-500 h-full" style={{ width: `${elevBarPct}%` }} />
            </div>

            <div className="font-mono tabular-nums text-[10.5px] text-slate-700 dark:text-slate-300 space-y-0.5">
              <div className="flex justify-between gap-2">
                <span>
                  ΔP_fit: {fmtP(result.dpFit, u)} / {fmtP(result.dpTotal, u)} {dpUnit(u)}
                </span>
                <span>Fric share: {fitShare.fitPctOfFriction.toFixed(1)}%</span>
              </div>
              <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-400">
                <span>
                  L_fit: {mToLen(result.totalFitLeq, u).toFixed(2)} /{' '}
                  {mToLen(result.totalLeq, u).toFixed(2)} {lenUnit(u)}
                </span>
                <span>{fitShare.fitPctOfLength.toFixed(1)}% of L_total</span>
              </div>
            </div>

            {fitShare.hasNetPressureGain && (
              <div className="text-[10.5px] text-amber-800 dark:text-amber-300/90 leading-snug">
                Net pressure rises downhill (P₂ ≥ P₁); share shows fraction of total |ΔP| components.
              </div>
            )}
            {!fitShare.hasNetPressureGain &&
              fitShare.fitPctOfTotal !== null &&
              fitShare.fitPctOfTotal > 100 && (
                <div className="text-[10.5px] text-amber-800 dark:text-amber-300/90 leading-snug">
                  Downhill elevation recovery offsets friction, making fittings exceed 100% of net ΔP.
                </div>
              )}
          </div>
        )}

        <div className="space-y-2">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Fitting / Valve (Crane TP-410)
            </label>
            <select
              value={addFitType}
              onChange={(e) => setAddFitType(e.target.value)}
              className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
            >
              {FITTINGS_LIBRARY.map((f) => {
                const tag =
                  f.mode === 'LD'
                    ? `L/D = ${f.ld}`
                    : f.mode === 'K'
                      ? `K = ${f.k}`
                      : 'Custom';
                return (
                  <option key={f.id} value={f.id}>
                    {f.name} ({tag})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                Quantity
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={addFitQty}
                onChange={(e) =>
                  setAddFitQty(Math.max(1, Math.round(parseFloat(e.target.value) || 1)))
                }
                className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                On Segment
              </label>
              <select
                value={
                  state.segments.some((s) => s.id === addFitSegId)
                    ? addFitSegId
                    : state.segments[0]?.id
                }
                onChange={(e) => setAddFitSegId(Number(e.target.value))}
                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              >
                {state.segments.map((s, idx) => (
                  <option key={s.id} value={s.id}>
                    Segment #{idx + 1}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {addFitType === 'custom_leq' && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">Custom L_eq per item</span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {lenUnit(u)}
                </span>
              </div>
              <input
                type="number"
                min={0}
                step={0.1}
                value={addCustomLeqDisp}
                onChange={(e) =>
                  setAddCustomLeqDisp(Math.max(0, parseFloat(e.target.value) || 0))
                }
                className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              const targetSeg = state.segments.some((s) => s.id === addFitSegId)
                ? addFitSegId
                : state.segments[0].id;
              onChange((prev) => ({
                ...prev,
                fittings: [
                  ...prev.fittings,
                  {
                    id: prev.nextFitId,
                    typeId: addFitType,
                    qty: addFitQty,
                    segId: targetSeg,
                    customLeq: lenToM(addCustomLeqDisp, u),
                  },
                ],
                nextFitId: prev.nextFitId + 1,
              }));
            }}
            className="w-full py-1.5 px-3 bg-sky-600 hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-semibold rounded transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Fitting to Pipe Run
          </button>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
          {state.fittings.length === 0 ? (
            <div className="p-3 text-center text-[11.5px] text-slate-500 dark:text-slate-400">
              No fittings added (straight pipe only)
            </div>
          ) : (
            state.fittings.map((ft) => {
              const solved = solvedFitById.get(ft.id);
              const calc = solved?.calc ?? computeFittingLeq(ft, geo.id, result.f);
              const ftDp =
                calc.dp !== undefined
                  ? calc.dp
                  : result.totalFitLeq > 1e-9
                    ? (calc.totalLeq / result.totalFitLeq) * result.dpFit
                    : 0;
              const ftPct =
                fitShare.fitPctOfTotal !== null
                  ? (ftDp / result.dpTotal) * 100
                  : (Math.abs(ftDp) / absSum) * 100;
              const segIdx = state.segments.findIndex((s) => s.id === ft.segId) + 1;
              return (
                <div
                  key={ft.id}
                  className="grid grid-cols-[1fr_44px_72px_24px] sm:grid-cols-[1fr_52px_80px_26px] gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 border-b last:border-b-0 border-slate-200 dark:border-slate-800 items-center"
                >
                  <div className="min-w-0">
                    <div
                      className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate"
                      title={calc.def.name}
                    >
                      {calc.def.name}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      Seg #{segIdx || 1} ·{' '}
                      {calc.def.mode === 'K'
                        ? `K=${calc.singleK.toFixed(2)}`
                        : `L/D=${calc.singleLD.toFixed(0)}`}
                      {showFitContribution ? ` · ${fmtP(ftDp, u)} ${dpUnit(u)}` : ''}
                    </div>
                  </div>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={ft.qty}
                    onChange={(e) => {
                      const q = Math.max(1, Math.round(parseFloat(e.target.value) || 1));
                      onChange((prev) => ({
                        ...prev,
                        fittings: prev.fittings.map((x) =>
                          x.id === ft.id ? { ...x, qty: q } : x
                        ),
                      }));
                    }}
                    className="w-full px-1.5 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
                  />
                  <div className="font-mono tabular-nums text-[11px] text-right text-slate-700 dark:text-slate-300 leading-tight">
                    <div>
                      {mToLen(calc.totalLeq, u).toFixed(2)} {lenUnit(u)}
                    </div>
                    {showFitContribution && (
                      <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                        {ftPct.toFixed(1)}% {fitShare.fitPctOfTotal !== null ? 'ΔP' : '|ΔP|'}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onChange((prev) => ({
                        ...prev,
                        fittings: prev.fittings.filter((x) => x.id !== ft.id),
                      }));
                    }}
                    title="Remove fitting"
                    className="p-1 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </AccordionPanel>
    </aside>
  );
};
