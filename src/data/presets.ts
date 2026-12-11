import {
  FittingDefinition,
  FlowRateUnit,
  FluidPhase,
  GasPreset,
  LiquidPreset,
  PipeSizeRow,
  PipeStandard,
  RoughnessPreset,
} from '../types/fluid';

export const LIQUID_PRESETS: LiquidPreset[] = [
  { id: 'water20', name: 'Water @ 20°C', rho: 998.2, mu: 0.001002, tempC: 20 },
  { id: 'water80', name: 'Water @ 80°C', rho: 971.8, mu: 0.000354, tempC: 80 },
  { id: 'ethanol', name: 'Ethanol @ 20°C', rho: 789.0, mu: 0.0012, tempC: 20 },
  { id: 'buffer', name: 'Glycerol 50% / Viscous Buffer @ 20°C', rho: 1126.0, mu: 0.006, tempC: 20 },
  { id: 'glycerol85', name: 'Viscous Glycerol 85% @ 20°C', rho: 1221.0, mu: 0.109, tempC: 20 },
  { id: 'custom', name: 'Custom Liquid Properties', rho: 1000, mu: 0.001, tempC: 20 },
];

export const GAS_PRESETS: GasPreset[] = [
  { id: 'air', name: 'Air @ 20°C', mw: 28.97, k: 1.4, z: 1.0, mu: 1.825e-5, tempC: 20 },
  { id: 'n2', name: 'Nitrogen (N₂) @ 20°C', mw: 28.013, k: 1.4, z: 1.0, mu: 1.76e-5, tempC: 20 },
  { id: 'o2', name: 'Oxygen (O₂) @ 20°C', mw: 31.999, k: 1.4, z: 0.999, mu: 2.04e-5, tempC: 20 },
  { id: 'co2', name: 'Carbon Dioxide (CO₂) @ 20°C', mw: 44.01, k: 1.29, z: 0.994, mu: 1.47e-5, tempC: 20 },
  { id: 'steam', name: 'Steam (Superheated) @ 150°C', mw: 18.015, k: 1.33, z: 0.975, mu: 1.41e-5, tempC: 150 },
  { id: 'custom', name: 'Custom Gas Properties', mw: 28.97, k: 1.4, z: 1.0, mu: 1.8e-5, tempC: 20 },
];

export const PIPE_TABLES: Record<Exclude<PipeStandard, 'custom'>, PipeSizeRow[]> = {
  sch40: [
    { label: '1/2" (DN15)', od: 21.34, wall: 2.77 },
    { label: '3/4" (DN20)', od: 26.67, wall: 2.87 },
    { label: '1" (DN25)', od: 33.4, wall: 3.38 },
    { label: '1-1/4" (DN32)', od: 42.16, wall: 3.56 },
    { label: '1-1/2" (DN40)', od: 48.26, wall: 3.68 },
    { label: '2" (DN50)', od: 60.33, wall: 3.91 },
    { label: '2-1/2" (DN65)', od: 73.03, wall: 5.16 },
    { label: '3" (DN80)', od: 88.9, wall: 5.49 },
    { label: '4" (DN100)', od: 114.3, wall: 6.02 },
    { label: '6" (DN150)', od: 168.28, wall: 7.11 },
    { label: '8" (DN200)', od: 219.08, wall: 8.18 },
    { label: '10" (DN250)', od: 273.05, wall: 9.27 },
    { label: '12" (DN300)', od: 323.85, wall: 10.31 },
  ],
  sch80: [
    { label: '1/2" (DN15)', od: 21.34, wall: 3.73 },
    { label: '3/4" (DN20)', od: 26.67, wall: 3.91 },
    { label: '1" (DN25)', od: 33.4, wall: 4.55 },
    { label: '1-1/4" (DN32)', od: 42.16, wall: 4.85 },
    { label: '1-1/2" (DN40)', od: 48.26, wall: 5.08 },
    { label: '2" (DN50)', od: 60.33, wall: 5.54 },
    { label: '2-1/2" (DN65)', od: 73.03, wall: 7.01 },
    { label: '3" (DN80)', od: 88.9, wall: 7.62 },
    { label: '4" (DN100)', od: 114.3, wall: 8.56 },
    { label: '6" (DN150)', od: 168.28, wall: 10.97 },
    { label: '8" (DN200)', od: 219.08, wall: 12.7 },
    { label: '10" (DN250)', od: 273.05, wall: 15.09 },
    { label: '12" (DN300)', od: 323.85, wall: 17.48 },
  ],
  bpe: [
    { label: '1/2" OD (0.065" wall)', od: 12.7, wall: 1.651 },
    { label: '3/4" OD (0.065" wall)', od: 19.05, wall: 1.651 },
    { label: '1" OD (0.065" wall)', od: 25.4, wall: 1.651 },
    { label: '1-1/2" OD (0.065" wall)', od: 38.1, wall: 1.651 },
    { label: '2" OD (0.065" wall)', od: 50.8, wall: 1.651 },
    { label: '2-1/2" OD (0.065" wall)', od: 63.5, wall: 1.651 },
    { label: '3" OD (0.065" wall)', od: 76.2, wall: 1.651 },
    { label: '4" OD (0.083" wall)', od: 101.6, wall: 2.108 },
    { label: '6" OD (0.109" wall)', od: 152.4, wall: 2.769 },
  ],
};

