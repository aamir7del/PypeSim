import { FITTINGS_LIBRARY } from '../data/presets';
import {
  ComputedFitting,
  ComputedSegment,
  FlowRegimeInfo,
  PipeFittingItem,
  ProfilePoint,
  SimulationState,
  SolverResult,
} from '../types/fluid';
import {
  G,
  flowDisplayToMassRate,
  getDensityAt,
  getGasRspec,
  getPipeDimensions,
  getSpeedOfSound,
} from './units';

export function colebrookWhite(Re: number, relRough: number): number {
  const r = Math.max(0, relRough);
  const ReSafe = Math.max(2300, Re);
  const denom = Math.log10(r / 3.7 + 5.74 / Math.pow(ReSafe, 0.9));
  let f = 0.25 / (denom * denom);
  for (let i = 0; i < 8; i++) {
    const invSqrtF = -2.0 * Math.log10(r / 3.7 + 2.51 / (ReSafe * Math.sqrt(f)));
    f = 1.0 / (invSqrtF * invSqrtF);
  }
  return f;
}

export function frictionFactor(Re: number, relRough: number): number {
  if (Re <= 1e-8) return 64 / 1e-8;
  if (Re < 2300) {
    return 64.0 / Re;
  }
  if (Re > 4000) {
    return colebrookWhite(Re, relRough);
  }
  const w = (Re - 2300) / 1700;
  const smooth = w * w * (3 - 2 * w);
  const fLam = 64.0 / Re;
  const fTurb = colebrookWhite(Re, relRough);
  return fLam * (1 - smooth) + fTurb * smooth;
}

export function getRegime(Re: number): FlowRegimeInfo {
  if (Re < 2300) return { key: 'laminar', label: 'Laminar' };
  if (Re <= 4000) return { key: 'transitional', label: 'Transitional' };
  return { key: 'turbulent', label: 'Turbulent' };
}

export function computeFittingLeq(
  fItem: PipeFittingItem,
  D: number,
  fOper: number
): ComputedFitting['calc'] {
  const def = FITTINGS_LIBRARY.find((x) => x.id === fItem.typeId) || FITTINGS_LIBRARY[0];
  const qty = Math.max(0, fItem.qty);
  let singleLeq = 0;
  let singleK = 0;
  let singleLD = 0;

  if (def.mode === 'LD') {
    singleLD = def.ld;
    singleLeq = def.ld * D;
    singleK = fOper * def.ld;
  } else if (def.mode === 'K') {
    singleK = def.k;
    singleLeq = (def.k * D) / Math.max(1e-5, fOper);
    singleLD = singleLeq / D;
  } else {
    singleLeq = Math.max(0, fItem.customLeq || 0);
    singleLD = singleLeq / D;
    singleK = fOper * singleLD;
  }

  return {
    def,
    qty,
    singleLeq,
    totalLeq: singleLeq * qty,
    singleK,
    totalK: singleK * qty,
    singleLD,
    totalLD: singleLD * qty,
  };
}

