import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Moon, Pause, Percent, Play, RotateCcw, Sun } from 'lucide-react';
import { ControlSidebar } from './components/ControlSidebar';
import { KpiStrip } from './components/KpiStrip';
import { LearningTutor } from './components/LearningTutor';
import { MoodyDiagram } from './components/MoodyDiagram';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PipeSchematic } from './components/PipeSchematic';
import { ProfileChart } from './components/ProfileChart';
import { ReportExportMenu } from './components/ReportExportMenu';
import { FLOW_UNITS, GAS_PRESETS, LIQUID_PRESETS } from './data/presets';
import { solveSimulation } from './engine/solver';
import { fmtNum, fmtP, lenUnit, mToLen, pUnit } from './engine/units';
import {
  FluidPhase,
  GasModel,
  SimulationState,
  SolverMode,
  SolverResult,
  ThemeMode,
  TutorPayload,
  UnitSystem,
} from './types/fluid';

const INITIAL_STATE: SimulationState = {
  phase: 'liquid',
  gasModel: 'isothermal',
  solverMode: 'forward',
  units: 'SI',

  p1: 4.0 * 1e5,
  p2Target: 2.5 * 1e5,
  flowUnit: 'm3h',
  flowDisplayVal: 12.0,

  liquidPreset: 'water20',
  gasPreset: 'air',
  rho: 998.2,
  mu: 0.001002,
  tempK: 293.15,
  mw: 28.97,
  k: 1.4,
  z: 1.0,

  pipeStd: 'sch40',
  pipeSizeIdx: 5, // 2" Sch 40
  customID: 0.05251,
  roughnessPreset: '0.045',
  roughness: 0.000045,

  segments: [
    { id: 1, length: 30, dz: 3 },
    { id: 2, length: 20, dz: 2 },
  ],
  nextSegId: 3,

  fittings: [
    { id: 1, typeId: 'elbow90_std', qty: 2, segId: 1, customLeq: 5 },
    { id: 2, typeId: 'ball_valve', qty: 1, segId: 1, customLeq: 5 },
    { id: 3, typeId: 'elbow90_lr', qty: 1, segId: 2, customLeq: 5 },
  ],
  nextFitId: 4,
};

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('pypesim-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

function getInitialShowFitContribution(): boolean {
  try {
    const saved = localStorage.getItem('pypesim-show-fit-pct');
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // Ignore storage access errors
  }
  return true;
}

export default function App() {
  const [simState, setSimState] = useState<SimulationState>(INITIAL_STATE);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [animSpeed, setAnimSpeed] = useState<number>(1.0);
  const [resetToken, setResetToken] = useState<number>(0);
  const [showTutor, setShowTutor] = useState<boolean>(true);
  const [showFitContribution, setShowFitContribution] = useState<boolean>(
    getInitialShowFitContribution
  );
  const initialResult = useMemo(() => solveSimulation(INITIAL_STATE), []);
  const [result, setResult] = useState<SolverResult>(initialResult);
  const [tutorPayload, setTutorPayload] = useState<TutorPayload | null>(null);
  const reqSeqRef = useRef<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem('pypesim-show-fit-pct', String(showFitContribution));
    } catch {
      // Ignore storage write errors
    }
  }, [showFitContribution]);

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('pypesim-theme', theme);
    } catch {
      // Ignore storage write errors
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#0f172a' : '#ffffff');
    }
  }, [theme]);

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    const controller = new AbortController();

    fetch('/api/solve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: simState }),
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error('Solve failed');
        return res.json();
      })
      .then((data: { result?: SolverResult; tutor?: TutorPayload }) => {
        if (seq !== reqSeqRef.current) return;
        if (data.result) setResult(data.result);
        if (data.tutor) setTutorPayload(data.tutor);
      })
      .catch((err) => {
        if (err && err.name === 'AbortError') return;
        if (seq !== reqSeqRef.current) return;
        // Offline / fallback mode
        setResult(solveSimulation(simState));
      });

    return () => controller.abort();
  }, [simState]);

  const u = simState.units;

  const loadScenario = (kind: 'water' | 'fanno' | 'laminar' | 'downhill') => {
    if (kind === 'water') {
      setSimState(INITIAL_STATE);
    } else if (kind === 'fanno') {
      setSimState((prev) => ({
        ...prev,
        phase: 'gas',
        gasModel: 'fanno',
        solverMode: 'forward',
        gasPreset: 'air',
        mw: 28.97,
        k: 1.4,
        z: 1.0,
        mu: 1.825e-5,
        tempK: 293.15,
        p1: 5.0 * 1e5,
        flowUnit: 'kgh',
        flowDisplayVal: 950,
        pipeStd: 'sch40',
        pipeSizeIdx: 2, // 1" Sch 40
        roughnessPreset: '0.045',
        roughness: 0.000045,
        segments: [
          { id: 1, length: 25, dz: 0 },
          { id: 2, length: 25, dz: 0 },
        ],
        nextSegId: 3,
        fittings: [
          { id: 1, typeId: 'elbow90_std', qty: 2, segId: 1, customLeq: 5 },
          { id: 2, typeId: 'gate_valve', qty: 1, segId: 2, customLeq: 5 },
        ],
        nextFitId: 3,
      }));
    } else if (kind === 'laminar') {
      setSimState((prev) => ({
        ...prev,
        phase: 'liquid',
        solverMode: 'forward',
        liquidPreset: 'glycerol85',
        rho: 1221.0,
        mu: 0.109,
        tempK: 293.15,
        p1: 4.5 * 1e5,
        flowUnit: 'm3h',
        flowDisplayVal: 3.5,
        pipeStd: 'bpe',
        pipeSizeIdx: 3, // 1-1/2" BPE
        roughnessPreset: '0.0005',
        roughness: 0.0000005,
        segments: [{ id: 1, length: 20, dz: 2 }],
        nextSegId: 2,
        fittings: [{ id: 1, typeId: 'diaphragm', qty: 1, segId: 1, customLeq: 5 }],
        nextFitId: 2,
      }));
    } else {
      setSimState((prev) => ({
        ...prev,
        phase: 'liquid',
        solverMode: 'inverse',
        liquidPreset: 'water20',
        rho: 998.2,
        mu: 0.001002,
        tempK: 293.15,
        p1: 3.0 * 1e5,
        p2Target: 2.2 * 1e5,
        pipeStd: 'sch40',
        pipeSizeIdx: 6, // 2-1/2"
        roughnessPreset: '0.045',
        roughness: 0.000045,
        segments: [
          { id: 1, length: 40, dz: -6 },
          { id: 2, length: 30, dz: -4 },
        ],
        nextSegId: 3,
        fittings: [
          { id: 1, typeId: 'elbow90_lr', qty: 2, segId: 1, customLeq: 5 },
          { id: 2, typeId: 'check_valve', qty: 1, segId: 2, customLeq: 5 },
        ],
        nextFitId: 3,
      }));
    }
  };

  // Build warning messages
  const alerts: Array<{ tone: 'danger' | 'warn'; text: string }> = [];
  if (result.choked) {
    const modelTxt =
      result.gasModel === 'fanno'
        ? 'Adiabatic Fanno (Ma → 1.0)'
        : `Isothermal Sonic Limit (Ma → 1/√k = ${result.maCrit?.toFixed(3)})`;
    const m_kgh = result.mdot * 3600;
    if (result.inverseNote === 'choked_outlet' && result.p2Backpressure !== undefined) {
      alerts.push({
        tone: 'danger',
        text: `CHOKED FLOW AT OUTLET (${modelTxt}): Mass flow is capped at ${fmtNum(
          m_kgh,
          2
        )} kg/h. Exit plane pressure is ${fmtP(result.P2, u)} ${pUnit(
          u
        )}; lowering target P₂ to ${fmtP(result.p2Backpressure, u)} ${pUnit(
          u
        )} cannot increase flow.`,
      });
    } else {
      alerts.push({
        tone: 'danger',
        text: `CHOKED FLOW DETECTED (${modelTxt}): Sonic limit reached at x = ${mToLen(
          result.chokeX ?? 0,
          u
        ).toFixed(2)} ${lenUnit(u)} (pipe L = ${mToLen(result.totalPipeLen, u).toFixed(
          2
        )} ${lenUnit(u)}).${
          result.lStar !== null
            ? ` Critical Fanno L* = ${mToLen(result.lStar, u).toFixed(2)} ${lenUnit(
                u
              )} < L_total (${mToLen(result.totalLeq, u).toFixed(2)} ${lenUnit(u)}).`
            : ''
        } Reduce flow rate, raise P₁, or increase pipe ID.`,
      });
    }
  }
  if (result.regime.key === 'transitional') {
    alerts.push({
      tone: 'warn',
      text: `TRANSITIONAL FLOW REGIME (Re = ${Math.round(
        result.Re
      )}): Between Re = 2300 and 4000, Darcy friction factor f is smoothly blended; physical flow may oscillate between laminar and turbulent.`,
    });
  }
  if (result.vacuumRisk) {
    alerts.push({
      tone: 'danger',
      text: `NEGATIVE ABSOLUTE OUTLET PRESSURE (P₂ = ${fmtP(result.P2, u)} ${pUnit(
        u
      )}): Cavitation or flashing will occur before the outlet. Increase P₁ or reduce elevation / hydraulic losses.`,
    });
  }
  if (result.inverseNote === 'insufficient_pressure') {
    alerts.push({
      tone: 'warn',
      text: `INSUFFICIENT DRIVING PRESSURE: P₁ minus static elevation head (${fmtP(
        result.P1 - result.dpElev,
        u
      )} ${pUnit(u)}) is below target P₂ (${fmtP(simState.p2Target, u)} ${pUnit(
        u
      )}). Forward flow is zero.`,
    });
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      {/* Top Bar (Strict 3-Zone Contract: Brand — Scenario Links — Primary Sim Controls) */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-5 py-3 flex items-center justify-between gap-8 transition-colors">
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
        >
          PypeSim
        </a>

        <nav className="hidden lg:flex items-center gap-6 text-xs font-medium text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={() => loadScenario('water')}
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Water Transfer
          </button>
          <button
            type="button"
            onClick={() => loadScenario('fanno')}
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Fanno Choked Air
          </button>
          <button
            type="button"
            onClick={() => loadScenario('laminar')}
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Viscous Laminar
          </button>
          <button
            type="button"
            onClick={() => loadScenario('downhill')}
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Inverse Gravity Run
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-pressed={theme === 'dark'}
            className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Light Mode</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-slate-600" />
                <span className="hidden sm:inline">Dark Mode</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setResetToken((t) => t + 1)}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-500 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                Pause Flow
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                Play Flow
              </>
            )}
          </button>
        </div>
      </header>

      {/* Workspace Calibration Bar */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-5 py-2 flex flex-wrap items-center justify-between gap-3 transition-colors">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Fluid Phase */}
          <div className="inline-flex bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5">
            {(['liquid', 'gas'] as FluidPhase[]).map((phase) => (
              <button
                key={phase}
                type="button"
                onClick={() => {
                  setSimState((prev) => {
                    if (prev.phase === phase) return prev;
                    const validUnits = FLOW_UNITS[phase];
                    const nextFlowUnit = validUnits.some(
                      (fu) => fu.id === prev.flowUnit
                    )
                      ? prev.flowUnit
                      : phase === 'gas'
                        ? 'kgh'
                        : 'm3h';
                    if (phase === 'gas') {
                      const gp =
                        GAS_PRESETS.find((x) => x.id === prev.gasPreset) ||
                        GAS_PRESETS[0];
                      return {
                        ...prev,
                        phase,
                        flowUnit: nextFlowUnit,
                        flowDisplayVal: 120,
                        mw: gp.id !== 'custom' ? gp.mw : prev.mw,
                        k: gp.id !== 'custom' ? gp.k : prev.k,
                        z: gp.id !== 'custom' ? gp.z : prev.z,
                        mu: gp.id !== 'custom' ? gp.mu : prev.mu,
                        tempK: gp.id !== 'custom' ? gp.tempC + 273.15 : prev.tempK,
                      };
                    } else {
                      const lp =
                        LIQUID_PRESETS.find((x) => x.id === prev.liquidPreset) ||
                        LIQUID_PRESETS[0];
                      return {
                        ...prev,
                        phase,
                        flowUnit: nextFlowUnit,
                        flowDisplayVal: 12,
                        rho: lp.id !== 'custom' ? lp.rho : prev.rho,
                        mu: lp.id !== 'custom' ? lp.mu : prev.mu,
                        tempK: lp.id !== 'custom' ? lp.tempC + 273.15 : prev.tempK,
                      };
                    }
                  });
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  simState.phase === phase
                    ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {phase === 'liquid' ? 'Liquid (Incompressible)' : 'Gas (Compressible)'}
              </button>
            ))}
          </div>

          {/* Gas Thermodynamic Model */}
          {simState.phase === 'gas' && (
            <div className="inline-flex bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5">
              {(['isothermal', 'fanno'] as GasModel[]).map((model) => (
                <button
                  key={model}
                  type="button"
                  onClick={() => setSimState((prev) => ({ ...prev, gasModel: model }))}
                  className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    simState.gasModel === model
                      ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {model === 'isothermal' ? 'Isothermal Gas' : 'Adiabatic (Fanno)'}
                </button>
              ))}
            </div>
          )}

          {/* Solver Direction */}
          <div className="inline-flex bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5">
            {(['forward', 'inverse'] as SolverMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setSimState((prev) => ({
                    ...prev,
                    solverMode: mode,
                    p2Target:
                      mode === 'inverse'
                        ? Math.max(1000, Math.min(prev.p1 * 0.95, result.P2))
                        : prev.p2Target,
                  }));
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  simState.solverMode === mode
                    ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {mode === 'forward' ? 'Forward (Q, P₁ → P₂)' : 'Inverse (P₁, P₂ → Q)'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Animation Speed */}
          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            <span>Speed</span>
            <input
              type="range"
              min={0.2}
              max={3.0}
              step={0.1}
              value={animSpeed}
              onChange={(e) => setAnimSpeed(parseFloat(e.target.value) || 1)}
              className="w-16 accent-sky-600 dark:accent-sky-400 cursor-pointer"
            />
            <span className="w-7 text-right tabular-nums">{animSpeed.toFixed(1)}x</span>
          </div>

          {/* Unit System Toggle */}
          <div className="inline-flex bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5">
            {(['SI', 'IMP'] as UnitSystem[]).map((unitSys) => (
              <button
                key={unitSys}
                type="button"
                onClick={() => setSimState((prev) => ({ ...prev, units: unitSys }))}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  simState.units === unitSys
                    ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {unitSys === 'SI' ? 'SI (bar, m, °C)' : 'Imperial (psi, ft, °F)'}
              </button>
            ))}
          </div>

          {/* Fittings % Contribution Toggle */}
          <button
            type="button"
            onClick={() => setShowFitContribution((s) => !s)}
            aria-pressed={showFitContribution}
            title="Show percentage contribution of pipe fittings (equivalent fit length) to overall pressure drop"
            className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              showFitContribution
                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <Percent className="w-3.5 h-3.5" />
            {showFitContribution ? 'Fit ΔP %: On' : 'Fit ΔP %: Off'}
          </button>

          {/* Learning Tutor Toggle */}
          <button
            type="button"
            onClick={() => setShowTutor((s) => !s)}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              showTutor
                ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-300'
                : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            {showTutor ? 'Learning Tutor: On' : 'Learning Tutor: Off'}
          </button>

          <ReportExportMenu simState={simState} />
          <PWAInstallButton />
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 px-4 sm:px-5 py-3.5 space-y-3 max-w-[1680px] w-full mx-auto">
        {/* Alerts Banner */}
        {alerts.length > 0 && (
          <div className="space-y-2">
            {alerts.map((a, idx) => (
              <div
                key={idx}
                className={`px-3.5 py-2 rounded-lg border text-xs font-medium ${
                  a.tone === 'danger'
                    ? 'bg-red-50 dark:bg-red-950/60 border-red-300 dark:border-red-800/80 text-red-900 dark:text-red-200'
                    : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800/80 text-amber-900 dark:text-amber-200'
                }`}
              >
                {a.text}
              </div>
            ))}
          </div>
        )}

        {/* Summary Readout KPI Strip */}
        <KpiStrip result={result} units={u} showFitContribution={showFitContribution} />

        {/* Two-Column Engineering Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-3.5 items-start">
          <ControlSidebar
            state={simState}
            result={result}
            showFitContribution={showFitContribution}
            onToggleFitContribution={() => setShowFitContribution((s) => !s)}
            onChange={(updater) => setSimState(updater)}
          />

          <div className="flex flex-col gap-3.5 min-w-0">
            <PipeSchematic
              result={result}
              units={u}
              theme={theme}
              isPlaying={isPlaying}
              animSpeed={animSpeed}
              resetToken={resetToken}
            />

            <div className="grid grid-cols-1 xl:grid-cols-[1.15fr_0.85fr] gap-3.5">
              <ProfileChart result={result} units={u} theme={theme} />
              <MoodyDiagram result={result} theme={theme} />
            </div>

            {showTutor && (
              <LearningTutor
                state={simState}
                result={result}
                tutorPayload={tutorPayload}
                onApplyPreset={(updater) => setSimState(updater)}
              />
            )}
          </div>
        </div>
      </div>
      <OfflineIndicator />
    </div>
  );
}
