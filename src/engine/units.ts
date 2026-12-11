import { FlowRateUnit, FluidPhase, SimulationState, SolverResult, UnitSystem } from '../types/fluid';
import { PIPE_TABLES } from '../data/presets';

export const G = 9.80665;
export const R_UNIV = 8314.462618; // J / (kmol·K)
export const P_ATM = 101325; // Pa
export const T_STD_GAS = 288.15; // 15 °C (Sm3/h)
export const T_STD_US = 288.705556; // 60 °F (SCFM)
export const T_NORM_GAS = 273.15; // 0 °C (Nm3/h)

export function paToDisplay(pa: number, units: UnitSystem): number {
  return units === 'SI' ? pa / 1e5 : pa / 6894.757293;
}

export function displayToPa(val: number, units: UnitSystem): number {
  return units === 'SI' ? val * 1e5 : val * 6894.757293;
}

export function pUnit(units: UnitSystem): string {
  return units === 'SI' ? 'bar(a)' : 'psia';
}

export function dpUnit(units: UnitSystem): string {
  return units === 'SI' ? 'bar' : 'psi';
}

export function mToLen(m: number, units: UnitSystem): number {
  return units === 'SI' ? m : m * 3.280839895;
}

export function lenToM(val: number, units: UnitSystem): number {
  return units === 'SI' ? val : val / 3.280839895;
}

export function lenUnit(units: UnitSystem): string {
  return units === 'SI' ? 'm' : 'ft';
}

export function mToSmall(m: number, units: UnitSystem): number {
  return units === 'SI' ? m * 1000 : m * 39.37007874;
}

export function smallToM(val: number, units: UnitSystem): number {
  return units === 'SI' ? val / 1000 : val / 39.37007874;
}

export function smallUnit(units: UnitSystem): string {
  return units === 'SI' ? 'mm' : 'in';
}

export function kToTemp(K: number, units: UnitSystem): number {
  return units === 'SI' ? K - 273.15 : ((K - 273.15) * 9) / 5 + 32;
}

export function tempToK(val: number, units: UnitSystem): number {
  return units === 'SI' ? val + 273.15 : ((val - 32) * 5) / 9 + 273.15;
}

export function tempUnit(units: UnitSystem): string {
  return units === 'SI' ? '°C' : '°F';
}

export function velToDisplay(ms: number, units: UnitSystem): number {
  return units === 'SI' ? ms : ms * 3.280839895;
}

export function velUnit(units: UnitSystem): string {
  return units === 'SI' ? 'm/s' : 'ft/s';
}

export function rhoToDisplay(rho: number, units: UnitSystem): number {
  return units === 'SI' ? rho : rho * 0.0624279606;
}

export function displayToRho(val: number, units: UnitSystem): number {
  return units === 'SI' ? val : val / 0.0624279606;
}

export function rhoUnit(units: UnitSystem): string {
  return units === 'SI' ? 'kg/m³' : 'lb/ft³';
}

export function fmtP(pa: number, units: UnitSystem): string {
  const v = paToDisplay(pa, units);
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 100) return v.toFixed(1);
  if (Math.abs(v) >= 10) return v.toFixed(2);
  return v.toFixed(3);
}

export function fmtNum(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1e5 || (Math.abs(v) > 0 && Math.abs(v) < 1e-3)) {
    return v.toExponential(2);
  }
  return v.toFixed(digits);
}

export function getPipeDimensions(state: Pick<SimulationState, 'pipeStd' | 'pipeSizeIdx' | 'customID'>) {
  if (state.pipeStd === 'custom') {
    const id = Math.max(0.0005, state.customID);
    return { id, od: id * 1.15, wall: id * 0.075 };
  }
  const tbl = PIPE_TABLES[state.pipeStd];
  const row = tbl[Math.min(state.pipeSizeIdx, tbl.length - 1)];
  const od = row.od / 1000;
  const wall = row.wall / 1000;
  return { id: (row.od - 2 * row.wall) / 1000, od, wall };
}

export function getGasRspec(mw: number): number {
  return R_UNIV / Math.max(1, mw);
}

export function getDensityAt(
  phase: FluidPhase,
  P: number,
  T: number,
  rhoLiquid: number,
  mw: number,
  z: number
): number {
  if (phase === 'liquid') return Math.max(1, rhoLiquid);
  return Math.max(1e-6, P / (Math.max(0.1, z) * getGasRspec(mw) * Math.max(50, T)));
}

