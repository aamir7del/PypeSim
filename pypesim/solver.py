"""Darcy-Weisbach, Colebrook-White, Isothermal Gas, and Adiabatic Fanno pipe flow solver."""

import math
from typing import Any, Dict, List, Optional
from .presets import FITTINGS_LIBRARY
from .units import (
    G,
    flow_display_to_mass_rate,
    get_density_at,
    get_gas_rspec,
    get_pipe_dimensions,
    get_speed_of_sound,
)


def colebrook_white(reynolds: float, rel_roughness: float) -> float:
    """Solve the implicit Colebrook-White equation seeded with Swamee-Jain."""
    r = max(0.0, float(rel_roughness))
    re_safe = max(2300.0, float(reynolds))
    denom = math.log10(r / 3.7 + 5.74 / (re_safe ** 0.9))
    f = 0.25 / (denom * denom)
    for _ in range(8):
        inv_sqrt_f = -2.0 * math.log10(r / 3.7 + 2.51 / (re_safe * math.sqrt(f)))
        f = 1.0 / (inv_sqrt_f * inv_sqrt_f)
    return f


def friction_factor(reynolds: float, rel_roughness: float) -> float:
    """Compute Darcy friction factor across laminar, transitional, and turbulent regimes."""
    if reynolds <= 1e-8:
        return 64.0 / 1e-8
    if reynolds < 2300.0:
        return 64.0 / reynolds
    if reynolds > 4000.0:
        return colebrook_white(reynolds, rel_roughness)
    w = (reynolds - 2300.0) / 1700.0
    smooth = w * w * (3.0 - 2.0 * w)
    f_lam = 64.0 / reynolds
    f_turb = colebrook_white(reynolds, rel_roughness)
    return f_lam * (1.0 - smooth) + f_turb * smooth


def get_regime(reynolds: float) -> Dict[str, str]:
    if reynolds < 2300.0:
        return {"key": "laminar", "label": "Laminar"}
    if reynolds <= 4000.0:
        return {"key": "transitional", "label": "Transitional"}
    return {"key": "turbulent", "label": "Turbulent"}


def compute_fitting_leq(f_item: Dict[str, Any], diameter: float, f_oper: float) -> Dict[str, Any]:
    """Compute Crane TP-410 equivalent length and resistance coefficient for a fitting."""
    f_def = next((x for x in FITTINGS_LIBRARY if x["id"] == f_item.get("typeId")), FITTINGS_LIBRARY[0])
    qty = max(0, int(f_item.get("qty", 1)))

    if f_def["mode"] == "LD":
        single_ld = float(f_def["ld"])
        single_leq = single_ld * diameter
        single_k = f_oper * single_ld
    elif f_def["mode"] == "K":
        single_k = float(f_def["k"])
        single_leq = (single_k * diameter) / max(1e-5, f_oper)
        single_ld = single_leq / diameter
    else:
        single_leq = max(0.0, float(f_item.get("customLeq", 0.0)))
        single_ld = single_leq / diameter
        single_k = f_oper * single_ld

    return {
        "def": f_def,
        "qty": qty,
        "singleLeq": single_leq,
        "totalLeq": single_leq * qty,
        "singleK": single_k,
        "totalK": single_k * qty,
        "singleLD": single_ld,
        "totalLD": single_ld * qty,
    }