export const ROUGHNESS_PRESETS: RoughnessPreset[] = [
  { id: '0.0005', label: 'Electropolished SS (ASME BPE, 0.5 μm)', roughnessMm: 0.0005 },
  { id: '0.0015', label: 'Drawn Copper / PVC / HDPE (1.5 μm)', roughnessMm: 0.0015 },
  { id: '0.015', label: 'Stainless Steel Commercial (15 μm)', roughnessMm: 0.015 },
  { id: '0.045', label: 'Commercial Carbon Steel (45 μm)', roughnessMm: 0.045 },
  { id: '0.15', label: 'Galvanized Iron (150 μm)', roughnessMm: 0.15 },
  { id: '0.26', label: 'Cast Iron (260 μm)', roughnessMm: 0.26 },
  { id: 'custom', label: 'Custom Surface Roughness', roughnessMm: 0.045 },
];

export const FITTINGS_LIBRARY: FittingDefinition[] = [
  { id: 'elbow90_std', name: '90° Standard Elbow', mode: 'LD', ld: 30, k: 0, icon: 'elbow90' },
  { id: 'elbow90_lr', name: '90° Long-Radius Elbow', mode: 'LD', ld: 16, k: 0, icon: 'elbow90' },
  { id: 'elbow45', name: '45° Standard Elbow', mode: 'LD', ld: 16, k: 0, icon: 'elbow45' },
  { id: 'tee_run', name: 'Tee — Flow Through Run', mode: 'LD', ld: 20, k: 0, icon: 'tee' },
  { id: 'tee_branch', name: 'Tee — Flow Through Branch', mode: 'LD', ld: 60, k: 0, icon: 'tee' },
  { id: 'diaphragm', name: 'Diaphragm Valve (Open)', mode: 'LD', ld: 150, k: 0, icon: 'valve_diaph' },
  { id: 'ball_valve', name: 'Ball Valve (Full Bore)', mode: 'LD', ld: 3, k: 0, icon: 'valve_ball' },
  { id: 'gate_valve', name: 'Gate Valve (Full Open)', mode: 'LD', ld: 8, k: 0, icon: 'valve_gate' },
  { id: 'globe_valve', name: 'Globe Valve (Full Open)', mode: 'LD', ld: 340, k: 0, icon: 'valve_globe' },
  { id: 'check_valve', name: 'Swing Check Valve', mode: 'LD', ld: 100, k: 0, icon: 'check' },
  { id: 'sud_cont', name: 'Sudden Contraction (K = 0.50)', mode: 'K', ld: 0, k: 0.5, icon: 'reducer' },
  { id: 'sud_exp', name: 'Sudden Expansion (K = 1.00)', mode: 'K', ld: 0, k: 1.0, icon: 'expander' },
  { id: 'grad_cont', name: 'Gradual Contraction (K = 0.15)', mode: 'K', ld: 0, k: 0.15, icon: 'reducer' },
  { id: 'grad_exp', name: 'Gradual Expansion (K = 0.30)', mode: 'K', ld: 0, k: 0.3, icon: 'expander' },
  { id: 'custom_leq', name: 'Custom Equivalent Length', mode: 'custom', ld: 0, k: 0, icon: 'custom' },
];

export const FLOW_UNITS: Record<FluidPhase, Array<{ id: FlowRateUnit; label: string }>> = {
  liquid: [
    { id: 'm3h', label: 'm³/h (Actual)' },
    { id: 'lpm', label: 'L/min (Actual)' },
    { id: 'gpm', label: 'GPM (US Actual)' },
    { id: 'acfm', label: 'ACFM (Actual)' },
    { id: 'kgs', label: 'kg/s (Mass)' },
    { id: 'kgh', label: 'kg/h (Mass)' },
    { id: 'lbh', label: 'lb/h (Mass)' },
  ],
  gas: [
    { id: 'kgh', label: 'kg/h (Mass)' },
    { id: 'kgs', label: 'kg/s (Mass)' },
    { id: 'lbh', label: 'lb/h (Mass)' },
    { id: 'scfm', label: 'SCFM (60°F, 1.01325 bar)' },
    { id: 'sm3h', label: 'Sm³/h (15°C, 1.01325 bar)' },
    { id: 'nm3h', label: 'Nm³/h (0°C, 1.01325 bar)' },
    { id: 'm3h', label: 'm³/h (Actual @ P₁, T₁)' },
    { id: 'acfm', label: 'ACFM (Actual @ P₁, T₁)' },
    { id: 'lpm', label: 'L/min (Actual @ P₁, T₁)' },
    { id: 'gpm', label: 'GPM (Actual @ P₁, T₁)' },
  ],
};
