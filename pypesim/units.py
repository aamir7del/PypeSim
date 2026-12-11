"""SI/Imperial unit conversions, pipe geometry lookup, and gas/liquid flow rate helpers."""

import math
from typing import Dict, Any
from .presets import PIPE_TABLES

G = 9.80665               # m/s^2
R_UNIV = 8314.462618      # J / (kmol·K)
P_ATM = 101325.0          # Pa
T_STD_GAS = 288.15        # 15 °C (Sm3/h)
T_STD_US = 288.705556     # 60 °F (SCFM)
T_NORM_GAS = 273.15       # 0 °C (Nm3/h)


def pa_to_display(pa: float, units: str) -> float:
    return pa / 1e5 if units == "SI" else pa / 6894.757293


def display_to_pa(val: float, units: str) -> float:
    return val * 1e5 if units == "SI" else val * 6894.757293


def p_unit(units: str) -> str:
    return "bar(a)" if units == "SI" else "psia"


def dp_unit(units: str) -> str:
    return "bar" if units == "SI" else "psi"


def m_to_len(m: float, units: str) -> float:
    return m if units == "SI" else m * 3.280839895


def len_to_m(val: float, units: str) -> float:
    return val if units == "SI" else val / 3.280839895


def len_unit(units: str) -> str:
    return "m" if units == "SI" else "ft"


def m_to_small(m: float, units: str) -> float:
    return m * 1000.0 if units == "SI" else m * 39.37007874


def small_to_m(val: float, units: str) -> float:
    return val / 1000.0 if units == "SI" else val / 39.37007874


def small_unit(units: str) -> str:
    return "mm" if units == "SI" else "in"


def k_to_temp(kelvin: float, units: str) -> float:
    return kelvin - 273.15 if units == "SI" else ((kelvin - 273.15) * 9.0) / 5.0 + 32.0


def temp_to_k(val: float, units: str) -> float:
    return val + 273.15 if units == "SI" else ((val - 32.0) * 5.0) / 9.0 + 273.15


def temp_unit(units: str) -> str:
    return "°C" if units == "SI" else "°F"


def vel_to_display(ms: float, units: str) -> float:
    return ms if units == "SI" else ms * 3.280839895


def vel_unit(units: str) -> str:
    return "m/s" if units == "SI" else "ft/s"


def rho_to_display(rho: float, units: str) -> float:
    return rho if units == "SI" else rho * 0.0624279606


def rho_unit(units: str) -> str:
    return "kg/m³" if units == "SI" else "lb/ft³"


def fmt_p(pa: float, units: str) -> str:
    v = pa_to_display(pa, units)
    if not math.isfinite(v):
        return "—"
    if abs(v) >= 100:
        return f"{v:.1f}"
    if abs(v) >= 10:
        return f"{v:.2f}"
    return f"{v:.3f}"


def fmt_num(v: float, digits: int = 2) -> str:
    if not math.isfinite(v):
        return "—"
    if abs(v) >= 1e5 or (abs(v) > 0 and abs(v) < 1e-3):
        return f"{v:.2e}"
    return f"{v:.{digits}f}"


def get_pipe_dimensions(state: Dict[str, Any]) -> Dict[str, float]:
    pipe_std = state.get("pipeStd", "sch40")
    if pipe_std == "custom":
        inner_d = max(0.0005, float(state.get("customID", 0.05251)))
        return {"id": inner_d, "od": inner_d * 1.15, "wall": inner_d * 0.075}
    tbl = PIPE_TABLES[pipe_std]
    idx = min(int(state.get("pipeSizeIdx", 0)), len(tbl) - 1)
    row = tbl[max(0, idx)]
    od = row["od"] / 1000.0
    wall = row["wall"] / 1000.0
    return {"id": (row["od"] - 2.0 * row["wall"]) / 1000.0, "od": od, "wall": wall}


def get_gas_rspec(mw: float) -> float:
    return R_UNIV / max(1.0, float(mw))


def get_density_at(phase: str, pressure: float, temp_k: float, rho_liquid: float, mw: float, z: float) -> float:
    if phase == "liquid":
        return max(1.0, float(rho_liquid))
    return max(1e-6, pressure / (max(0.1, float(z)) * get_gas_rspec(mw) * max(50.0, float(temp_k))))


def get_speed_of_sound(k: float, z: float, mw: float, temp_k: float) -> float:
    return math.sqrt(max(1.001, float(k)) * max(0.1, float(z)) * get_gas_rspec(mw) * max(50.0, float(temp_k)))


def flow_display_to_mass_rate(
    val: float,
    unit: str,
    phase: str,
    p1: float,
    t1: float,
    rho_liquid: float,
    mw: float,
    z: float,
) -> float:
    v = max(0.0, float(val))
    rho1 = get_density_at(phase, p1, t1, rho_liquid, mw, z)
    r_spec = get_gas_rspec(mw)

    if unit == "kgs":
        return v
    if unit == "kgh":
        return v / 3600.0
    if unit == "lbh":
        return (v * 0.45359237) / 3600.0
    if unit == "m3h":
        return (v / 3600.0) * rho1
    if unit == "lpm":
        return (v / 60000.0) * rho1
    if unit == "gpm":
        return ((v * 0.003785411784) / 60.0) * rho1
    if unit == "acfm":
        return ((v * 0.028316846592) / 60.0) * rho1
    if unit == "scfm":
        rho_std = P_ATM / (1.0 * r_spec * T_STD_US)
        return ((v * 0.028316846592) / 60.0) * rho_std
    if unit == "sm3h":
        rho_std = P_ATM / (1.0 * r_spec * T_STD_GAS)
        return (v / 3600.0) * rho_std
    if unit == "nm3h":
        rho_norm = P_ATM / (1.0 * r_spec * T_NORM_GAS)
        return (v / 3600.0) * rho_norm
    return v / 3600.0


def mass_rate_to_flow_display(
    mdot: float,
    unit: str,
    phase: str,
    p1: float,
    t1: float,
    rho_liquid: float,
    mw: float,
    z: float,
) -> float:
    rho1 = get_density_at(phase, p1, t1, rho_liquid, mw, z)
    r_spec = get_gas_rspec(mw)

    if unit == "kgs":
        return mdot
    if unit == "kgh":
        return mdot * 3600.0
    if unit == "lbh":
        return (mdot * 3600.0) / 0.45359237
    if unit == "m3h":
        return (mdot / rho1) * 3600.0
    if unit == "lpm":
        return (mdot / rho1) * 60000.0
    if unit == "gpm":
        return (mdot / rho1) * (60.0 / 0.003785411784)
    if unit == "acfm":
        return (mdot / rho1) * (60.0 / 0.028316846592)
    if unit == "scfm":
        rho_std = P_ATM / (1.0 * r_spec * T_STD_US)
        return (mdot / rho_std) * (60.0 / 0.028316846592)
    if unit == "sm3h":
        rho_std = P_ATM / (1.0 * r_spec * T_STD_GAS)
        return (mdot / rho_std) * 3600.0
    if unit == "nm3h":
        rho_norm = P_ATM / (1.0 * r_spec * T_NORM_GAS)
        return (mdot / rho_norm) * 3600.0
    return mdot * 3600.0
