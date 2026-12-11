"""Educational learning tutor payload generator in Python for PypeSim."""

from typing import Any, Dict, List
from .units import (
    G,
    dp_unit,
    fmt_p,
    get_gas_rspec,
    len_unit,
    m_to_len,
    m_to_small,
    pa_to_display,
    rho_to_display,
    rho_unit,
    small_unit,
    vel_to_display,
    vel_unit,
)


def build_live_insight(result: Dict[str, Any], units: str) -> str:
    abs_pipe = abs(result["dpPipe"])
    abs_fit = abs(result["dpFit"])
    abs_elev = abs(result["dpElev"])
    sum_mag = max(1e-6, abs_pipe + abs_fit + abs_elev)
    pipe_pct = (abs_pipe / sum_mag) * 100.0
    fit_pct = (abs_fit / sum_mag) * 100.0
    elev_pct = (abs_elev / sum_mag) * 100.0

    if result["choked"]:
        model_desc = (
            "Adiabatic Fanno Mach number reached 1.0"
            if result["gasModel"] == "fanno"
            else f"Isothermal Mach limit 1/√k = {result['maCrit']:.3f} reached"
        )
        return (
            f"Sonic choking active: {model_desc} before the pipe exit. "
            "Further downstream pressure reduction cannot increase mass flow."
        )

    if result["regime"]["key"] == "laminar":
        return (
            f"Laminar regime (Re = {round(result['Re'])} < 2300): "
            f"friction factor f = 64/Re = {result['f']:.4f} depends only on Reynolds number, "
            "not pipe wall roughness ε."
        )

    if result["phase"] == "gas" and result["v2"] / max(1e-6, result["v1"]) > 1.15:
        ratio = result["v2"] / max(1e-6, result["v1"])
        return (
            f"Compressible expansion: gas density dropped from "
            f"{rho_to_display(result['rho1'], units):.2f} to "
            f"{rho_to_display(result['rho2'], units):.2f} {rho_unit(units)}, "
            f"accelerating velocity {ratio:.2f}× along the pipe."
        )

    if elev_pct >= pipe_pct and elev_pct >= fit_pct and abs_elev > 100.0:
        direction = "uphill static load" if result["dpElev"] >= 0 else "downhill gravity recovery"
        return (
            f"Elevation-dominated system: static head accounts for {elev_pct:.0f}% "
            f"of pressure change ({direction})."
        )

    if fit_pct > pipe_pct:
        return (
            f"Fittings-dominated system: minor losses contribute {fit_pct:.0f}% of pressure change "
            f"({m_to_len(result['totalFitLeq'], units):.1f} {len_unit(units)} of equivalent length)."
        )

    return (
        f"Friction-dominated turbulent pipe run: straight-pipe wall friction contributes "
        f"{pipe_pct:.0f}% of pressure change (f = {result['f']:.4f} at ε/D = {result['relRough']:.2e})."
    )