export function solveForward(state: SimulationState, mdotInput: number): SolverResult {
  const geo = getPipeDimensions(state);
  const D = geo.id;
  const A = Math.PI * D * D * 0.25;
  const relRough = state.roughness / D;
  const P1 = Math.max(100, state.p1);
  const T1 = Math.max(50, state.tempK);
  const mdot = Math.max(0, mdotInput);
  const G_flux = mdot / A;

  const Re = (G_flux * D) / Math.max(1e-9, state.mu);
  const f = mdot > 0 ? frictionFactor(Re, relRough) : 0.02;
  const regime = getRegime(Re);

  let totalPipeLen = 0;
  let totalDz = 0;
  const segData: ComputedSegment[] = state.segments.map((seg, idx) => {
    const L = Math.max(0.01, seg.length);
    const dz = seg.dz || 0;
    const xStart = totalPipeLen;
    const zStart = totalDz;
    totalPipeLen += L;
    totalDz += dz;

    const segFittings: ComputedFitting[] = state.fittings
      .filter((ft) => ft.segId === seg.id)
      .map((ft) => ({ ...ft, calc: computeFittingLeq(ft, D, f) }));

    const segLeqFit = segFittings.reduce((acc, ft) => acc + ft.calc.totalLeq, 0);
    return {
      idx,
      id: seg.id,
      L,
      dz,
      xStart,
      xEnd: totalPipeLen,
      zStart,
      zEnd: totalDz,
      sinTheta: dz / L,
      fittings: segFittings,
      leqFit: segLeqFit,
    };
  });

  const totalFitLeq = segData.reduce((acc, s) => acc + s.leqFit, 0);
  const totalLeq = totalPipeLen + totalFitLeq;

  // A. Incompressible Liquid
  if (state.phase === 'liquid') {
    const rho = Math.max(1, state.rho);
    const v = G_flux / rho;
    const qDyn = 0.5 * rho * v * v;

    let dpPipe = 0;
    let dpFit = 0;
    let dpElev = 0;
    const profile: ProfilePoint[] = [];

    let P = P1;
    for (const s of segData) {
      const steps = 24;
      const segDpPipe = f * (s.L / D) * qDyn;
      const segDpFit = f * (s.leqFit / D) * qDyn;
      const segDpElev = rho * G * s.dz;
      dpPipe += segDpPipe;
      dpFit += segDpFit;
      dpElev += segDpElev;

      const fitCount = s.fittings.length;
      const fitPositions = s.fittings.map((ft, fi) => {
        const ftDp = f * (ft.calc.totalLeq / D) * qDyn;
        ft.calc.dp = ftDp;
        return {
          frac: (fi + 1) / (fitCount + 1),
          dp: ftDp,
          applied: false,
        };
      });

      for (let i = 0; i <= steps; i++) {
        const frac = i / steps;
        const x = s.xStart + frac * s.L;
        const z = s.zStart + frac * s.dz;
        if (i > 0) {
          P -= (segDpPipe + segDpElev) / steps;
          for (const fp of fitPositions) {
            if (!fp.applied && frac >= fp.frac - 1e-9) {
              P -= fp.dp;
              fp.applied = true;
            }
          }
        }
        profile.push({ x, z, P, v, T: T1, rho, ma: 0 });
      }
    }

    const P2 = P;
    return {
      phase: 'liquid',
      gasModel: null,
      mdot,
      G_flux,
      D,
      A,
      relRough,
      Re,
      f,
      regime,
      P1,
      P2,
      v1: v,
      v2: v,
      T1,
      T2: T1,
      rho1: rho,
      rho2: rho,
      ma1: 0,
      ma2: 0,
      maCrit: null,
      dpTotal: P1 - P2,
      dpPipe,
      dpFit,
      dpElev,
      totalPipeLen,
      totalFitLeq,
      totalLeq,
      totalDz,
      choked: false,
      chokeX: null,
      lStar: null,
      vacuumRisk: P2 < 0,
      segData,
      profile,
    };
  }

  // B. Compressible Gas (Isothermal or Adiabatic Fanno)
  const Rspec = getGasRspec(state.mw);
  const k = Math.max(1.01, state.k);
  const zFac = Math.max(0.2, state.z);
  const c1 = getSpeedOfSound(k, zFac, state.mw, T1);
  const rho1 = getDensityAt('gas', P1, T1, state.rho, state.mw, zFac);
  const v1 = G_flux / rho1;
  const ma1 = v1 / c1;
  const isFanno = state.gasModel === 'fanno';
  const maCrit = isFanno ? 1.0 : 1.0 / Math.sqrt(k);

  let lStar: number | null = null;
  if (isFanno && ma1 > 1e-6 && ma1 < 1.0) {
    const ma1Sq = ma1 * ma1;
    const fLstarOverD =
      (1 - ma1Sq) / (k * ma1Sq) +
      ((k + 1) / (2 * k)) * Math.log(((k + 1) * ma1Sq) / (2 + (k - 1) * ma1Sq));
    lStar = (fLstarOverD * D) / Math.max(1e-6, f);
  } else if (isFanno && ma1 >= 1.0) {
    lStar = 0;
  }

  const profile: ProfilePoint[] = [];
  let curP = P1;
  let curT = T1;
  let curRho = rho1;
  let curV = v1;
  let curMa = ma1;

  let choked = false;
  let chokeX: number | null = null;
  let dpFit = 0;
  let dpElev = 0;

  if (ma1 >= maCrit - 1e-6) {
    choked = true;
    chokeX = 0;
  }

  function stepIsothermal(P: number, dx: number, sinTheta: number) {
    if (mdot <= 0) {
      return {
        P: Math.max(1, P - (P / (zFac * Rspec * T1)) * G * sinTheta * dx),
        choked: false,
      };
    }
    const pCrit = G_flux * Math.sqrt(zFac * Rspec * T1);
    const deriv = (pVal: number) => {
      if (pVal <= pCrit * 1.0005) return NaN;
      const num =
        (f * G_flux * G_flux * zFac * Rspec * T1) / (2 * D * pVal) +
        (pVal * G * sinTheta) / (zFac * Rspec * T1);
      const den = 1 - (G_flux * G_flux * zFac * Rspec * T1) / (pVal * pVal);
      return -num / den;
    };
    const subN = 4;
    const h = dx / subN;
    let p = P;
    for (let s = 0; s < subN; s++) {
      const k1 = deriv(p);
      if (!Number.isFinite(k1)) return { P: pCrit, choked: true };
      const k2 = deriv(p + 0.5 * h * k1);
      if (!Number.isFinite(k2)) return { P: pCrit, choked: true };
      const k3 = deriv(p + 0.5 * h * k2);
      if (!Number.isFinite(k3)) return { P: pCrit, choked: true };
      const k4 = deriv(p + h * k3);
      if (!Number.isFinite(k4)) return { P: pCrit, choked: true };
      p = p + (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
      if (p <= pCrit * 1.0005) return { P: pCrit, choked: true };
    }
    return { P: p, choked: false };
  }

  function stepFanno(v: number, T: number, P_ref: number, dx: number, sinTheta: number) {
    if (mdot <= 0) {
      const dT = -((k - 1) / (k * zFac * Rspec)) * G * sinTheta * dx;
      const nextT = Math.max(20, T + dT);
      return { v: 0, T: nextT, P: P_ref * (nextT / T), choked: false };
    }
    const derivs = (vv: number, TT: number) => {
      const cSq = k * zFac * Rspec * TT;
      const maSq = (vv * vv) / Math.max(1e-6, cSq);
      if (maSq >= 0.999) return null;
      const dvdx =
        ((G * sinTheta) / Math.max(1e-6, vv) + (k * f * vv) / (2 * D)) / (1 / maSq - 1);
      const dTdx = -((k - 1) / (k * zFac * Rspec)) * (vv * dvdx + G * sinTheta);
      return { dvdx, dTdx };
    };
    const subN = 4;
    const h = dx / subN;
    let vv = v;
    let TT = T;
    for (let s = 0; s < subN; s++) {
      const d1 = derivs(vv, TT);
      if (!d1) {
        const cStar = Math.sqrt(k * zFac * Rspec * TT);
        return { v: cStar, T: TT, P: (G_flux * zFac * Rspec * TT) / cStar, choked: true };
      }
      const d2 = derivs(vv + 0.5 * h * d1.dvdx, TT + 0.5 * h * d1.dTdx);
      if (!d2) {
        const cStar = Math.sqrt(k * zFac * Rspec * TT);
        return { v: cStar, T: TT, P: (G_flux * zFac * Rspec * TT) / cStar, choked: true };
      }
      const d3 = derivs(vv + 0.5 * h * d2.dvdx, TT + 0.5 * h * d2.dTdx);
      if (!d3) {
        const cStar = Math.sqrt(k * zFac * Rspec * TT);
        return { v: cStar, T: TT, P: (G_flux * zFac * Rspec * TT) / cStar, choked: true };
      }
      const d4 = derivs(vv + h * d3.dvdx, TT + h * d3.dTdx);
      if (!d4) {
        const cStar = Math.sqrt(k * zFac * Rspec * TT);
        return { v: cStar, T: TT, P: (G_flux * zFac * Rspec * TT) / cStar, choked: true };
      }
      vv += (h / 6) * (d1.dvdx + 2 * d2.dvdx + 2 * d3.dvdx + d4.dvdx);
      TT += (h / 6) * (d1.dTdx + 2 * d2.dTdx + 2 * d3.dTdx + d4.dTdx);
      const cSqNew = k * zFac * Rspec * Math.max(10, TT);
      if (vv * vv >= 0.999 * cSqNew) {
        const cStar = Math.sqrt(cSqNew);
        return { v: cStar, T: TT, P: (G_flux * zFac * Rspec * TT) / cStar, choked: true };
      }
    }
    const PP = (G_flux * zFac * Rspec * TT) / vv;
    return { v: vv, T: TT, P: PP, choked: false };
  }

  for (const s of segData) {
    const steps = 30;
    const dx = s.L / steps;
    const dzStep = s.dz / steps;
    const fitCount = s.fittings.length;
    const fitItems = s.fittings.map((ft, fi) => {
      ft.calc.dp = 0;
      return {
        frac: (fi + 1) / (fitCount + 1),
        leq: ft.calc.totalLeq,
        fitting: ft,
        applied: false,
      };
    });

    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const x = s.xStart + frac * s.L;
      const z = s.zStart + frac * s.dz;

      if (i > 0 && !choked) {
        const prevRho = curRho;
        if (!isFanno) {
          const res = stepIsothermal(curP, dx, s.sinTheta);
          curP = res.P;
          curRho = getDensityAt('gas', curP, curT, state.rho, state.mw, zFac);
          curV = G_flux / curRho;
          curMa = curV / getSpeedOfSound(k, zFac, state.mw, curT);
          if (res.choked) {
            choked = true;
            chokeX = x;
          }
        } else {
          const res = stepFanno(curV, curT, curP, dx, s.sinTheta);
          curV = res.v;
          curT = res.T;
          curP = res.P;
          curRho = getDensityAt('gas', curP, curT, state.rho, state.mw, zFac);
          curMa = curV / getSpeedOfSound(k, zFac, state.mw, curT);
          if (res.choked) {
            choked = true;
            chokeX = x;
          }
        }
        dpElev += 0.5 * (prevRho + curRho) * G * dzStep;

        for (const fp of fitItems) {
          if (!fp.applied && frac >= fp.frac - 1e-9 && !choked) {
            fp.applied = true;
            const pBefore = curP;
            if (fp.leq > 0) {
              const fSteps = Math.max(1, Math.ceil(fp.leq / 2));
              const fDx = fp.leq / fSteps;
              for (let fs = 0; fs < fSteps; fs++) {
                if (!isFanno) {
                  const rFit = stepIsothermal(curP, fDx, 0);
                  curP = rFit.P;
                  curRho = getDensityAt('gas', curP, curT, state.rho, state.mw, zFac);
                  curV = G_flux / curRho;
                  curMa = curV / getSpeedOfSound(k, zFac, state.mw, curT);
                  if (rFit.choked) {
                    choked = true;
                    chokeX = x;
                    break;
                  }
                } else {
                  const rFit = stepFanno(curV, curT, curP, fDx, 0);
                  curV = rFit.v;
                  curT = rFit.T;
                  curP = rFit.P;
                  curRho = getDensityAt('gas', curP, curT, state.rho, state.mw, zFac);
                  curMa = curV / getSpeedOfSound(k, zFac, state.mw, curT);
                  if (rFit.choked) {
                    choked = true;
                    chokeX = x;
                    break;
                  }
                }
              }
              const ftDp = pBefore - curP;
              fp.fitting.calc.dp = ftDp;
              dpFit += ftDp;
            }
          }
        }
      }

      profile.push({
        x,
        z,
        P: curP,
        v: curV,
        T: curT,
        rho: curRho,
        ma: curMa,
      });
    }
  }

  const dpTotal = P1 - curP;
  const dpPipe = dpTotal - dpFit - dpElev;

  return {
    phase: 'gas',
    gasModel: state.gasModel,
    mdot,
    G_flux,
    D,
    A,
    relRough,
    Re,
    f,
    regime,
    P1,
    P2: curP,
    v1,
    v2: curV,
    T1,
    T2: curT,
    rho1,
    rho2: curRho,
    ma1,
    ma2: curMa,
    maCrit,
    dpTotal,
    dpPipe,
    dpFit,
    dpElev,
    totalPipeLen,
    totalFitLeq,
    totalLeq,
    totalDz,
    choked,
    chokeX,
    lStar,
    vacuumRisk: false,
    segData,
    profile,
  };
}

