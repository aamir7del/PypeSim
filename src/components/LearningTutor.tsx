import React, { useMemo, useState } from 'react';
import { BookOpen, Calculator, CheckCircle2, Compass, HelpCircle, XCircle } from 'lucide-react';
import {
  G,
  dpUnit,
  fmtP,
  getGasRspec,
  lenUnit,
  mToLen,
  mToSmall,
  pUnit,
  paToDisplay,
  rhoToDisplay,
  rhoUnit,
  smallUnit,
  velToDisplay,
  velUnit,
} from '../engine/units';
import { SimulationState, SolverResult, TutorPayload } from '../types/fluid';

export type LessonId = 'diameter' | 'laminar' | 'fittings' | 'elevation' | 'compressible';

interface LearningTutorProps {
  state: SimulationState;
  result: SolverResult;
  tutorPayload?: TutorPayload | null;
  onApplyPreset: (updater: (prev: SimulationState) => SimulationState) => void;
}

type TutorTab = 'derivation' | 'lessons' | 'practice';

interface LessonItem {
  id: LessonId;
  number: string;
  title: string;
  concept: string;
  formulaNote: string;
  watchFor: string;
  experiment: string;
  apply: (prev: SimulationState) => SimulationState;
}

const LESSONS: LessonItem[] = [
  {
    id: 'diameter',
    number: '01',
    title: 'Velocity-Squared & Pipe Diameter Scaling',
    concept:
      'Friction pressure drop scales with velocity squared (v²) and inversely with the fifth power of diameter (1/D⁵) for a fixed volumetric flow rate.',
    formulaNote: 'ΔP_f = f · (L/D) · (ρ v² / 2)  ∝  Q² / D⁵',
    watchFor:
      'Watch the Total ΔP KPI card and the Axial Pressure slope as you change pipe size or flow rate.',
    experiment:
      'Load this 2" water line, note Straight-Pipe ΔP, then switch Nominal Size in Panel 3 from 2" to 3" (or double the Flow Rate). Observe how dramatically ΔP drops or quadruples.',
    apply: (prev) => ({
      ...prev,
      phase: 'liquid',
      solverMode: 'forward',
      liquidPreset: 'water20',
      rho: 998.2,
      mu: 0.001002,
      tempK: 293.15,
      p1: 4.0 * 1e5,
      flowUnit: 'm3h',
      flowDisplayVal: 18,
      pipeStd: 'sch40',
      pipeSizeIdx: 5, // 2"
      roughnessPreset: '0.045',
      roughness: 0.000045,
      segments: [{ id: 1, length: 50, dz: 0 }],
      nextSegId: 2,
      fittings: [],
      nextFitId: 1,
    }),
  },
  {
    id: 'laminar',
    number: '02',
    title: 'Laminar vs. Turbulent & Roughness Independence',
    concept:
      'Below Re = 2300, viscous forces damp out wall eddies so f = 64/Re and wall roughness (ε) has zero effect. Above Re = 4000, roughness governs f via Colebrook-White.',
    formulaNote: 'Laminar: f = 64 / Re   |   Turbulent: 1/√f = −2 log₁₀(ε/3.7D + 2.51/(Re√f))',
    watchFor:
      'Look at the parabolic vs. flat particle velocity profile in the Pipe Schematic and the operating point on the Moody Diagram.',
    experiment:
      'With 85% Glycerol in laminar flow, drag the Roughness (ε) slider in Panel 3—notice f does not move! Then increase flow rate until Re crosses 4000.',
    apply: (prev) => ({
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
      pipeStd: 'sch40',
      pipeSizeIdx: 5, // 2"
      roughnessPreset: '0.045',
      roughness: 0.000045,
      segments: [{ id: 1, length: 25, dz: 0 }],
      nextSegId: 2,
      fittings: [],
      nextFitId: 1,
    }),
  },
  {
    id: 'fittings',
    number: '03',
    title: 'Minor Losses & Equivalent Length (L_eq)',
    concept:
      'Valves, elbows, and tees create local turbulence and separation losses modeled as an equivalent straight-pipe length L_eq = (L/D)·D or K·D/f.',
    formulaNote: 'L_total = L_pipe + Σ L_eq   |   L_eq = (L/D) · D',
    watchFor:
      'Observe the sharp step drops in Pressure P(x) at each fitting location in the Axial Profile chart.',
    experiment:
      'This short 10 m run contains a Globe Valve (L/D = 340). Compare Fittings ΔP vs Straight-Pipe ΔP, then swap the Globe Valve for a Full-Bore Ball Valve (L/D = 3).',
    apply: (prev) => ({
      ...prev,
      phase: 'liquid',
      solverMode: 'forward',
      liquidPreset: 'water20',
      rho: 998.2,
      mu: 0.001002,
      tempK: 293.15,
      p1: 4.0 * 1e5,
      flowUnit: 'm3h',
      flowDisplayVal: 16,
      pipeStd: 'sch40',
      pipeSizeIdx: 5,
      roughnessPreset: '0.045',
      roughness: 0.000045,
      segments: [{ id: 1, length: 10, dz: 0 }],
      nextSegId: 2,
      fittings: [
        { id: 1, typeId: 'globe_valve', qty: 1, segId: 1, customLeq: 5 },
        { id: 2, typeId: 'elbow90_std', qty: 2, segId: 1, customLeq: 5 },
      ],
      nextFitId: 3,
    }),
  },
  {
    id: 'elevation',
    number: '04',
    title: 'Hydrostatic Elevation Head (Δz) & Cavitation Risk',
    concept:
      'Uphill piping requires static head ρ·g·Δz even at zero flow. Downhill runs recover static pressure, which can offset friction losses.',
    formulaNote: 'ΔP_elev = ρ · g · Δz   |   P₂ = P₁ − ΔP_friction − ρ · g · Δz',
    watchFor:
      'Watch the elevation incline in the Pipe Schematic and compare Elevation ΔP against Pipe ΔP.',
    experiment:
      'Increase Segment #1 Δz from +15 m to +35 m until P₂ drops below zero (cavitation/flashing alert). Then try a negative Δz (-15 m) to observe gravity recovery.',
    apply: (prev) => ({
      ...prev,
      phase: 'liquid',
      solverMode: 'forward',
      liquidPreset: 'water20',
      rho: 998.2,
      mu: 0.001002,
      tempK: 293.15,
      p1: 2.5 * 1e5,
      flowUnit: 'm3h',
      flowDisplayVal: 12,
      pipeStd: 'sch40',
      pipeSizeIdx: 5,
      roughnessPreset: '0.045',
      roughness: 0.000045,
      segments: [
        { id: 1, length: 30, dz: 15 },
        { id: 2, length: 20, dz: 0 },
      ],
      nextSegId: 3,
      fittings: [{ id: 1, typeId: 'check_valve', qty: 1, segId: 1, customLeq: 5 }],
      nextFitId: 2,
    }),
  },
  {
    id: 'compressible',
    number: '05',
    title: 'Compressible Gas Expansion & Choked Flow',
    concept:
      'As gas pressure falls along the pipe, density drops and velocity accelerates (v₂ > v₁) to conserve mass flux ṁ/A. Flow cannot exceed the sonic choking limit.',
    formulaNote: 'Isothermal: Ma_max = 1/√k   |   Adiabatic Fanno: Ma_max = 1.0 at L*',
    watchFor:
      'Watch the accelerating particles in the schematic, the curved nonlinear P(x) drop, and the red Ma(x) curve approaching the sonic limit.',
    experiment:
      'Toggle between Isothermal Gas and Adiabatic (Fanno) in the calibration bar, then slowly reduce mass flow from 950 kg/h until L* exceeds L_total and choking clears.',
    apply: (prev) => ({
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
      flowDisplayVal: 820,
      pipeStd: 'sch40',
      pipeSizeIdx: 2, // 1"
      roughnessPreset: '0.045',
      roughness: 0.000045,
      segments: [{ id: 1, length: 40, dz: 0 }],
      nextSegId: 2,
      fittings: [{ id: 1, typeId: 'elbow90_std', qty: 2, segId: 1, customLeq: 5 }],
      nextFitId: 2,
    }),
  },
];

