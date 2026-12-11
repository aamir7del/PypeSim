export type FluidPhase = 'liquid' | 'gas';
export type GasModel = 'isothermal' | 'fanno';
export type SolverMode = 'forward' | 'inverse';
export type UnitSystem = 'SI' | 'IMP';
export type ThemeMode = 'light' | 'dark';
export type ThemePreference = 'auto' | ThemeMode;
export type PipeStandard = 'sch40' | 'sch80' | 'bpe' | 'custom';
export type FlowRateUnit =
  | 'kgs'
  | 'kgh'
  | 'lbh'
  | 'm3h'
  | 'lpm'
  | 'gpm'
  | 'acfm'
  | 'scfm'
  | 'sm3h'
  | 'nm3h';

export interface LiquidPreset {
  id: string;
  name: string;
  rho: number; // kg/m3
  mu: number; // Pa·s
  tempC: number;
}

export interface GasPreset {
  id: string;
  name: string;
  mw: number; // g/mol (kg/kmol)
  k: number; // Cp/Cv
  z: number; // Compressibility factor
  mu: number; // Pa·s
  tempC: number;
}

export interface PipeSizeRow {
  label: string;
  od: number; // mm
  wall: number; // mm
}

export interface RoughnessPreset {
  id: string;
  label: string;
  roughnessMm: number;
}

export type FittingCalcMode = 'LD' | 'K' | 'custom';

export type FittingIconKind =
  | 'elbow90'
  | 'elbow45'
  | 'tee'
  | 'valve_diaph'
  | 'valve_ball'
  | 'valve_gate'
  | 'valve_globe'
  | 'check'
  | 'reducer'
  | 'expander'
  | 'custom';

export interface FittingDefinition {
  id: string;
  name: string;
  mode: FittingCalcMode;
  ld: number;
  k: number;
  icon: FittingIconKind;
}

export interface PipeSegment {
  id: number;
  length: number; // m
  dz: number; // m (+ uphill, - downhill)
}

export interface PipeFittingItem {
  id: number;
  typeId: string;
  qty: number;
  segId: number;
  customLeq: number; // m per item
}

export interface ComputedFitting extends PipeFittingItem {
  calc: {
    def: FittingDefinition;
    qty: number;
    singleLeq: number;
    totalLeq: number;
    singleK: number;
    totalK: number;
    singleLD: number;
    totalLD: number;
    dp?: number;
  };
}

export interface ComputedSegment {
  idx: number;
  id: number;
  L: number;
  dz: number;
  xStart: number;
  xEnd: number;
  zStart: number;
  zEnd: number;
  sinTheta: number;
  fittings: ComputedFitting[];
  leqFit: number;
}

export interface ProfilePoint {
  x: number;
  z: number;
  P: number;
  v: number;
  T: number;
  rho: number;
  ma: number;
}

export type FlowRegimeKey = 'laminar' | 'transitional' | 'turbulent';

export interface FlowRegimeInfo {
  key: FlowRegimeKey;
  label: string;
}

export type InverseNote = 'ok' | 'choked_outlet' | 'insufficient_pressure' | 'zero_flow';

export interface SimulationState {
  phase: FluidPhase;
  gasModel: GasModel;
  solverMode: SolverMode;
  units: UnitSystem;

  p1: number; // Pa abs
  p2Target: number; // Pa abs
  flowUnit: FlowRateUnit;
  flowDisplayVal: number;

  liquidPreset: string;
  gasPreset: string;
  rho: number; // kg/m3
  mu: number; // Pa·s
  tempK: number; // K
  mw: number; // kg/kmol
  k: number; // Cp/Cv
  z: number; // Compressibility factor

  pipeStd: PipeStandard;
  pipeSizeIdx: number;
  customID: number; // m
  roughnessPreset: string;
  roughness: number; // m

  segments: PipeSegment[];
  nextSegId: number;

  fittings: PipeFittingItem[];
  nextFitId: number;
}

export interface SolverResult {
  phase: FluidPhase;
  gasModel: GasModel | null;
  mdot: number;
  G_flux: number;
  D: number;
  A: number;
  relRough: number;
  Re: number;
  f: number;
  regime: FlowRegimeInfo;
  P1: number;
  P2: number;
  v1: number;
  v2: number;
  T1: number;
  T2: number;
  rho1: number;
  rho2: number;
  ma1: number;
  ma2: number;
  maCrit: number | null;
  dpTotal: number;
  dpPipe: number;
  dpFit: number;
  dpElev: number;
  totalPipeLen: number;
  totalFitLeq: number;
  totalLeq: number;
  totalDz: number;
  choked: boolean;
  chokedAtOutlet?: boolean;
  chokeX: number | null;
  lStar: number | null;
  vacuumRisk: boolean;
  inverseNote?: InverseNote;
  p2Backpressure?: number;
  segData: ComputedSegment[];
  profile: ProfilePoint[];
}

export interface TutorStep {
  title: string;
  formula: string;
  lines: string[];
  note: string;
}

export interface TutorQuestion {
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

export interface TutorPayload {
  liveInsight: string;
  steps: TutorStep[];
  questions: TutorQuestion[];
}