export function solveInverse(state: SimulationState): SolverResult {
  const geo = getPipeDimensions(state);
  const D = geo.id;
  const A = Math.PI * D * D * 0.25;
  const P1 = Math.max(100, state.p1);
  const P2Target = Math.max(10, state.p2Target);
  const T1 = Math.max(50, state.tempK);

  const rZero = solveForward(state, 0);
  if (P2Target >= rZero.P2 - 1e-3) {
    const res = solveForward(state, 0);
    res.inverseNote = P2Target > rZero.P2 + 5 ? 'insufficient_pressure' : 'zero_flow';
    return res;
  }

  if (state.phase === 'liquid') {
    let lo = 0;
    let hi = 1.0;
    for (let i = 0; i < 40; i++) {
      if (solveForward(state, hi).P2 <= P2Target) break;
      hi *= 2;
    }
    for (let i = 0; i < 48; i++) {
      const mid = 0.5 * (lo + hi);
      const r = solveForward(state, mid);
      if (r.P2 > P2Target) lo = mid;
      else hi = mid;
    }
    const res = solveForward(state, 0.5 * (lo + hi));
    res.inverseNote = 'ok';
    return res;
  }

  const rho1 = getDensityAt('gas', P1, T1, state.rho, state.mw, state.z);
  const c1 = getSpeedOfSound(state.k, state.z, state.mw, T1);
  const maCrit = state.gasModel === 'fanno' ? 1.0 : 1.0 / Math.sqrt(Math.max(1.01, state.k));
  const mdotInletMax = rho1 * A * (maCrit * c1) * 0.999;

  let cLo = 0;
  let cHi = mdotInletMax;
  for (let i = 0; i < 44; i++) {
    const mid = 0.5 * (cLo + cHi);
    const r = solveForward(state, mid);
    if (r.choked) cHi = mid;
    else cLo = mid;
  }
  const mdotChoke = cLo;
  const rChoke = solveForward(state, mdotChoke);

  if (P2Target <= rChoke.P2) {
    rChoke.chokedAtOutlet = true;
    rChoke.choked = true;
    rChoke.chokeX = rChoke.totalPipeLen;
    rChoke.inverseNote = 'choked_outlet';
    rChoke.p2Backpressure = P2Target;
    return rChoke;
  }

  let lo = 0;
  let hi = mdotChoke;
  for (let i = 0; i < 48; i++) {
    const mid = 0.5 * (lo + hi);
    const r = solveForward(state, mid);
    if (r.P2 > P2Target) lo = mid;
    else hi = mid;
  }
  const res = solveForward(state, 0.5 * (lo + hi));
  res.inverseNote = 'ok';
  return res;
}