interface PracticeQuestion {
  id: string;
  prompt: string;
  hint: string;
  kind: 'numeric' | 'choice';
  choices?: string[];
  correctChoice?: number;
  expectedValue?: number;
  unitLabel?: string;
  tolerancePct?: number;
  explanation: string;
}

export const LearningTutor: React.FC<LearningTutorProps> = ({
  state,
  result: r,
  tutorPayload,
  onApplyPreset,
}) => {
  const [activeTab, setActiveTab] = useState<TutorTab>('derivation');
  const [activeLessonId, setActiveLessonId] = useState<LessonId>('diameter');
  const [questionIdx, setQuestionIdx] = useState<number>(0);
  const [userAnswer, setUserAnswer] = useState<string>('');
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [checkedState, setCheckedState] = useState<'idle' | 'correct' | 'incorrect'>('idle');
  const [showHint, setShowHint] = useState<boolean>(false);

  const u = state.units;

  // Dynamic live insight summarizing what currently dominates the physics
  const liveInsight = useMemo(() => {
    const absPipe = Math.abs(r.dpPipe);
    const absFit = Math.abs(r.dpFit);
    const absElev = Math.abs(r.dpElev);
    const sumMag = Math.max(1e-6, absPipe + absFit + absElev);
    const pipePct = (absPipe / sumMag) * 100;
    const fitPct = (absFit / sumMag) * 100;
    const elevPct = (absElev / sumMag) * 100;

    if (r.choked) {
      return `Sonic choking active: ${
        r.gasModel === 'fanno'
          ? 'Adiabatic Fanno Mach number reached 1.0'
          : `Isothermal Mach limit 1/√k = ${r.maCrit?.toFixed(3)} reached`
      } before the pipe exit. Further downstream pressure reduction cannot increase mass flow.`;
    }
    if (r.regime.key === 'laminar') {
      return `Laminar regime (Re = ${Math.round(r.Re)} < 2300): friction factor f = 64/Re = ${r.f.toFixed(
        4
      )} depends only on Reynolds number, not pipe wall roughness ε.`;
    }
    if (r.phase === 'gas' && r.v2 / Math.max(1e-6, r.v1) > 1.15) {
      return `Compressible expansion: gas density dropped from ${rhoToDisplay(r.rho1, u).toFixed(
        2
      )} to ${rhoToDisplay(r.rho2, u).toFixed(2)} ${rhoUnit(u)}, accelerating velocity ${(
        r.v2 / Math.max(1e-6, r.v1)
      ).toFixed(2)}× along the pipe.`;
    }
    if (elevPct >= pipePct && elevPct >= fitPct && absElev > 100) {
      return `Elevation-dominated system: static head accounts for ${elevPct.toFixed(
        0
      )}% of pressure change (${r.dpElev >= 0 ? 'uphill static load' : 'downhill gravity recovery'}).`;
    }
    if (fitPct > pipePct) {
      return `Fittings-dominated system: minor losses contribute ${fitPct.toFixed(
        0
      )}% of pressure change (${mToLen(r.totalFitLeq, u).toFixed(1)} ${lenUnit(
        u
      )} of equivalent length).`;
    }
    return `Friction-dominated turbulent pipe run: straight-pipe wall friction contributes ${pipePct.toFixed(
      0
    )}% of pressure change (f = ${r.f.toFixed(4)} at ε/D = ${r.relRough.toExponential(2)}).`;
  }, [r, u]);

  // Dynamic practice questions anchored to the live simulation state
  const questions: PracticeQuestion[] = useMemo(() => {
    const absRe = r.Re;
    const dpFricBar = paToDisplay(r.dpPipe + r.dpFit, u);
    const v1Disp = velToDisplay(r.v1, u);
    const ratioElev = Math.abs(r.dpElev) / Math.max(1, Math.abs(r.dpTotal));

    return [
      {
        id: 'calc_re',
        prompt: `For the current pipe (D = ${mToSmall(r.D, u).toFixed(2)} ${smallUnit(
          u
        )}, v₁ = ${v1Disp.toFixed(2)} ${velUnit(u)}), compute the Reynolds number Re = ρ·v·D / μ.`,
        hint: `Convert D to meters (${r.D.toFixed(4)} m), ρ₁ = ${r.rho1.toFixed(
          2
        )} kg/m³, v₁ = ${r.v1.toFixed(3)} m/s, μ = ${state.mu.toExponential(
          3
        )} Pa·s, then evaluate (ρ·v·D)/μ.`,
        kind: 'numeric',
        expectedValue: absRe,
        unitLabel: 'dimensionless',
        tolerancePct: 5,
        explanation: `Re = (${r.rho1.toFixed(2)} × ${r.v1.toFixed(3)} × ${r.D.toFixed(
          4
        )}) / ${state.mu.toExponential(3)} = ${
          absRe >= 10000 ? absRe.toExponential(2) : Math.round(absRe)
        } (${r.regime.label} regime).`,
      },
      {
        id: 'scaling_q',
        prompt:
          'In fully turbulent incompressible pipe flow (constant f), if you double the volumetric flow rate (2× Q) through the same pipe, by what factor does friction pressure drop (ΔP_f) change?',
        hint: 'Look at the velocity term in the Darcy-Weisbach equation: ΔP_f = f · (L/D) · (ρ v² / 2).',
        kind: 'choice',
        choices: ['2× (doubles)', '4× (quadruples)', '8× (octuples)', '1.41× (square root)'],
        correctChoice: 1,
        explanation:
          'Since velocity v = Q/A doubles and ΔP_f ∝ v², friction pressure drop increases by 2² = 4×.',
      },
      {
        id: 'calc_dp_total',
        prompt: `Based on the current parameters, what is the total friction pressure drop (Pipe + Fittings, excluding elevation) in ${dpUnit(
          u
        )}?`,
        hint: `Sum Straight-Pipe ΔP (${fmtP(r.dpPipe, u)} ${dpUnit(u)}) and Fittings ΔP (${fmtP(
          r.dpFit,
          u
        )} ${dpUnit(u)}), or evaluate f·(L_total/D)·(ρv²/2).`,
        kind: 'numeric',
        expectedValue: dpFricBar,
        unitLabel: dpUnit(u),
        tolerancePct: 6,
        explanation: `L_total = ${mToLen(r.totalLeq, u).toFixed(2)} ${lenUnit(
          u
        )}. Pipe ΔP (${fmtP(r.dpPipe, u)}) + Fittings ΔP (${fmtP(
          r.dpFit,
          u
        )}) = ${dpFricBar.toFixed(3)} ${dpUnit(u)}.`,
      },
      {
        id: 'laminar_rough',
        prompt:
          'If flow is strictly laminar (Re < 2300) and you replace a rough cast-iron pipe with smooth electropolished tubing of the exact same inner diameter, how does Darcy friction factor f change?',
        hint: 'Check the laminar friction formula: f = 64 / Re.',
        kind: 'choice',
        choices: [
          'It drops significantly because ε/D is smaller',
          'It stays identical (f = 64/Re is independent of roughness)',
          'It increases due to boundary layer thinning',
        ],
        correctChoice: 1,
        explanation:
          'In laminar flow, fluid layers slide smoothly and wall roughness elements remain buried inside the viscous flow; f = 64/Re does not depend on ε/D.',
      },
      {
        id: 'elev_sign',
        prompt:
          ratioElev > 0.01
            ? `Right now, elevation Δz = ${mToLen(r.totalDz, u).toFixed(1)} ${lenUnit(
                u
              )}. What is the magnitude of the static elevation ΔP_elev = |ρ·g·Δz| in ${dpUnit(
                u
              )}?`
            : `If you raise the pipe outlet by Δz = +${u === 'SI' ? '10 m' : '32.8 ft'} for water (ρ = 998.2 kg/m³), how much static pressure head ρ·g·Δz is required in ${dpUnit(
                u
              )}?`,
        hint:
          ratioElev > 0.01
            ? `Evaluate ρ₁ (${r.rho1.toFixed(1)} kg/m³) × 9.80665 m/s² × |${r.totalDz.toFixed(
                2
              )} m|, then convert Pa to ${dpUnit(u)}.`
            : u === 'SI'
              ? 'Use 998.2 × 9.80665 × 10 Pa, and divide by 100,000 Pa/bar.'
              : 'Use 998.2 × 9.80665 × 10 Pa (= 97,890 Pa) and divide by 6,894.76 Pa/psi.',
        kind: 'numeric',
        expectedValue:
          ratioElev > 0.01
            ? paToDisplay(Math.abs(r.dpElev), u)
            : paToDisplay(97890, u),
        unitLabel: dpUnit(u),
        tolerancePct: 5,
        explanation:
          ratioElev > 0.01
            ? `|ΔP_elev| = ${paToDisplay(Math.abs(r.dpElev), u).toFixed(3)} ${dpUnit(u)}.`
            : `998.2 × 9.80665 × 10 = 97,890 Pa ≈ ${paToDisplay(97890, u).toFixed(
                2
              )} ${dpUnit(u)}.`,
      },
    ];
  }, [r, state.mu, u]);

  const activeInsight = tutorPayload?.liveInsight ?? liveInsight;
  const activeQuestions = tutorPayload?.questions?.length ? tutorPayload.questions : questions;
  const currentQ = activeQuestions[questionIdx % activeQuestions.length];

  const handleCheck = () => {
    if (currentQ.kind === 'choice') {
      if (selectedChoice === null) return;
      setCheckedState(selectedChoice === currentQ.correctChoice ? 'correct' : 'incorrect');
    } else {
      const val = parseFloat(userAnswer);
      if (!Number.isFinite(val) || currentQ.expectedValue === undefined) return;
      const target = currentQ.expectedValue;
      const tol = ((currentQ.tolerancePct ?? 5) / 100) * Math.max(1e-6, Math.abs(target));
      setCheckedState(Math.abs(val - target) <= tol ? 'correct' : 'incorrect');
    }
  };

  const nextQuestion = () => {
    setQuestionIdx((i) => (i + 1) % activeQuestions.length);
    setUserAnswer('');
    setSelectedChoice(null);
    setCheckedState('idle');
    setShowHint(false);
  };

  // Precompute values for live derivation steps
  const areaCm2 = r.A * (u === 'SI' ? 1e4 : 1550.0031);
  const qDynPa = 0.5 * r.rho1 * r.v1 * r.v1;
  const Rspec = getGasRspec(state.mw);

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden transition-colors">
      {/* Header + Mode Tabs */}
      <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
          <span className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
            Pressure Drop Learning Tutor
          </span>
          <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">·</span>
          <span className="text-[11.5px] text-slate-600 dark:text-slate-300 hidden sm:inline">
            Live worked equations, guided experiments &amp; self-checks
          </span>
        </div>

        <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto bg-slate-200/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5">
          <button
            type="button"
            onClick={() => setActiveTab('derivation')}
            className={`px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'derivation'
                ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Calculator className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Step Math</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('lessons')}
            className={`px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'lessons'
                ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Lessons</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('practice')}
            className={`px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded transition-colors inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'practice'
                ? 'bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Quiz</span>
          </button>
        </div>
      </div>

      {/* Live Physical Insight Callout */}
      <div className="px-4 py-2 bg-sky-50/70 dark:bg-sky-950/40 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong className="font-semibold text-sky-900 dark:text-sky-300">Physical Insight:</strong>{' '}
          {activeInsight}
        </span>
      </div>

      {/* Tab Content */}
      <div className="p-4">
        {activeTab === 'derivation' && (
          tutorPayload?.steps?.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
              {tutorPayload.steps.map((step) => (
                <div
                  key={step.title}
                  className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col justify-between"
                >
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {step.title}
                    </div>
                    <div className="font-mono text-[11px] text-slate-900 dark:text-slate-100 mt-1.5 font-medium">
                      {step.formula}
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 mt-2 space-y-1">
                      {step.lines.map((line, i) => (
                        <div key={i}>{line}</div>
                      ))}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                    {step.note}
                  </div>
                </div>
              ))}
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
            {/* Step 1: Geometry & Velocity */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  01. Area &amp; Velocity
                </div>
                <div className="font-mono text-[11.5px] text-slate-900 dark:text-slate-100 mt-1.5 font-medium">
                  A = πD² / 4 · v₁ = ṁ / (ρ₁A)
                </div>
                <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 mt-2 space-y-1">
                  <div>
                    D = {mToSmall(r.D, u).toFixed(2)} {smallUnit(u)}
                  </div>
                  <div>
                    A = {areaCm2.toFixed(2)} {u === 'SI' ? 'cm²' : 'in²'}
                  </div>
                  <div>
                    v₁ = {velToDisplay(r.v1, u).toFixed(2)} {velUnit(u)}
                  </div>
                  {r.phase === 'gas' && (
                    <div className="text-teal-700 dark:text-teal-400">
                      v₂ = {velToDisplay(r.v2, u).toFixed(2)} {velUnit(u)} (expanded)
                    </div>
                  )}
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                Mass flux G = {r.G_flux.toFixed(1)} kg/(m²·s) stays constant along the pipe.
              </div>
            </div>

            {/* Step 2: Reynolds Number */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  02. Reynolds Number
                </div>
                <div className="font-mono text-[11.5px] text-slate-900 dark:text-slate-100 mt-1.5 font-medium">
                  Re = (ρ · v · D) / μ = (G · D) / μ
                </div>
                <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 mt-2 space-y-1">
                  <div>
                    μ = {(state.mu * 1000).toPrecision(3)} cP ({state.mu.toExponential(2)} Pa·s)
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Re = {r.Re >= 10000 ? r.Re.toExponential(2) : Math.round(r.Re)}
                  </div>
                  <div>
                    Regime:{' '}
                    <span className="font-semibold text-sky-700 dark:text-sky-400">{r.regime.label}</span>
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                {r.Re < 2300
                  ? 'Re < 2300: Viscous forces dominate (laminar).'
                  : r.Re <= 4000
                    ? '2300 ≤ Re ≤ 4000: Unstable transitional zone.'
                    : 'Re > 4000: Inertial eddies dominate (turbulent).'}
              </div>
            </div>

            {/* Step 3: Friction Factor */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  03. Friction Factor (f)
                </div>
                <div className="font-mono text-[11px] text-slate-900 dark:text-slate-100 mt-1.5 font-medium">
                  {r.regime.key === 'laminar'
                    ? 'f = 64 / Re'
                    : r.regime.key === 'transitional'
                      ? 'f = Hermite(64/Re, Colebrook)'
                      : '1/√f = −2 log₁₀(ε/3.7D + 2.51/Re√f)'}
                </div>
                <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 mt-2 space-y-1">
                  <div>ε = {mToSmall(state.roughness, u).toFixed(4)} {smallUnit(u)}</div>
                  <div>ε/D = {r.relRough.toExponential(2)}</div>
                  <div className="font-semibold text-sky-700 dark:text-sky-400">f = {r.f.toFixed(4)}</div>
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                Plotted live as the red marker on the Moody diagram above.
              </div>
            </div>

            {/* Step 4: Equivalent Length */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  04. Equivalent Length
                </div>
                <div className="font-mono text-[11.5px] text-slate-900 dark:text-slate-100 mt-1.5 font-medium">
                  L_total = L_pipe + Σ L_eq
                </div>
                <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 mt-2 space-y-1">
                  <div>
                    L_pipe = {mToLen(r.totalPipeLen, u).toFixed(2)} {lenUnit(u)}
                  </div>
                  <div>
                    L_fit = {mToLen(r.totalFitLeq, u).toFixed(2)} {lenUnit(u)}
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    L_total = {mToLen(r.totalLeq, u).toFixed(2)} {lenUnit(u)}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                Fittings use Crane TP-410 L_eq = (L/D)·D or L_eq = K·D/f.
              </div>
            </div>

            {/* Step 5: Pressure Drop Synthesis */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/60 dark:bg-slate-800/50 flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  05. Pressure Drop ΔP
                </div>
                <div className="font-mono text-[11px] text-slate-900 dark:text-slate-100 mt-1.5 font-medium">
                  {r.phase === 'liquid'
                    ? 'ΔP = f(L_tot/D)(ρv²/2) + ρgΔz'
                    : r.gasModel === 'fanno'
                      ? 'RK4 Fanno ODE + Δz'
                      : 'RK4 Isothermal ODE + Δz'}
                </div>
                <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 mt-2 space-y-1">
                  {r.phase === 'liquid' ? (
                    <div>½ρv² = {(qDynPa / 1000).toFixed(2)} kPa</div>
                  ) : (
                    <div>R_spec = {Rspec.toFixed(1)} J/(kg·K)</div>
                  )}
                  <div>
                    ΔP_pipe: {fmtP(r.dpPipe, u)} · Fit: {fmtP(r.dpFit, u)}
                  </div>
                  <div>
                    ΔP_elev: {fmtP(r.dpElev, u)} {dpUnit(u)}
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Total ΔP = {fmtP(r.dpTotal, u)} {dpUnit(u)}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                {state.solverMode === 'inverse'
                  ? 'Inverse mode bisects ṁ until calculated P₂ matches target P₂.'
                  : r.phase === 'gas'
                    ? 'Stepwise RK4 integration tracks local ρ(x), v(x), and Ma(x).'
                    : `Total hydraulic head loss = ${mToLen(
                        r.dpTotal / (Math.max(1, r.rho1) * G),
                        u
                      ).toFixed(2)} ${lenUnit(u)}.`}
              </div>
            </div>
          </div>
          )
        )}

        {activeTab === 'lessons' && (
          <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-4 items-start">
            <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
              {LESSONS.map((lesson) => {
                const isActive = lesson.id === activeLessonId;
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => setActiveLessonId(lesson.id)}
                    className={`w-full text-left px-3 py-2.5 border-b last:border-b-0 border-slate-200 dark:border-slate-800 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="text-[10.5px] font-mono font-semibold text-slate-400 dark:text-slate-500">
                      Lesson {lesson.number}
                    </div>
                    <div className="text-xs font-semibold mt-0.5">{lesson.title}</div>
                  </button>
                );
              })}
            </div>

            {(() => {
              const activeLesson =
                LESSONS.find((l) => l.id === activeLessonId) || LESSONS[0];
              return (
                <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-slate-50/50 dark:bg-slate-800/40 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-mono font-semibold text-sky-700 dark:text-sky-400">
                        Lesson {activeLesson.number}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {activeLesson.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplyPreset(activeLesson.apply)}
                      className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Load Lesson in Simulator
                    </button>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {activeLesson.concept}
                  </p>

                  <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded px-3 py-2 font-mono text-xs text-slate-900 dark:text-sky-300">
                    {activeLesson.formulaNote}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                        What to Watch
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {activeLesson.watchFor}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                        Try This Experiment
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {activeLesson.experiment}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {activeTab === 'practice' && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-slate-50/50 dark:bg-slate-800/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                Challenge {(questionIdx % activeQuestions.length) + 1} of {activeQuestions.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowHint((h) => !h)}
                  className="px-2.5 py-1 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  {showHint ? 'Hide Hint' : 'Show Hint'}
                </button>
                <button
                  type="button"
                  onClick={nextQuestion}
                  className="px-2.5 py-1 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Next Question
                </button>
              </div>
            </div>

            <p className="text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-slate-100">
              {currentQ.prompt}
            </p>

            {showHint && (
              <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded px-3 py-2 text-xs text-slate-600 dark:text-slate-300 font-mono">
                Hint: {currentQ.hint}
              </div>
            )}

            {currentQ.kind === 'numeric' ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  step="any"
                  placeholder={`Enter value (${currentQ.unitLabel})`}
                  value={userAnswer}
                  onChange={(e) => {
                    setUserAnswer(e.target.value);
                    setCheckedState('idle');
                  }}
                  className="w-full sm:w-56 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-600 dark:focus:border-sky-400"
                />
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {currentQ.unitLabel}
                </span>
                <button
                  type="button"
                  onClick={handleCheck}
                  className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-semibold rounded transition-colors cursor-pointer"
                >
                  Check Answer
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {currentQ.choices?.map((ch, idx) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        setSelectedChoice(idx);
                        setCheckedState('idle');
                      }}
                      className={`text-left px-3 py-2 rounded border text-xs font-medium transition-colors cursor-pointer ${
                        selectedChoice === idx
                          ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-500 dark:border-sky-400 text-sky-900 dark:text-sky-200'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleCheck}
                  className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-semibold rounded transition-colors cursor-pointer"
                >
                  Check Answer
                </button>
              </div>
            )}

            {checkedState !== 'idle' && (
              <div
                className={`px-3 py-2 rounded border text-xs flex items-start gap-2 ${
                  checkedState === 'correct'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800/80 text-emerald-900 dark:text-emerald-200'
                    : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800/80 text-amber-900 dark:text-amber-200'
                }`}
              >
                {checkedState === 'correct' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-semibold">
                    {checkedState === 'correct' ? 'Correct: ' : 'Not quite: '}
                  </span>
                  <span className="font-mono">{currentQ.explanation}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