export function getSpeedOfSound(k: number, z: number, mw: number, T: number): number {
  return Math.sqrt(Math.max(1.001, k) * Math.max(0.1, z) * getGasRspec(mw) * Math.max(50, T));
}

export function flowDisplayToMassRate(
  val: number,
  unit: FlowRateUnit,
  phase: FluidPhase,
  P1: number,
  T1: number,
  rhoLiquid: number,
  mw: number,
  z: number
): number {
  const v = Math.max(0, val);
  const rho1 = getDensityAt(phase, P1, T1, rhoLiquid, mw, z);
  const Rspec = getGasRspec(mw);
  switch (unit) {
    case 'kgs':
      return v;
    case 'kgh':
      return v / 3600;
    case 'lbh':
      return (v * 0.45359237) / 3600;
    case 'm3h':
      return (v / 3600) * rho1;
    case 'lpm':
      return (v / 60000) * rho1;
    case 'gpm':
      return ((v * 0.003785411784) / 60) * rho1;
    case 'acfm':
      return ((v * 0.028316846592) / 60) * rho1;
    case 'scfm': {
      const rhoStd = P_ATM / (1.0 * Rspec * T_STD_US);
      return ((v * 0.028316846592) / 60) * rhoStd;
    }
    case 'sm3h': {
      const rhoStd = P_ATM / (1.0 * Rspec * T_STD_GAS);
      return (v / 3600) * rhoStd;
    }
    case 'nm3h': {
      const rhoNorm = P_ATM / (1.0 * Rspec * T_NORM_GAS);
      return (v / 3600) * rhoNorm;
    }
    default:
      return v / 3600;
  }
}

export function massRateToFlowDisplay(
  mdot: number,
  unit: FlowRateUnit,
  phase: FluidPhase,
  P1: number,
  T1: number,
  rhoLiquid: number,
  mw: number,
  z: number
): number {
  const rho1 = getDensityAt(phase, P1, T1, rhoLiquid, mw, z);
  const Rspec = getGasRspec(mw);
  switch (unit) {
    case 'kgs':
      return mdot;
    case 'kgh':
      return mdot * 3600;
    case 'lbh':
      return (mdot * 3600) / 0.45359237;
    case 'm3h':
      return (mdot / rho1) * 3600;
    case 'lpm':
      return (mdot / rho1) * 60000;
    case 'gpm':
      return (mdot / rho1) * (60 / 0.003785411784);
    case 'acfm':
      return (mdot / rho1) * (60 / 0.028316846592);
    case 'scfm': {
      const rhoStd = P_ATM / (1.0 * Rspec * T_STD_US);
      return (mdot / rhoStd) * (60 / 0.028316846592);
    }
    case 'sm3h': {
      const rhoStd = P_ATM / (1.0 * Rspec * T_STD_GAS);
      return (mdot / rhoStd) * 3600;
    }
    case 'nm3h': {
      const rhoNorm = P_ATM / (1.0 * Rspec * T_NORM_GAS);
      return (mdot / rhoNorm) * 3600;
    }
    default:
      return mdot * 3600;
  }
}

export interface FitContributionMetrics {
  fitPctOfTotal: number | null;
  pipePctOfTotal: number | null;
  elevPctOfTotal: number | null;
  fitPctOfFriction: number;
  fitPctOfAbsBudget: number;
  fitPctOfLength: number;
  hasNetPressureGain: boolean;
}

export function computeFitContribution(result: SolverResult): FitContributionMetrics {
  const { dpTotal, dpPipe, dpFit, dpElev, totalFitLeq, totalLeq } = result;
  const hasNetPressureGain = dpTotal <= 1e-3;
  const dpFric = dpPipe + dpFit;
  const absSum = Math.abs(dpPipe) + Math.abs(dpFit) + Math.abs(dpElev);

  return {
    fitPctOfTotal: !hasNetPressureGain ? (dpFit / dpTotal) * 100 : null,
    pipePctOfTotal: !hasNetPressureGain ? (dpPipe / dpTotal) * 100 : null,
    elevPctOfTotal: !hasNetPressureGain ? (dpElev / dpTotal) * 100 : null,
    fitPctOfFriction: dpFric > 1e-6 ? (dpFit / dpFric) * 100 : 0,
    fitPctOfAbsBudget: absSum > 1e-6 ? (Math.abs(dpFit) / absSum) * 100 : 0,
    fitPctOfLength: totalLeq > 1e-9 ? (totalFitLeq / totalLeq) * 100 : 0,
    hasNetPressureGain,
  };
}