def build_tutor_payload(state: Dict[str, Any], r: Dict[str, Any]) -> Dict[str, Any]:
    u = state.get("units", "SI")
    mu = float(state.get("mu", 0.001002))
    mw = float(state.get("mw", 28.97))
    roughness = float(state.get("roughness", 0.000045))

    area_disp = r["A"] * (1e4 if u == "SI" else 1550.0031)
    area_unit = "cm²" if u == "SI" else "in²"
    q_dyn_pa = 0.5 * r["rho1"] * r["v1"] * r["v1"]
    r_spec = get_gas_rspec(mw)
    re_str = f"{r['Re']:.2e}" if r["Re"] >= 10000 else f"{round(r['Re'])}"

    # 5-stage live calculation steps
    step3_formula = (
        "f = 64 / Re"
        if r["regime"]["key"] == "laminar"
        else "f = Hermite(64/Re, Colebrook)"
        if r["regime"]["key"] == "transitional"
        else "1/√f = −2 log₁₀(ε/3.7D + 2.51/Re√f)"
    )

    step5_formula = (
        "ΔP = f(L_tot/D)(ρv²/2) + ρgΔz"
        if r["phase"] == "liquid"
        else "RK4 Fanno ODE + Δz"
        if r["gasModel"] == "fanno"
        else "RK4 Isothermal ODE + Δz"
    )

    step5_note = (
        "Inverse mode bisects ṁ until calculated P₂ matches target P₂."
        if state.get("solverMode") == "inverse"
        else "Stepwise RK4 integration tracks local ρ(x), v(x), and Ma(x)."
        if r["phase"] == "gas"
        else f"Total hydraulic head loss = {m_to_len(r['dpTotal'] / (max(1.0, r['rho1']) * G), u):.2f} {len_unit(u)}."
    )

    steps: List[Dict[str, Any]] = [
        {
            "title": "01. Area & Velocity",
            "formula": "A = πD² / 4 · v₁ = ṁ / (ρ₁A)",
            "lines": [
                f"D = {m_to_small(r['D'], u):.2f} {small_unit(u)}",
                f"A = {area_disp:.2f} {area_unit}",
                f"v₁ = {vel_to_display(r['v1'], u):.2f} {vel_unit(u)}",
                *(
                    [f"v₂ = {vel_to_display(r['v2'], u):.2f} {vel_unit(u)} (expanded)"]
                    if r["phase"] == "gas"
                    else []
                ),
            ],
            "note": f"Mass flux G = {r['G_flux']:.1f} kg/(m²·s) stays constant along the pipe.",
        },
        {
            "title": "02. Reynolds Number",
            "formula": "Re = (ρ · v · D) / μ = (G · D) / μ",
            "lines": [
                f"μ = {mu * 1000:.3g} cP ({mu:.2e} Pa·s)",
                f"Re = {re_str}",
                f"Regime: {r['regime']['label']}",
            ],
            "note": (
                "Re < 2300: Viscous forces dominate (laminar)."
                if r["Re"] < 2300
                else "2300 ≤ Re ≤ 4000: Unstable transitional zone."
                if r["Re"] <= 4000
                else "Re > 4000: Inertial eddies dominate (turbulent)."
            ),
        },
        {
            "title": "03. Friction Factor (f)",
            "formula": step3_formula,
            "lines": [
                f"ε = {m_to_small(roughness, u):.4f} {small_unit(u)}",
                f"ε/D = {r['relRough']:.2e}",
                f"f = {r['f']:.4f}",
            ],
            "note": "Plotted live as the red marker on the Moody diagram above.",
        },
        {
            "title": "04. Equivalent Length",
            "formula": "L_total = L_pipe + Σ L_eq",
            "lines": [
                f"L_pipe = {m_to_len(r['totalPipeLen'], u):.2f} {len_unit(u)}",
                f"L_fit = {m_to_len(r['totalFitLeq'], u):.2f} {len_unit(u)}",
                f"L_total = {m_to_len(r['totalLeq'], u):.2f} {len_unit(u)}",
            ],
            "note": "Fittings use Crane TP-410 L_eq = (L/D)·D or L_eq = K·D/f.",
        },
        {
            "title": "05. Pressure Drop ΔP",
            "formula": step5_formula,
            "lines": [
                f"½ρv² = {q_dyn_pa / 1000:.2f} kPa"
                if r["phase"] == "liquid"
                else f"R_spec = {r_spec:.1f} J/(kg·K)",
                f"ΔP_pipe: {fmt_p(r['dpPipe'], u)} · Fit: {fmt_p(r['dpFit'], u)}",
                f"ΔP_elev: {fmt_p(r['dpElev'], u)} {dp_unit(u)}",
                f"Total ΔP = {fmt_p(r['dpTotal'], u)} {dp_unit(u)}",
            ],
            "note": step5_note,
        },
    ]

    dp_fric_disp = pa_to_display(r["dpPipe"] + r["dpFit"], u)
    v1_disp = vel_to_display(r["v1"], u)
    ratio_elev = abs(r["dpElev"]) / max(1.0, abs(r["dpTotal"]))

    questions = [
        {
            "id": "calc_re",
            "prompt": (
                f"For the current pipe (D = {m_to_small(r['D'], u):.2f} {small_unit(u)}, "
                f"v₁ = {v1_disp:.2f} {vel_unit(u)}), compute the Reynolds number Re = ρ·v·D / μ."
            ),
            "hint": (
                f"Convert D to meters ({r['D']:.4f} m), ρ₁ = {r['rho1']:.2f} kg/m³, "
                f"v₁ = {r['v1']:.3f} m/s, μ = {mu:.3e} Pa·s, then evaluate (ρ·v·D)/μ."
            ),
            "kind": "numeric",
            "expectedValue": r["Re"],
            "unitLabel": "dimensionless",
            "tolerancePct": 5.0,
            "explanation": (
                f"Re = ({r['rho1']:.2f} × {r['v1']:.3f} × {r['D']:.4f}) / {mu:.3e} = "
                f"{re_str} ({r['regime']['label']} regime)."
            ),
        },
        {
            "id": "scaling_q",
            "prompt": (
                "In fully turbulent incompressible pipe flow (constant f), if you double the "
                "volumetric flow rate (2× Q) through the same pipe, by what factor does "
                "friction pressure drop (ΔP_f) change?"
            ),
            "hint": "Look at the velocity term in Darcy-Weisbach: ΔP_f = f · (L/D) · (ρ v² / 2).",
            "kind": "choice",
            "choices": ["2× (doubles)", "4× (quadruples)", "8× (octuples)", "1.41× (square root)"],
            "correctChoice": 1,
            "explanation": "Since velocity v = Q/A doubles and ΔP_f ∝ v², friction pressure drop increases by 2² = 4×.",
        },
        {
            "id": "calc_dp_total",
            "prompt": (
                "Based on the current parameters, what is the total friction pressure drop "
                f"(Pipe + Fittings, excluding elevation) in {dp_unit(u)}?"
            ),
            "hint": (
                f"Sum Straight-Pipe ΔP ({fmt_p(r['dpPipe'], u)} {dp_unit(u)}) and "
                f"Fittings ΔP ({fmt_p(r['dpFit'], u)} {dp_unit(u)}), or evaluate f·(L_total/D)·(ρv²/2)."
            ),
            "kind": "numeric",
            "expectedValue": dp_fric_disp,
            "unitLabel": dp_unit(u),
            "tolerancePct": 6.0,
            "explanation": (
                f"L_total = {m_to_len(r['totalLeq'], u):.2f} {len_unit(u)}. "
                f"Pipe ΔP ({fmt_p(r['dpPipe'], u)}) + Fittings ΔP ({fmt_p(r['dpFit'], u)}) "
                f"= {dp_fric_disp:.3f} {dp_unit(u)}."
            ),
        },
        {
            "id": "laminar_rough",
            "prompt": (
                "If flow is strictly laminar (Re < 2300) and you replace a rough cast-iron pipe "
                "with smooth electropolished tubing of the exact same inner diameter, how does "
                "Darcy friction factor f change?"
            ),
            "hint": "Check the laminar friction formula: f = 64 / Re.",
            "kind": "choice",
            "choices": [
                "It drops significantly because ε/D is smaller",
                "It stays identical (f = 64/Re is independent of roughness)",
                "It increases due to boundary layer thinning",
            ],
            "correctChoice": 1,
            "explanation": (
                "In laminar flow, fluid layers slide smoothly and wall roughness elements remain "
                "buried inside the viscous flow; f = 64/Re does not depend on ε/D."
            ),
        },
        {
            "id": "elev_sign",
            "prompt": (
                f"Right now, elevation Δz = {m_to_len(r['totalDz'], u):.1f} {len_unit(u)}. "
                f"What is the magnitude of the static elevation ΔP_elev = |ρ·g·Δz| in {dp_unit(u)}?"
                if ratio_elev > 0.01
                else f"If you raise the pipe outlet by Δz = +{'10 m' if u == 'SI' else '32.8 ft'} "
                f"for water (ρ = 998.2 kg/m³), how much static pressure head ρ·g·Δz is required in {dp_unit(u)}?"
            ),
            "hint": (
                f"Evaluate ρ₁ ({r['rho1']:.1f} kg/m³) × 9.80665 m/s² × |{r['totalDz']:.2f} m|, "
                f"then convert Pa to {dp_unit(u)}."
                if ratio_elev > 0.01
                else "Use 998.2 × 9.80665 × 10 Pa, and divide by 100,000 Pa/bar."
                if u == "SI"
                else "Use 998.2 × 9.80665 × 10 Pa (= 97,890 Pa) and divide by 6,894.76 Pa/psi."
            ),
            "kind": "numeric",
            "expectedValue": (
                pa_to_display(abs(r["dpElev"]), u)
                if ratio_elev > 0.01
                else pa_to_display(97890.0, u)
            ),
            "unitLabel": dp_unit(u),
            "tolerancePct": 5.0,
            "explanation": (
                f"|ΔP_elev| = {pa_to_display(abs(r['dpElev']), u):.3f} {dp_unit(u)}."
                if ratio_elev > 0.01
                else f"998.2 × 9.80665 × 10 = 97,890 Pa ≈ {pa_to_display(97890.0, u):.2f} {dp_unit(u)}."
            ),
        },
    ]

    return {
        "liveInsight": build_live_insight(r, u),
        "steps": steps,
        "questions": questions,
    }
