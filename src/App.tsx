import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Clock, Moon, Pause, Percent, Play, RotateCcw, Sun } from 'lucide-react';
import { ControlSidebar } from './components/ControlSidebar';
import { KpiStrip } from './components/KpiStrip';
import { LearningTutor } from './components/LearningTutor';
import { MoodyDiagram } from './components/MoodyDiagram';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PipeSchematic } from './components/PipeSchematic';
import { ProfileChart } from './components/ProfileChart';
import { ReportExportMenu } from './components/ReportExportMenu';
import { SplashScreen } from './components/SplashScreen';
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
  ThemePreference,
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

function resolveTimeOfDayTheme(now = new Date()): ThemeMode {
  const hour = now.getHours();
  // Daytime: 06:00–18:59 -> light, Nighttime: 19:00–05:59 -> dark
  return hour >= 19 || hour < 6 ? 'dark' : 'light';
}

function getInitialThemePreference(): ThemePreference {
  try {
    const saved = localStorage.getItem('pypesim-theme-pref');
    if (saved === 'auto' || saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'auto';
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
  const [themePref, setThemePref] = useState<ThemePreference>(getInitialThemePreference);
  const [timeTheme, setTimeTheme] = useState<ThemeMode>(() => resolveTimeOfDayTheme());
  const theme: ThemeMode = themePref === 'auto' ? timeTheme : themePref;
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
  const [solverReady, setSolverReady] = useState<boolean>(false);
  const reqSeqRef = useRef<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem('pypesim-show-fit-pct', String(showFitContribution));
    } catch {
      // Ignore storage write errors
    }
  }, [showFitContribution]);

  // Keep time-of-day theme synced while app stays open or tab regains focus
  useEffect(() => {
    const syncTimeTheme = () => setTimeTheme(resolveTimeOfDayTheme());
    syncTimeTheme();
    const interval = window.setInterval(syncTimeTheme, 30_000);
    window.addEventListener('focus', syncTimeTheme);
    document.addEventListener('visibilitychange', syncTimeTheme);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncTimeTheme);
      document.removeEventListener('visibilitychange', syncTimeTheme);
    };
  }, []);

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('pypesim-theme-pref', themePref);
      localStorage.setItem('pypesim-theme', theme);
    } catch {
      // Ignore storage write errors
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#0f172a' : '#ffffff');
    }
  }, [theme, themePref]);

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
        setSolverReady(true);
      })
      .catch((err) => {
        if (err && err.name === 'AbortError') return;
        if (seq !== reqSeqRef.current) return;
        // Offline / fallback mode
        setResult(solveSimulation(simState));
        setSolverReady(true);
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
      <SplashScreen ready={solverReady} theme={theme} />
      {/* Top Bar (Strict 3-Zone Contract: Brand — Scenario Links — Primary Sim Controls) */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 py-1.5 flex items-center justify-between gap-2 sm:gap-6 transition-colors">
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          aria-label="PypeSim"
          title="PypeSim — Pipe Hydraulics & Compressible Flow Simulator"
          className="relative w-[76px] sm:w-[92px] h-[44px] sm:h-[52px] overflow-hidden flex items-center justify-center shrink-0 transition-opacity hover:opacity-90"
        >
          <img
            src={
              theme === 'dark'
                ? '/assets/aistudio/pypesim_logo_dark.png'
                : '/assets/aistudio/Gemini_Generated_Image_0d8ffbbe.png'
            }
            alt="PypeSim"
            className="w-[78px] sm:w-[94px] h-[78px] sm:h-[94px] max-w-none object-contain select-none pointer-events-none translate-y-[1px]"
          />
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

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <div
            role="group"
            aria-label="Theme mode"
            className="inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => setThemePref('auto')}
              aria-pressed={themePref === 'auto'}
              title={`Auto theme by time of day (Day 06:00–19:00 · Night 19:00–06:00). Active: ${
                timeTheme === 'dark' ? 'Night' : 'Day'
              }`}
              className={`px-1.5 sm:px-2 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                themePref === 'auto'
                  ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Auto</span>
            </button>
            <button
              type="button"
              onClick={() => setThemePref('light')}
              aria-label="Light Mode"
              aria-pressed={themePref === 'light'}
              title="Always Light Mode"
              className={`px-1.5 sm:px-2 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                themePref === 'light'
                  ? 'bg-white dark:bg-slate-950 text-amber-600 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Light</span>
            </button>
            <button
              type="button"
              onClick={() => setThemePref('dark')}
              aria-label="Dark Mode"
              aria-pressed={themePref === 'dark'}
              title="Always Dark Mode"
              className={`px-1.5 sm:px-2 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                themePref === 'dark'
                  ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Dark</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setResetToken((t) => t + 1)}
            aria-label="Reset simulation animation"
            className="px-2 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden min-[420px]:inline">Reset</span>
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-500 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span className="sm:hidden">Pause</span>
                <span className="hidden sm:inline">Pause Flow</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span className="sm:hidden">Play</span>
                <span className="hidden sm:inline">Play Flow</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Mobile / Tablet Quick Scenarios Strip */}
      <nav
        aria-label="Preset scenarios"
        className="lg:hidden bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 px-3 py-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300"
      >
        <span className="text-[10px] uppercase tracking-wide font-semibold text-slate-400 dark:text-slate-500 mr-0.5">
          Presets:
        </span>
        <button
          type="button"
          onClick={() => loadScenario('water')}
          className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 cursor-pointer"
        >
          Water
        </button>
        <button
          type="button"
          onClick={() => loadScenario('fanno')}
          className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 cursor-pointer"
        >
          Fanno Air
        </button>
        <button
          type="button"
          onClick={() => loadScenario('laminar')}
          className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 cursor-pointer"
        >
          Laminar
        </button>
        <button
          type="button"
          onClick={() => loadScenario('downhill')}
          className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 cursor-pointer"
        >
          Inverse Gravity
        </button>
      </nav>

      {/* Workspace Calibration Bar */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2.5 transition-colors">
        <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
          {/* Fluid Phase */}
          <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5">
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
                className={`px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer text-center ${
                  simState.phase === phase
                    ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="sm:hidden">{phase === 'liquid' ? 'Liquid' : 'Gas (Comp.)'}</span>
                <span className="hidden sm:inline">
                  {phase === 'liquid' ? 'Liquid (Incompressible)' : 'Gas (Compressible)'}
                </span>
              </button>
            ))}
          </div>

          {/* Gas Thermodynamic Model */}
          {simState.phase === 'gas' && (
            <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5">
              {(['isothermal', 'fanno'] as GasModel[]).map((model) => (
                <button
                  key={model}
                  type="button"
                  onClick={() => setSimState((prev) => ({ ...prev, gasModel: model }))}
                  className={`px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer text-center ${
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
          <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5">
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
                className={`px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer text-center ${
                  simState.solverMode === mode
                    ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="sm:hidden">
                  {mode === 'forward' ? 'Forward (Q→P₂)' : 'Inverse (P₂→Q)'}
                </span>
                <span className="hidden sm:inline">
                  {mode === 'forward' ? 'Forward (Q, P₁ → P₂)' : 'Inverse (P₁, P₂ → Q)'}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
          {/* Animation Speed */}
          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-300">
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
          <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5">
            {(['SI', 'IMP'] as UnitSystem[]).map((unitSys) => (
              <button
                key={unitSys}
                type="button"
                onClick={() => setSimState((prev) => ({ ...prev, units: unitSys }))}
                className={`px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer text-center ${
                  simState.units === unitSys
                    ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="sm:hidden">
                  {unitSys === 'SI' ? 'SI (bar, m, °C)' : 'Imperial (psi, ft)'}
                </span>
                <span className="hidden sm:inline">
                  {unitSys === 'SI' ? 'SI (bar, m, °C)' : 'Imperial (psi, ft, °F)'}
                </span>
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
            {showTutor ? 'Tutor: On' : 'Tutor: Off'}
          </button>

          <ReportExportMenu simState={simState} />
          <PWAInstallButton />
        </div>
      </div>

      {/* Mobile Sticky Section Jump Strip */}
      <div className="lg:hidden sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-3 py-1.5 grid grid-cols-4 gap-1.5 text-[11px] font-semibold">
        <a
          href="#section-controls"
          className="text-center py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-sky-700 dark:hover:text-sky-400"
        >
          Controls
        </a>
        <a
          href="#section-schematic"
          className="text-center py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-sky-700 dark:hover:text-sky-400"
        >
          Schematic
        </a>
        <a
          href="#section-charts"
          className="text-center py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-sky-700 dark:hover:text-sky-400"
        >
          Charts
        </a>
        <a
          href="#section-tutor"
          className="text-center py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-sky-700 dark:hover:text-sky-400"
        >
          Tutor
        </a>
      </div>

      {/* Main Content */}
      <div className="flex-1 px-3 sm:px-5 py-3 sm:py-3.5 space-y-3 max-w-[1680px] w-full mx-auto">
        {/* Alerts Banner */}
        {alerts.length > 0 && (
          <div className="space-y-2">
            {alerts.map((a, idx) => (
              <div
                key={idx}
                className={`px-3.5 py-2 rounded-lg border text-xs font-medium break-words ${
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
          <div id="section-controls" className="scroll-mt-12 min-w-0">
            <ControlSidebar
              state={simState}
              result={result}
              showFitContribution={showFitContribution}
              onToggleFitContribution={() => setShowFitContribution((s) => !s)}
              onChange={(updater) => setSimState(updater)}
            />
          </div>

          <div className="flex flex-col gap-3.5 min-w-0">
            <div id="section-schematic" className="scroll-mt-12 min-w-0">
              <PipeSchematic
                result={result}
                units={u}
                theme={theme}
                isPlaying={isPlaying}
                animSpeed={animSpeed}
                resetToken={resetToken}
              />
            </div>

            <div id="section-charts" className="scroll-mt-12 grid grid-cols-1 xl:grid-cols-[1.15fr_0.85fr] gap-3.5 min-w-0">
              <ProfileChart result={result} units={u} theme={theme} />
              <MoodyDiagram result={result} theme={theme} />
            </div>

            {showTutor && (
              <div id="section-tutor" className="scroll-mt-12 min-w-0">
                <LearningTutor
                  state={simState}
                  result={result}
                  tutorPayload={tutorPayload}
                  onApplyPreset={(updater) => setSimState(updater)}
                />
              </div>
            )}
          </div>
        </div>
      </div>
      <OfflineIndicator />
    </div>
  );
}