export function solveSimulation(state: SimulationState): SolverResult {
  if (state.solverMode === 'forward') {
    const mdot = flowDisplayToMassRate(
      state.flowDisplayVal,
      state.flowUnit,
      state.phase,
      state.p1,
      state.tempK,
      state.rho,
      state.mw,
      state.z
    );
    return solveForward(state, mdot);
  }
  return solveInverse(state);
}

export function sampleProfileAtX(result: SolverResult, x: number): ProfilePoint | null {
  const prof = result.profile;
  if (!prof.length) return null;
  if (x <= 0) return prof[0];
  if (x >= result.totalPipeLen) return prof[prof.length - 1];
  let lo = 0;
  let hi = prof.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (prof[mid].x <= x) lo = mid;
    else hi = mid;
  }
  const a = prof[lo];
  const b = prof[hi];
  const span = b.x - a.x;
  const w = span > 1e-9 ? (x - a.x) / span : 0;
  return {
    x,
    z: a.z + (b.z - a.z) * w,
    P: a.P + (b.P - a.P) * w,
    v: a.v + (b.v - a.v) * w,
    T: a.T + (b.T - a.T) * w,
    rho: a.rho + (b.rho - a.rho) * w,
    ma: a.ma + (b.ma - a.ma) * w,
  };
}