def solve_forward(state: Dict[str, Any], mdot_input: float) -> Dict[str, Any]:
    """Forward solver: given mass flow rate and inlet P1, compute pressure drop and axial profiles."""
    geo = get_pipe_dimensions(state)
    D = geo["id"]
    A = math.pi * D * D * 0.25
    rel_rough = float(state.get("roughness", 0.000045)) / D
    P1 = max(100.0, float(state.get("p1", 400000.0)))
    T1 = max(50.0, float(state.get("tempK", 293.15)))
    mu = max(1e-9, float(state.get("mu", 0.001002)))
    mdot = max(0.0, float(mdot_input))
    G_flux = mdot / A

    Re = (G_flux * D) / mu
    f = friction_factor(Re, rel_rough) if mdot > 0 else 0.02
    regime = get_regime(Re)

    total_pipe_len = 0.0
    total_dz = 0.0
    seg_data: List[Dict[str, Any]] = []
    fittings_all = state.get("fittings", [])

    for idx, seg in enumerate(state.get("segments", [])):
        L = max(0.01, float(seg.get("length", 10.0)))
        dz = float(seg.get("dz", 0.0))
        x_start = total_pipe_len
        z_start = total_dz
        total_pipe_len += L
        total_dz += dz

        seg_fittings = []
        for ft in fittings_all:
            if ft.get("segId") == seg.get("id"):
                seg_fittings.append({**ft, "calc": compute_fitting_leq(ft, D, f)})

        seg_leq_fit = sum(ft["calc"]["totalLeq"] for ft in seg_fittings)
        seg_data.append({
            "idx": idx,
            "id": seg["id"],
            "L": L,
            "dz": dz,
            "xStart": x_start,
            "xEnd": total_pipe_len,
            "zStart": z_start,
            "zEnd": total_dz,
            "sinTheta": dz / L,
            "fittings": seg_fittings,
            "leqFit": seg_leq_fit,
        })

    total_fit_leq = sum(s["leqFit"] for s in seg_data)
    total_leq = total_pipe_len + total_fit_leq

    # A. Incompressible Liquid
    if state.get("phase", "liquid") == "liquid":
        rho = max(1.0, float(state.get("rho", 998.2)))
        v = G_flux / rho
        q_dyn = 0.5 * rho * v * v

        dp_pipe = 0.0
        dp_fit = 0.0
        dp_elev = 0.0
        profile: List[Dict[str, float]] = []
        P = P1

        for s in seg_data:
            steps = 24
            seg_dp_pipe = f * (s["L"] / D) * q_dyn
            seg_dp_fit = f * (s["leqFit"] / D) * q_dyn
            seg_dp_elev = rho * G * s["dz"]
            dp_pipe += seg_dp_pipe
            dp_fit += seg_dp_fit
            dp_elev += seg_dp_elev

            fit_count = len(s["fittings"])
            fit_positions = []
            for fi, ft in enumerate(s["fittings"]):
                ft_dp = f * (ft["calc"]["totalLeq"] / D) * q_dyn
                ft["calc"]["dp"] = ft_dp
                fit_positions.append({
                    "frac": (fi + 1) / (fit_count + 1),
                    "dp": ft_dp,
                    "applied": False,
                })

            for i in range(steps + 1):
                frac = i / steps
                x = s["xStart"] + frac * s["L"]
                z = s["zStart"] + frac * s["dz"]
                if i > 0:
                    P -= (seg_dp_pipe + seg_dp_elev) / steps
                    for fp in fit_positions:
                        if not fp["applied"] and frac >= fp["frac"] - 1e-9:
                            P -= fp["dp"]
                            fp["applied"] = True
                profile.append({"x": x, "z": z, "P": P, "v": v, "T": T1, "rho": rho, "ma": 0.0})

        P2 = P
        return {
            "phase": "liquid",
            "gasModel": None,
            "mdot": mdot,
            "G_flux": G_flux,
            "D": D,
            "A": A,
            "relRough": rel_rough,
            "Re": Re,
            "f": f,
            "regime": regime,
            "P1": P1,
            "P2": P2,
            "v1": v,
            "v2": v,
            "T1": T1,
            "T2": T1,
            "rho1": rho,
            "rho2": rho,
            "ma1": 0.0,
            "ma2": 0.0,
            "maCrit": None,
            "dpTotal": P1 - P2,
            "dpPipe": dp_pipe,
            "dpFit": dp_fit,
            "dpElev": dp_elev,
            "totalPipeLen": total_pipe_len,
            "totalFitLeq": total_fit_leq,
            "totalLeq": total_leq,
            "totalDz": total_dz,
            "choked": False,
            "chokeX": None,
            "lStar": None,
            "vacuumRisk": P2 < 0.0,
            "segData": seg_data,
            "profile": profile,
        }

    # B. Compressible Gas (Isothermal or Adiabatic Fanno)
    mw = float(state.get("mw", 28.97))
    r_spec = get_gas_rspec(mw)
    k = max(1.01, float(state.get("k", 1.4)))
    z_fac = max(0.2, float(state.get("z", 1.0)))
    c1 = get_speed_of_sound(k, z_fac, mw, T1)
    rho1 = get_density_at("gas", P1, T1, float(state.get("rho", 998.2)), mw, z_fac)
    v1 = G_flux / rho1
    ma1 = v1 / c1
    gas_model = state.get("gasModel", "isothermal")
    is_fanno = gas_model == "fanno"
    ma_crit = 1.0 if is_fanno else 1.0 / math.sqrt(k)

    l_star: Optional[float] = None
    if is_fanno and 1e-6 < ma1 < 1.0:
        ma1_sq = ma1 * ma1
        f_lstar_over_d = (1.0 - ma1_sq) / (k * ma1_sq) + (
            (k + 1.0) / (2.0 * k)
        ) * math.log(((k + 1.0) * ma1_sq) / (2.0 + (k - 1.0) * ma1_sq))
        l_star = (f_lstar_over_d * D) / max(1e-6, f)
    elif is_fanno and ma1 >= 1.0:
        l_star = 0.0

    profile = []
    cur_p = P1
    cur_t = T1
    cur_rho = rho1
    cur_v = v1
    cur_ma = ma1
    choked = False
    choke_x: Optional[float] = None
    dp_fit = 0.0
    dp_elev = 0.0

    if ma1 >= ma_crit - 1e-6:
        choked = True
        choke_x = 0.0

    def step_isothermal(p_val: float, dx: float, sin_theta: float) -> Dict[str, Any]:
        if mdot <= 0:
            return {
                "P": max(1.0, p_val - (p_val / (z_fac * r_spec * T1)) * G * sin_theta * dx),
                "choked": False,
            }
        p_crit = G_flux * math.sqrt(z_fac * r_spec * T1)

        def deriv(p_cur: float) -> Optional[float]:
            if p_cur <= p_crit * 1.0005:
                return None
            num = (f * G_flux * G_flux * z_fac * r_spec * T1) / (2.0 * D * p_cur) + (
                p_cur * G * sin_theta
            ) / (z_fac * r_spec * T1)
            den = 1.0 - (G_flux * G_flux * z_fac * r_spec * T1) / (p_cur * p_cur)
            return -num / den

        sub_n = 4
        h = dx / sub_n
        p = p_val
        for _ in range(sub_n):
            k1 = deriv(p)
            if k1 is None:
                return {"P": p_crit, "choked": True}
            k2 = deriv(p + 0.5 * h * k1)
            if k2 is None:
                return {"P": p_crit, "choked": True}
            k3 = deriv(p + 0.5 * h * k2)
            if k3 is None:
                return {"P": p_crit, "choked": True}
            k4 = deriv(p + h * k3)
            if k4 is None:
                return {"P": p_crit, "choked": True}
            p = p + (h / 6.0) * (k1 + 2.0 * k2 + 2.0 * k3 + k4)
            if p <= p_crit * 1.0005:
                return {"P": p_crit, "choked": True}
        return {"P": p, "choked": False}

    def step_fanno(v_val: float, t_val: float, p_ref: float, dx: float, sin_theta: float) -> Dict[str, Any]:
        if mdot <= 0:
            dt_val = -((k - 1.0) / (k * z_fac * r_spec)) * G * sin_theta * dx
            next_t = max(20.0, t_val + dt_val)
            return {"v": 0.0, "T": next_t, "P": p_ref * (next_t / t_val), "choked": False}

        def derivs(vv: float, tt: float):
            c_sq = k * z_fac * r_spec * tt
            ma_sq = (vv * vv) / max(1e-6, c_sq)
            if ma_sq >= 0.999:
                return None
            dvdx = ((G * sin_theta) / max(1e-6, vv) + (k * f * vv) / (2.0 * D)) / (1.0 / ma_sq - 1.0)
            dtdx = -((k - 1.0) / (k * z_fac * r_spec)) * (vv * dvdx + G * sin_theta)
            return dvdx, dtdx

        sub_n = 4
        h = dx / sub_n
        vv, tt = v_val, t_val
        for _ in range(sub_n):
            d1 = derivs(vv, tt)
            if d1 is None:
                c_star = math.sqrt(k * z_fac * r_spec * tt)
                return {"v": c_star, "T": tt, "P": (G_flux * z_fac * r_spec * tt) / c_star, "choked": True}
            d2 = derivs(vv + 0.5 * h * d1[0], tt + 0.5 * h * d1[1])
            if d2 is None:
                c_star = math.sqrt(k * z_fac * r_spec * tt)
                return {"v": c_star, "T": tt, "P": (G_flux * z_fac * r_spec * tt) / c_star, "choked": True}
            d3 = derivs(vv + 0.5 * h * d2[0], tt + 0.5 * h * d2[1])
            if d3 is None:
                c_star = math.sqrt(k * z_fac * r_spec * tt)
                return {"v": c_star, "T": tt, "P": (G_flux * z_fac * r_spec * tt) / c_star, "choked": True}
            d4 = derivs(vv + h * d3[0], tt + h * d3[1])
            if d4 is None:
                c_star = math.sqrt(k * z_fac * r_spec * tt)
                return {"v": c_star, "T": tt, "P": (G_flux * z_fac * r_spec * tt) / c_star, "choked": True}

            vv += (h / 6.0) * (d1[0] + 2.0 * d2[0] + 2.0 * d3[0] + d4[0])
            tt += (h / 6.0) * (d1[1] + 2.0 * d2[1] + 2.0 * d3[1] + d4[1])
            c_sq_new = k * z_fac * r_spec * max(10.0, tt)
            if vv * vv >= 0.999 * c_sq_new:
                c_star = math.sqrt(c_sq_new)
                return {"v": c_star, "T": tt, "P": (G_flux * z_fac * r_spec * tt) / c_star, "choked": True}

        pp = (G_flux * z_fac * r_spec * tt) / vv
        return {"v": vv, "T": tt, "P": pp, "choked": False}

    for s in seg_data:
        steps = 30
        dx = s["L"] / steps
        dz_step = s["dz"] / steps
        fit_count = len(s["fittings"])
        fit_items = []
        for fi, ft in enumerate(s["fittings"]):
            ft["calc"]["dp"] = 0.0
            fit_items.append({
                "frac": (fi + 1) / (fit_count + 1),
                "leq": ft["calc"]["totalLeq"],
                "fitting": ft,
                "applied": False,
            })

        for i in range(steps + 1):
            frac = i / steps
            x = s["xStart"] + frac * s["L"]
            z = s["zStart"] + frac * s["dz"]

            if i > 0 and not choked:
                prev_rho = cur_rho
                if not is_fanno:
                    res = step_isothermal(cur_p, dx, s["sinTheta"])
                    cur_p = res["P"]
                    cur_rho = get_density_at("gas", cur_p, cur_t, 998.2, mw, z_fac)
                    cur_v = G_flux / cur_rho
                    cur_ma = cur_v / get_speed_of_sound(k, z_fac, mw, cur_t)
                    if res["choked"]:
                        choked = True
                        choke_x = x
                else:
                    res = step_fanno(cur_v, cur_t, cur_p, dx, s["sinTheta"])
                    cur_v = res["v"]
                    cur_t = res["T"]
                    cur_p = res["P"]
                    cur_rho = get_density_at("gas", cur_p, cur_t, 998.2, mw, z_fac)
                    cur_ma = cur_v / get_speed_of_sound(k, z_fac, mw, cur_t)
                    if res["choked"]:
                        choked = True
                        choke_x = x

                dp_elev += 0.5 * (prev_rho + cur_rho) * G * dz_step

                for fp in fit_items:
                    if not fp["applied"] and frac >= fp["frac"] - 1e-9 and not choked:
                        fp["applied"] = True
                        p_before = cur_p
                        if fp["leq"] > 0:
                            f_steps = max(1, math.ceil(fp["leq"] / 2.0))
                            f_dx = fp["leq"] / f_steps
                            for _ in range(f_steps):
                                if not is_fanno:
                                    r_fit = step_isothermal(cur_p, f_dx, 0.0)
                                    cur_p = r_fit["P"]
                                    cur_rho = get_density_at("gas", cur_p, cur_t, 998.2, mw, z_fac)
                                    cur_v = G_flux / cur_rho
                                    cur_ma = cur_v / get_speed_of_sound(k, z_fac, mw, cur_t)
                                    if r_fit["choked"]:
                                        choked = True
                                        choke_x = x
                                        break
                                else:
                                    r_fit = step_fanno(cur_v, cur_t, cur_p, f_dx, 0.0)
                                    cur_v = r_fit["v"]
                                    cur_t = r_fit["T"]
                                    cur_p = r_fit["P"]
                                    cur_rho = get_density_at("gas", cur_p, cur_t, 998.2, mw, z_fac)
                                    cur_ma = cur_v / get_speed_of_sound(k, z_fac, mw, cur_t)
                                    if r_fit["choked"]:
                                        choked = True
                                        choke_x = x
                                        break
                            ft_dp = p_before - cur_p
                            fp["fitting"]["calc"]["dp"] = ft_dp
                            dp_fit += ft_dp

            profile.append({
                "x": x,
                "z": z,
                "P": cur_p,
                "v": cur_v,
                "T": cur_t,
                "rho": cur_rho,
                "ma": cur_ma,
            })

    dp_total = P1 - cur_p
    dp_pipe = dp_total - dp_fit - dp_elev

    return {
        "phase": "gas",
        "gasModel": gas_model,
        "mdot": mdot,
        "G_flux": G_flux,
        "D": D,
        "A": A,
        "relRough": rel_rough,
        "Re": Re,
        "f": f,
        "regime": regime,
        "P1": P1,
        "P2": cur_p,
        "v1": v1,
        "v2": cur_v,
        "T1": T1,
        "T2": cur_t,
        "rho1": rho1,
        "rho2": cur_rho,
        "ma1": ma1,
        "ma2": cur_ma,
        "maCrit": ma_crit,
        "dpTotal": dp_total,
        "dpPipe": dp_pipe,
        "dpFit": dp_fit,
        "dpElev": dp_elev,
        "totalPipeLen": total_pipe_len,
        "totalFitLeq": total_fit_leq,
        "totalLeq": total_leq,
        "totalDz": total_dz,
        "choked": choked,
        "chokeX": choke_x,
        "lStar": l_star,
        "vacuumRisk": False,
        "segData": seg_data,
        "profile": profile,
    }


def solve_inverse(state: Dict[str, Any]) -> Dict[str, Any]:
    """Inverse solver: given P1 and target P2, solve for resulting mass flow rate."""
    geo = get_pipe_dimensions(state)
    D = geo["id"]
    A = math.pi * D * D * 0.25
    P1 = max(100.0, float(state.get("p1", 400000.0)))
    P2_target = max(10.0, float(state.get("p2Target", 250000.0)))
    T1 = max(50.0, float(state.get("tempK", 293.15)))

    r_zero = solve_forward(state, 0.0)
    if P2_target >= r_zero["P2"] - 1e-3:
        res = solve_forward(state, 0.0)
        res["inverseNote"] = "insufficient_pressure" if P2_target > r_zero["P2"] + 5.0 else "zero_flow"
        return res

    if state.get("phase", "liquid") == "liquid":
        lo = 0.0
        hi = 1.0
        for _ in range(40):
            if solve_forward(state, hi)["P2"] <= P2_target:
                break
            hi *= 2.0
        for _ in range(48):
            mid = 0.5 * (lo + hi)
            if solve_forward(state, mid)["P2"] > P2_target:
                lo = mid
            else:
                hi = mid
        res = solve_forward(state, 0.5 * (lo + hi))
        res["inverseNote"] = "ok"
        return res

    mw = float(state.get("mw", 28.97))
    k = max(1.01, float(state.get("k", 1.4)))
    z_fac = max(0.2, float(state.get("z", 1.0)))
    rho1 = get_density_at("gas", P1, T1, float(state.get("rho", 998.2)), mw, z_fac)
    c1 = get_speed_of_sound(k, z_fac, mw, T1)
    ma_crit = 1.0 if state.get("gasModel", "isothermal") == "fanno" else 1.0 / math.sqrt(k)
    mdot_inlet_max = rho1 * A * (ma_crit * c1) * 0.999

    c_lo = 0.0
    c_hi = mdot_inlet_max
    for _ in range(44):
        mid = 0.5 * (c_lo + c_hi)
        if solve_forward(state, mid)["choked"]:
            c_hi = mid
        else:
            c_lo = mid
    mdot_choke = c_lo
    r_choke = solve_forward(state, mdot_choke)

    if P2_target <= r_choke["P2"]:
        r_choke["chokedAtOutlet"] = True
        r_choke["choked"] = True
        r_choke["chokeX"] = r_choke["totalPipeLen"]
        r_choke["inverseNote"] = "choked_outlet"
        r_choke["p2Backpressure"] = P2_target
        return r_choke

    lo = 0.0
    hi = mdot_choke
    for _ in range(48):
        mid = 0.5 * (lo + hi)
        if solve_forward(state, mid)["P2"] > P2_target:
            lo = mid
        else:
            hi = mid
    res = solve_forward(state, 0.5 * (lo + hi))
    res["inverseNote"] = "ok"
    return res


def solve_simulation(state: Dict[str, Any]) -> Dict[str, Any]:
    """Dispatch forward or inverse solver based on simulation state."""
    if state.get("solverMode", "forward") == "forward":
        mdot = flow_display_to_mass_rate(
            float(state.get("flowDisplayVal", 12.0)),
            str(state.get("flowUnit", "m3h")),
            str(state.get("phase", "liquid")),
            float(state.get("p1", 400000.0)),
            float(state.get("tempK", 293.15)),
            float(state.get("rho", 998.2)),
            float(state.get("mw", 28.97)),
            float(state.get("z", 1.0)),
        )
        return solve_forward(state, mdot)
    return solve_inverse(state)
