"""Pure-Python report exporter generating PDF, Word (.docx), and Excel (.xlsx) reports for PypeSim."""

import base64
import datetime
import io
import math
import re
import zipfile
import zlib
from typing import Any, Dict, List, Optional, Tuple
from xml.sax.saxutils import escape as xml_escape

from .presets import GAS_PRESETS, LIQUID_PRESETS, PIPE_TABLES
from .units import (
    G,
    dp_unit,
    fmt_num,
    fmt_p,
    get_pipe_dimensions,
    k_to_temp,
    len_unit,
    m_to_len,
    m_to_small,
    p_unit,
    pa_to_display,
    rho_to_display,
    rho_unit,
    small_unit,
    temp_unit,
    vel_to_display,
    vel_unit,
)

MIME_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


def _safe_filename_stem(title: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "-", title.strip().lower()).strip("-")
    return cleaned[:48] if cleaned else "pypesim-report"


def _compute_fit_contribution(r: Dict[str, Any]) -> Dict[str, Any]:
    dp_total = float(r.get("dpTotal", 0.0))
    dp_pipe = float(r.get("dpPipe", 0.0))
    dp_fit = float(r.get("dpFit", 0.0))
    dp_elev = float(r.get("dpElev", 0.0))
    total_fit_leq = float(r.get("totalFitLeq", 0.0))
    total_leq = float(r.get("totalLeq", 0.0))

    has_net_gain = dp_total <= 1e-3
    dp_fric = dp_pipe + dp_fit
    abs_sum = max(1e-6, abs(dp_pipe) + abs(dp_fit) + abs(dp_elev))

    return {
        "fitPctOfTotal": (dp_fit / dp_total) * 100.0 if not has_net_gain else None,
        "pipePctOfTotal": (dp_pipe / dp_total) * 100.0 if not has_net_gain else None,
        "elevPctOfTotal": (dp_elev / dp_total) * 100.0 if not has_net_gain else None,
        "fitPctOfFriction": (dp_fit / dp_fric) * 100.0 if dp_fric > 1e-6 else 0.0,
        "fitPctOfAbsBudget": (abs(dp_fit) / abs_sum) * 100.0,
        "pipePctOfAbsBudget": (abs(dp_pipe) / abs_sum) * 100.0,
        "elevPctOfAbsBudget": (abs(dp_elev) / abs_sum) * 100.0,
        "fitPctOfLength": (total_fit_leq / total_leq) * 100.0 if total_leq > 1e-9 else 0.0,
        "hasNetPressureGain": has_net_gain,
    }


def _build_report_context(state: Dict[str, Any], r: Dict[str, Any], title: str) -> Dict[str, Any]:
    u = str(state.get("units", "SI"))
    if u not in ("SI", "IMP"):
        u = "SI"

    clean_title = (title or "").strip() or "PypeSim Hydraulic & Pressure Drop Report"
    clean_title = clean_title[:120]
    timestamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")

    phase = r.get("phase", "liquid")
    gas_model = r.get("gasModel")
    solver_mode = state.get("solverMode", "forward")

    if phase == "liquid":
        p_id = state.get("liquidPreset", "custom")
        preset = next((x for x in LIQUID_PRESETS if x["id"] == p_id), None)
        fluid_name = preset["name"] if preset else "Custom Liquid"
        mode_label = "Liquid (Incompressible Darcy-Weisbach)"
    else:
        p_id = state.get("gasPreset", "custom")
        preset = next((x for x in GAS_PRESETS if x["id"] == p_id), None)
        fluid_name = preset["name"] if preset else "Custom Gas"
        mode_label = (
            "Gas (Compressible Adiabatic Fanno)"
            if gas_model == "fanno"
            else "Gas (Compressible Isothermal)"
        )

    solver_label = "Forward (Flow & P₁ → P₂)" if solver_mode == "forward" else "Inverse (P₁ & P₂ → Flow)"
    unit_label = "SI (bar, m, °C)" if u == "SI" else "Imperial (psi, ft, °F)"

    pipe_std = state.get("pipeStd", "sch40")
    std_names = {
        "sch40": "Steel Schedule 40",
        "sch80": "Steel Schedule 80",
        "bpe": "ASME BPE Tubing",
        "custom": "Custom Inner Diameter",
    }
    if pipe_std != "custom" and pipe_std in PIPE_TABLES:
        tbl = PIPE_TABLES[pipe_std]
        idx = min(max(0, int(state.get("pipeSizeIdx", 0))), len(tbl) - 1)
        size_label = tbl[idx]["label"]
    else:
        size_label = f"{m_to_small(r['D'], u):.2f} {small_unit(u)} ID"
    pipe_spec = f"{std_names.get(pipe_std, pipe_std)} — {size_label}"

    fit_share = _compute_fit_contribution(r)
    fit_pct_str = (
        f"{fit_share['fitPctOfTotal']:.1f}%"
        if fit_share["fitPctOfTotal"] is not None
        else f"— ({fit_share['fitPctOfAbsBudget']:.1f}% of |ΔP|)"
    )

    m_kgh = r["mdot"] * 3600.0
    m_lbh = m_kgh / 0.45359237
    q1_m3h = (r["mdot"] / max(1e-6, r["rho1"])) * 3600.0
    q1_gpm = (r["mdot"] / max(1e-6, r["rho1"])) * (60.0 / 0.003785411784)

    flow_summary = (
        f"{fmt_num(m_kgh, 1)} kg/h ({fmt_num(q1_m3h, 2)} m³/h)"
        if u == "SI"
        else f"{fmt_num(m_lbh, 1)} lb/h ({fmt_num(q1_gpm, 1)} GPM)"
    )

    head_m = r["dpTotal"] / (max(1.0, r["rho1"]) * G)
    re_str = f"{r['Re']:.2e}" if r["Re"] >= 10000 else f"{round(r['Re'])}"

    alerts: List[str] = []
    if r.get("choked"):
        alerts.append(
            f"CHOKED FLOW DETECTED: Sonic limit (Ma_max = {r.get('maCrit', 1.0):.3f}) reached at x = "
            f"{m_to_len(r.get('chokeX') or 0.0, u):.2f} {len_unit(u)}."
        )
    if r.get("regime", {}).get("key") == "transitional":
        alerts.append(
            f"TRANSITIONAL FLOW (Re = {round(r['Re'])}): Darcy friction factor is blended between laminar and turbulent."
        )
    if r.get("vacuumRisk"):
        alerts.append(
            f"VACUUM / CAVITATION RISK: Outlet pressure dropped below zero ({fmt_p(r['P2'], u)} {p_unit(u)})."
        )
    if r.get("inverseNote") == "insufficient_pressure":
        alerts.append("INSUFFICIENT DRIVING PRESSURE: Net forward flow is zero under target P₁ and P₂.")

    kpis = [
        ("Total Pressure Drop (ΔP_total)", f"{fmt_p(r['dpTotal'], u)} {dp_unit(u)}", "100.0%" if not fit_share["hasNetPressureGain"] else "Net P gain"),
        (
            "Straight-Pipe Friction (ΔP_pipe)",
            f"{fmt_p(r['dpPipe'], u)} {dp_unit(u)}",
            f"{fit_share['pipePctOfTotal']:.1f}%" if fit_share["pipePctOfTotal"] is not None else f"{fit_share['pipePctOfAbsBudget']:.1f}% |ΔP|",
        ),
        (
            "Fittings & Valves Loss (ΔP_fit)",
            f"{fmt_p(r['dpFit'], u)} {dp_unit(u)}",
            fit_pct_str,
        ),
        (
            "Elevation Static Head (ΔP_elev)",
            f"{fmt_p(r['dpElev'], u)} {dp_unit(u)}",
            f"{fit_share['elevPctOfTotal']:.1f}%" if fit_share["elevPctOfTotal"] is not None else f"{fit_share['elevPctOfAbsBudget']:.1f}% |ΔP|",
        ),
        ("Fittings Share of Friction ΔP", f"{fit_share['fitPctOfFriction']:.1f}%", "ΔP_fit / (ΔP_pipe + ΔP_fit)"),
        ("Fittings Equivalent Length Share", f"{fit_share['fitPctOfLength']:.1f}%", f"{m_to_len(r['totalFitLeq'], u):.2f} / {m_to_len(r['totalLeq'], u):.2f} {len_unit(u)}"),
        ("Inlet → Outlet Pressure (P₁ → P₂)", f"{fmt_p(r['P1'], u)} → {fmt_p(r['P2'], u)} {p_unit(u)}", f"ΔP/P₁ = {(r['dpTotal'] / max(1.0, r['P1']) * 100):.1f}%"),
        ("Flow Rate (Mass / Volumetric)", flow_summary, f"G = {r['G_flux']:.1f} kg/(m²·s)"),
        ("Velocity (v₁ → v₂)", f"{vel_to_display(r['v1'], u):.2f} → {vel_to_display(r['v2'], u):.2f} {vel_unit(u)}", "Constant" if phase == "liquid" else "Expanded"),
        ("Density (ρ₁ → ρ₂) & Viscosity (μ)", f"{rho_to_display(r['rho1'], u):.2f} → {rho_to_display(r['rho2'], u):.2f} {rho_unit(u)}", f"μ = {float(state.get('mu', 0.001)) * 1000:.3g} cP"),
        ("Reynolds Number & Flow Regime", f"{re_str} ({r['regime']['label']})", f"f = {r['f']:.4f} · ε/D = {r['relRough']:.2e}"),
        ("Pipe ID & Surface Roughness (ε)", f"{m_to_small(r['D'], u):.2f} {small_unit(u)}", f"ε = {m_to_small(float(state.get('roughness', 4.5e-5)), u):.4f} {small_unit(u)}"),
        ("Total Length & Elevation (L / Δz)", f"L_pipe = {m_to_len(r['totalPipeLen'], u):.2f} {len_unit(u)}", f"Δz = {r['totalDz']:+.2f} m" if u == "SI" else f"Δz = {m_to_len(r['totalDz'], u):+.2f} ft"),
    ]

    if phase == "gas":
        kpis.append((
            "Mach Number & Sonic Status",
            f"Ma₁ = {r['ma1']:.3f} → Ma₂ = {r['ma2']:.3f}",
            f"Ma_max = {r['maCrit']:.3f} ({'CHOKED' if r['choked'] else 'Subsonic'})",
        ))
        kpis.append((
            "Gas Temperature (T₁ → T₂)",
            f"{k_to_temp(r['T1'], u):.1f} → {k_to_temp(r['T2'], u):.1f} {temp_unit(u)}",
            f"L* = {m_to_len(r['lStar'], u):.2f} {len_unit(u)}" if r.get("lStar") is not None else "Isothermal",
        ))
    else:
        kpis.append((
            "Total Hydraulic Head Loss",
            f"{m_to_len(head_m, u):.2f} {len_unit(u)}",
            "VACUUM RISK" if r.get("vacuumRisk") else "Positive Outlet P",
        ))

    segments_rows = []
    for seg in r.get("segData", []):
        segments_rows.append({
            "num": f"#{seg['idx'] + 1}",
            "len": m_to_len(seg["L"], u),
            "dz": m_to_len(seg["dz"], u),
            "sinTheta": seg["sinTheta"],
            "fitCount": sum(ft["calc"]["qty"] for ft in seg["fittings"]),
            "fitLeq": m_to_len(seg["leqFit"], u),
        })

    fittings_rows = []
    dp_fric = max(1e-6, r["dpPipe"] + r["dpFit"])
    abs_sum = max(1e-6, abs(r["dpPipe"]) + abs(r["dpFit"]) + abs(r["dpElev"]))
    for seg in r.get("segData", []):
        for ft in seg.get("fittings", []):
            calc = ft["calc"]
            ft_dp = float(calc.get("dp", 0.0))
            ft_pct_total = (
                (ft_dp / r["dpTotal"]) * 100.0
                if not fit_share["hasNetPressureGain"]
                else (abs(ft_dp) / abs_sum) * 100.0
            )
            ft_pct_fric = (ft_dp / dp_fric) * 100.0
            mode_tag = (
                f"K = {calc['singleK']:.2f}"
                if calc["def"]["mode"] == "K"
                else f"L/D = {calc['singleLD']:.0f}"
            )
            fittings_rows.append({
                "name": calc["def"]["name"],
                "seg": f"#{seg['idx'] + 1}",
                "qty": int(calc["qty"]),
                "factor": mode_tag,
                "leq": m_to_len(calc["totalLeq"], u),
                "dp": pa_to_display(ft_dp, u),
                "dpStr": fmt_p(ft_dp, u),
                "pctTotal": ft_pct_total,
                "pctFric": ft_pct_fric,
            })

    profile = r.get("profile", [])
    profile_rows = []
    for pt in profile:
        profile_rows.append({
            "x": m_to_len(pt["x"], u),
            "z": m_to_len(pt["z"], u),
            "P": pa_to_display(pt["P"], u),
            "v": vel_to_display(pt["v"], u),
            "T": k_to_temp(pt["T"], u),
            "rho": rho_to_display(pt["rho"], u),
            "ma": pt["ma"],
        })

    # Sample ~18 rows evenly for PDF/Word tables
    sampled_profile = []
    if profile_rows:
        target = min(18, len(profile_rows))
        if target == len(profile_rows):
            sampled_profile = profile_rows
        else:
            seen = set()
            for i in range(target):
                idx = round(i * (len(profile_rows) - 1) / max(1, target - 1))
                if idx not in seen:
                    seen.add(idx)
                    sampled_profile.append(profile_rows[idx])

    return {
        "title": clean_title,
        "timestamp": timestamp,
        "units": u,
        "phase": phase,
        "fluidName": fluid_name,
        "modeLabel": mode_label,
        "solverLabel": solver_label,
        "unitLabel": unit_label,
        "pipeSpec": pipe_spec,
        "alerts": alerts,
        "fitShare": fit_share,
        "kpis": kpis,
        "segments": segments_rows,
        "fittings": fittings_rows,
        "profileAll": profile_rows,
        "profileSampled": sampled_profile,
        "rawResult": r,
    }


# ---------------------------------------------------------------------------
# EXCEL (.xlsx) GENERATOR (Pure Python OOXML SpreadsheetML)
# ---------------------------------------------------------------------------

def _col_letter(idx: int) -> str:
    res = ""
    n = idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        res = chr(65 + rem) + res
    return res


def _xlsx_cell(row_idx: int, col_idx: int, value: Any, style: int = 0) -> str:
    ref = f"{_col_letter(col_idx)}{row_idx}"
    if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value)):
        return f'<c r="{ref}" s="{style}" t="n"><v>{value}</v></c>'
    txt = xml_escape(str(value if value is not None else ""))
    return f'<c r="{ref}" s="{style}" t="inlineStr"><is><t>{txt}</t></is></c>'


def _xlsx_sheet_xml(
    rows: List[Tuple[int, List[Any], int]],
    col_widths: List[float],
    freeze_row: int = 0,
) -> bytes:
    cols_xml = "".join(
        f'<col min="{i + 1}" max="{i + 1}" width="{w:.1f}" customWidth="1"/>'
        for i, w in enumerate(col_widths)
    )
    sheet_views = (
        f'<sheetViews><sheetView workbookViewId="0">'
        f'<pane ySplit="{freeze_row}" topLeftCell="A{freeze_row + 1}" activePane="bottomLeft" state="frozen"/>'
        f'</sheetView></sheetViews>'
        if freeze_row > 0
        else '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'
    )
    body_rows = []
    for r_num, vals, default_style in rows:
        cells = []
        for c_idx, cell_spec in enumerate(vals, start=1):
            if isinstance(cell_spec, tuple):
                val, st = cell_spec
            else:
                val, st = cell_spec, default_style
            cells.append(_xlsx_cell(r_num, c_idx, val, st))
        body_rows.append(f'<row r="{r_num}">{"".join(cells)}</row>')

    xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"{sheet_views}"
        f"<cols>{cols_xml}</cols>"
        f'<sheetData>{"".join(body_rows)}</sheetData>'
        "</worksheet>"
    )
    return xml.encode("utf-8")


def generate_xlsx(ctx: Dict[str, Any]) -> bytes:
    u = ctx["units"]
    fs = ctx["fitShare"]

    # Style indices:
    # 0 = normal text, 1 = title bold 14pt, 2 = section banner white on slate,
    # 3 = table header bold on gray, 4 = numeric 2dp, 5 = amber highlight, 6 = numeric 4dp
    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<numFmts count="2">'
        '<numFmt numFmtId="164" formatCode="0.00"/>'
        '<numFmt numFmtId="165" formatCode="0.0000"/>'
        '</numFmts>'
        '<fonts count="4">'
        '<font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>'
        '<font><b/><sz val="14"/><color rgb="FF0F172A"/><name val="Calibri"/></font>'
        '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
        '<font><b/><sz val="10"/><color rgb="FF92400E"/><name val="Calibri"/></font>'
        '</fonts>'
        '<fills count="5">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>'
        '</fills>'
        '<borders count="2">'
        '<border><left/><right/><top/><bottom/><diagonal/></border>'
        '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right>'
        '<top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>'
        '</borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="7">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0"/>'
        '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>'
        '</cellXfs>'
        '</styleSheet>'
    ).encode("utf-8")

    # Sheet 1: Summary & KPIs
    s1_rows: List[Tuple[int, List[Any], int]] = [
        (1, [(ctx["title"], 1)], 0),
        (2, [("Generated", 3), (ctx["timestamp"], 0), ("Unit System", 3), (ctx["unitLabel"], 0)], 0),
        (3, [("Fluid", 3), (ctx["fluidName"], 0), ("Thermodynamic Model", 3), (ctx["modeLabel"], 0)], 0),
        (4, [("Pipe Specification", 3), (ctx["pipeSpec"], 0), ("Solver Direction", 3), (ctx["solverLabel"], 0)], 0),
        (6, [("Parameter / Hydraulic Metric", 2), ("Value", 2), ("Share / Notes", 2)], 2),
    ]
    r_idx = 7
    for label, val, note in ctx["kpis"]:
        st = 5 if "Fittings" in label else 0
        s1_rows.append((r_idx, [(label, st), (val, st), (note, st)], st))
        r_idx += 1

    if ctx["alerts"]:
        r_idx += 1
        s1_rows.append((r_idx, [("Engineering Warnings / Advisories", 2), ("", 2), ("", 2)], 2))
        r_idx += 1
        for alert in ctx["alerts"]:
            s1_rows.append((r_idx, [(alert, 5), ("", 5), ("", 5)], 5))
            r_idx += 1

    sheet1 = _xlsx_sheet_xml(s1_rows, [38.0, 32.0, 34.0], freeze_row=6)

    # Sheet 2: Segments & Fittings
    s2_rows: List[Tuple[int, List[Any], int]] = [
        (1, [(f"{ctx['title']} — Segments & Fittings", 1)], 0),
        (3, [("PIPE SEGMENTS & ELEVATION PROFILE", 2), ("", 2), ("", 2), ("", 2), ("", 2), ("", 2)], 2),
        (
            4,
            [
                ("Segment", 3),
                (f"Length ({len_unit(u)})", 3),
                (f"Elevation Δz ({len_unit(u)})", 3),
                ("Slope sin(θ)", 3),
                ("Fitting Qty", 3),
                (f"Segment L_eq ({len_unit(u)})", 3),
            ],
            3,
        ),
    ]
    row_num = 5
    for seg in ctx["segments"]:
        s2_rows.append((
            row_num,
            [
                (seg["num"], 0),
                (round(seg["len"], 3), 4),
                (round(seg["dz"], 3), 4),
                (round(seg["sinTheta"], 4), 6),
                (seg["fitCount"], 0),
                (round(seg["fitLeq"], 3), 4),
            ],
            0,
        ))
        row_num += 1

    row_num += 1
    s2_rows.append((
        row_num,
        [("PIPE FITTINGS & PRESSURE DROP CONTRIBUTION", 2), ("", 2), ("", 2), ("", 2), ("", 2), ("", 2), ("", 2), ("", 2)],
        2,
    ))
    row_num += 1
    pct_col_label = "% of Overall ΔP" if not fs["hasNetPressureGain"] else "% of |ΔP| Budget"
    s2_rows.append((
        row_num,
        [
            ("Fitting / Valve Type", 3),
            ("Segment", 3),
            ("Qty", 3),
            ("Loss Factor", 3),
            (f"Total L_eq ({len_unit(u)})", 3),
            (f"ΔP Loss ({dp_unit(u)})", 3),
            (pct_col_label, 5),
            ("% of Friction ΔP", 3),
        ],
        3,
    ))
    row_num += 1

    if ctx["fittings"]:
        for ft in ctx["fittings"]:
            s2_rows.append((
                row_num,
                [
                    (ft["name"], 0),
                    (ft["seg"], 0),
                    (ft["qty"], 0),
                    (ft["factor"], 0),
                    (round(ft["leq"], 3), 4),
                    (round(ft["dp"], 4), 6),
                    (round(ft["pctTotal"], 2), 5),
                    (round(ft["pctFric"], 2), 4),
                ],
                0,
            ))
            row_num += 1
        r = ctx["rawResult"]
        total_pct_val = fs["fitPctOfTotal"] if fs["fitPctOfTotal"] is not None else fs["fitPctOfAbsBudget"]
        s2_rows.append((
            row_num,
            [
                ("TOTAL FITTINGS CONTRIBUTION", 5),
                ("All", 5),
                (sum(f["qty"] for f in ctx["fittings"]), 5),
                ("—", 5),
                (round(m_to_len(r["totalFitLeq"], u), 3), 5),
                (round(pa_to_display(r["dpFit"], u), 4), 5),
                (round(total_pct_val, 2), 5),
                (round(fs["fitPctOfFriction"], 2), 5),
            ],
            5,
        ))
    else:
        s2_rows.append((row_num, [("No fittings configured (straight pipe run only)", 0)], 0))

    sheet2 = _xlsx_sheet_xml(s2_rows, [32.0, 14.0, 14.0, 16.0, 18.0, 18.0, 18.0, 18.0])

    # Sheet 3: Axial Profile
    s3_rows: List[Tuple[int, List[Any], int]] = [
        (
            1,
            [
                (f"Distance x ({len_unit(u)})", 2),
                (f"Elevation z ({len_unit(u)})", 2),
                (f"Pressure P ({p_unit(u)})", 2),
                (f"Velocity v ({vel_unit(u)})", 2),
                (f"Temp T ({temp_unit(u)})", 2),
                (f"Density ρ ({rho_unit(u)})", 2),
                ("Mach Ma", 2),
            ],
            2,
        )
    ]
    for idx, pt in enumerate(ctx["profileAll"], start=2):
        s3_rows.append((
            idx,
            [
                (round(pt["x"], 3), 4),
                (round(pt["z"], 3), 4),
                (round(pt["P"], 4), 6),
                (round(pt["v"], 3), 4),
                (round(pt["T"], 2), 4),
                (round(pt["rho"], 3), 4),
                (round(pt["ma"], 4), 6),
            ],
            4,
        ))
    sheet3 = _xlsx_sheet_xml(s3_rows, [18.0, 18.0, 18.0, 18.0, 16.0, 18.0, 14.0], freeze_row=1)

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '</Types>'
    ).encode("utf-8")

    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>'
    ).encode("utf-8")

    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets>'
        '<sheet name="Summary &amp; KPIs" sheetId="1" r:id="rId1"/>'
        '<sheet name="Segments &amp; Fittings" sheetId="2" r:id="rId2"/>'
        '<sheet name="Axial Profile" sheetId="3" r:id="rId3"/>'
        '</sheets>'
        '</workbook>'
    ).encode("utf-8")

    workbook_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>'
        '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '</Relationships>'
    ).encode("utf-8")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet1)
        zf.writestr("xl/worksheets/sheet2.xml", sheet2)
        zf.writestr("xl/worksheets/sheet3.xml", sheet3)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# WORD (.docx) GENERATOR (Pure Python OOXML WordprocessingML)
# ---------------------------------------------------------------------------

def _w_p(text: str, bold: bool = False, size_half_pt: int = 20, color: str = "0F172A", space_after: int = 80, space_before: int = 0) -> str:
    b_tag = "<w:b/>" if bold else ""
    return (
        f'<w:p><w:pPr><w:spacing w:before="{space_before}" w:after="{space_after}"/></w:pPr>'
        f'<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>{b_tag}'
        f'<w:color w:val="{color}"/><w:sz w:val="{size_half_pt}"/><w:szCs w:val="{size_half_pt}"/></w:rPr>'
        f'<w:t xml:space="preserve">{xml_escape(text)}</w:t></w:r></w:p>'
    )


def _w_table(headers: List[str], rows: List[List[str]], col_widths: List[int], highlight_rows: Optional[set] = None) -> str:
    grid = "".join(f'<w:gridCol w:w="{w}"/>' for w in col_widths)
    borders = (
        '<w:tblBorders>'
        '<w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>'
        '<w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>'
        '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>'
        '<w:left w:val="none"/><w:right w:val="none"/><w:insideV w:val="none"/>'
        '</w:tblBorders>'
    )
    total_w = sum(col_widths)
    tbl_pr = (
        f'<w:tblPr><w:tblW w:w="{total_w}" w:type="dxa"/>{borders}'
        '<w:tblCellMar><w:top w:w="70" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/>'
        '<w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>'
    )

    def make_row(cells: List[str], fill: Optional[str], bold: bool, text_color: str) -> str:
        tcs = []
        for idx, text in enumerate(cells):
            w = col_widths[idx]
            shd = f'<w:shd w:val="clear" w:color="auto" w:fill="{fill}"/>' if fill else ""
            tcs.append(
                f'<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/>{shd}</w:tcPr>'
                f'{_w_p(text, bold=bold, size_half_pt=18, color=text_color, space_after=0)}</w:tc>'
            )
        return f'<w:tr>{"".join(tcs)}</w:tr>'

    tr_xml = [make_row(headers, "0F172A", True, "FFFFFF")]
    for r_i, row in enumerate(rows):
        is_hi = highlight_rows is not None and r_i in highlight_rows
        fill = "FEF3C7" if is_hi else ("F8FAFC" if r_i % 2 == 1 else None)
        color = "92400E" if is_hi else "1E293B"
        tr_xml.append(make_row(row, fill, is_hi, color))

    return f'<w:tbl>{tbl_pr}<w:tblGrid>{grid}</w:tblGrid>{"".join(tr_xml)}</w:tbl>'


def generate_docx(ctx: Dict[str, Any]) -> bytes:
    u = ctx["units"]
    fs = ctx["fitShare"]
    parts: List[str] = [
        _w_p(ctx["title"], bold=True, size_half_pt=32, color="0F172A", space_after=40),
        _w_p(
            f"Generated {ctx['timestamp']}  ·  PypeSim Hydraulic Simulation Report  ·  {ctx['unitLabel']}",
            bold=False,
            size_half_pt=18,
            color="475569",
            space_after=140,
        ),
        _w_table(
            ["Configuration Parameter", "Value"],
            [
                ["Fluid & Conditions", ctx["fluidName"]],
                ["Thermodynamic Model", ctx["modeLabel"]],
                ["Solver Direction", ctx["solverLabel"]],
                ["Pipe Standard & Size", ctx["pipeSpec"]],
            ],
            [3200, 6160],
        ),
    ]

    if ctx["alerts"]:
        parts.append(_w_p("Engineering Warnings & Advisories", bold=True, size_half_pt=22, color="B45309", space_before=160, space_after=60))
        for alert in ctx["alerts"]:
            parts.append(_w_p(f"• {alert}", bold=True, size_half_pt=18, color="991B1B", space_after=40))

    parts.append(_w_p("1. Executive Hydraulic Summary & Pressure Drop Breakdown", bold=True, size_half_pt=24, color="0369A1", space_before=200, space_after=80))
    kpi_rows = [[a, b, c] for a, b, c in ctx["kpis"]]
    hi_kpis = {i for i, row in enumerate(kpi_rows) if "Fittings" in row[0]}
    parts.append(_w_table(["Metric", "Result", "Share / Context"], kpi_rows, [3800, 3100, 2460], highlight_rows=hi_kpis))

    parts.append(_w_p("2. Pipe Segments & Elevation Profile", bold=True, size_half_pt=24, color="0369A1", space_before=220, space_after=80))
    seg_rows = [
        [
            s["num"],
            f"{s['len']:.2f}",
            f"{s['dz']:+.2f}",
            f"{s['sinTheta']:+.4f}",
            str(s["fitCount"]),
            f"{s['fitLeq']:.2f}",
        ]
        for s in ctx["segments"]
    ]
    parts.append(_w_table(
        ["Seg", f"Length ({len_unit(u)})", f"Δz ({len_unit(u)})", "sin(θ)", "Fittings", f"L_eq ({len_unit(u)})"],
        seg_rows,
        [960, 1700, 1700, 1600, 1400, 2000],
    ))

    parts.append(_w_p("3. Pipe Fittings & Overall Pressure Drop Contribution", bold=True, size_half_pt=24, color="0369A1", space_before=220, space_after=80))
    if ctx["fittings"]:
        fit_rows = [
            [
                f["name"],
                f["seg"],
                str(f["qty"]),
                f["factor"],
                f"{f['leq']:.2f}",
                f["dpStr"],
                f"{f['pctTotal']:.1f}%",
            ]
            for f in ctx["fittings"]
        ]
        r = ctx["rawResult"]
        tot_pct = fs["fitPctOfTotal"] if fs["fitPctOfTotal"] is not None else fs["fitPctOfAbsBudget"]
        fit_rows.append([
            "Total Fittings Contribution",
            "All",
            str(sum(f["qty"] for f in ctx["fittings"])),
            "—",
            f"{m_to_len(r['totalFitLeq'], u):.2f}",
            fmt_p(r["dpFit"], u),
            f"{tot_pct:.1f}%",
        ])
        parts.append(_w_table(
            ["Fitting / Valve", "Seg", "Qty", "Crane Factor", f"L_eq ({len_unit(u)})", f"ΔP ({dp_unit(u)})", "% of ΔP" if not fs["hasNetPressureGain"] else "% |ΔP|"],
            fit_rows,
            [2700, 760, 700, 1400, 1250, 1250, 1300],
            highlight_rows={len(fit_rows) - 1},
        ))
    else:
        parts.append(_w_p("No fittings configured (straight pipe run only).", size_half_pt=19, color="475569"))

    parts.append(_w_p("4. Axial Flow Profile (Sampled Stations)", bold=True, size_half_pt=24, color="0369A1", space_before=220, space_after=80))
    prof_rows = [
        [
            f"{pt['x']:.2f}",
            f"{pt['z']:+.2f}",
            f"{pt['P']:.3f}",
            f"{pt['v']:.2f}",
            f"{pt['T']:.1f}",
            f"{pt['rho']:.2f}",
            f"{pt['ma']:.3f}",
        ]
        for pt in ctx["profileSampled"]
    ]
    parts.append(_w_table(
        [f"x ({len_unit(u)})", f"z ({len_unit(u)})", f"P ({p_unit(u)})", f"v ({vel_unit(u)})", f"T ({temp_unit(u)})", f"ρ ({rho_unit(u)})", "Ma"],
        prof_rows,
        [1300, 1300, 1500, 1350, 1250, 1500, 1160],
    ))

    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        '<w:body>'
        f'{"".join(parts)}'
        '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>'
        '<w:pgMar w:top="1080" w:right="1440" w:bottom="1080" w:left="1440"/></w:sectPr>'
        '</w:body></w:document>'
    ).encode("utf-8")

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        '</Types>'
    ).encode("utf-8")

    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        '</Relationships>'
    ).encode("utf-8")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("word/document.xml", document_xml)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# PDF GENERATOR (Pure Python PDF 1.4 with Vector Charts & Multi-Page Tables)
# ---------------------------------------------------------------------------

_PDF_REPLACEMENTS = {
    "Δ": "d",
    "ρ": "rho",
    "μ": "mu",
    "ε": "eps",
    "ṁ": "m_dot",
    "θ": "theta",
    "π": "pi",
    "→": "->",
    "—": "-",
    "–": "-",
    "·": " / ",
    "≥": ">=",
    "≤": "<=",
    "√": "sqrt",
    "₁": "1",
    "₂": "2",
    "²": "^2",
    "³": "^3",
    "°": " deg ",
    "•": "*",
    "✖": "x",
    "●": "*",
    "▲": "^",
}


def _pdf_text(s: str) -> str:
    out = s
    for k, v in _PDF_REPLACEMENTS.items():
        out = out.replace(k, v)
    # Strip any remaining non-ASCII safely for Helvetica WinAnsiEncoding
    safe = "".join(ch if 32 <= ord(ch) <= 126 else " " for ch in out)
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _rgb(hex_color: str) -> str:
    h = hex_color.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return f"{r:.3f} {g:.3f} {b:.3f}"


class _PdfCanvas:
    def __init__(self, width: float = 612.0, height: float = 792.0) -> None:
        self.width = width
        self.height = height
        self.pages: List[List[str]] = [[]]
        self.y = height - 42.0

    def new_page(self) -> None:
        self.pages.append([])
        self.y = self.height - 46.0

    def ensure_space(self, needed: float) -> None:
        if self.y - needed < 48.0:
            self.new_page()

    def cmd(self, line: str) -> None:
        self.pages[-1].append(line)

    def rect(self, x: float, y_bottom: float, w: float, h: float, fill: Optional[str] = None, stroke: Optional[str] = None, lw: float = 0.6) -> None:
        if fill:
            self.cmd(f"{_rgb(fill)} rg")
        if stroke:
            self.cmd(f"{lw:.2f} w {_rgb(stroke)} RG")
        op = "B" if (fill and stroke) else ("f" if fill else "S")
        self.cmd(f"{x:.2f} {y_bottom:.2f} {w:.2f} {h:.2f} re {op}")

    def line(self, x1: float, y1: float, x2: float, y2: float, stroke: str = "CBD5E1", lw: float = 0.6, dashed: bool = False) -> None:
        dash = "[3 2] 0 d" if dashed else "[] 0 d"
        self.cmd(f"{lw:.2f} w {dash} {_rgb(stroke)} RG {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S [] 0 d")

    def text(self, x: float, y: float, txt: str, font: str = "F1", size: float = 9.0, color: str = "0F172A", align: str = "left", max_chars: int = 140) -> None:
        raw = txt[:max_chars]
        escaped = _pdf_text(raw)
        tx = x
        if align == "right":
            # Approximate width for Helvetica/Courier
            factor = 0.60 if font in ("F3", "F4") else 0.50
            tx = x - len(raw) * size * factor
        self.cmd(f"BT /{font} {size:.1f} Tf {_rgb(color)} rg {tx:.2f} {y:.2f} Td ({escaped}) Tj ET")

    def draw_table(
        self,
        headers: List[str],
        rows: List[List[str]],
        col_widths: List[float],
        col_aligns: Optional[List[str]] = None,
        highlight_rows: Optional[set] = None,
    ) -> None:
        x0 = 42.0
        total_w = sum(col_widths)
        row_h = 16.5

        def render_header() -> None:
            self.ensure_space(row_h * 2.5)
            self.rect(x0, self.y - row_h, total_w, row_h, fill="0F172A")
            cx = x0
            for idx, h in enumerate(headers):
                al = col_aligns[idx] if col_aligns else "left"
                tx = cx + col_widths[idx] - 5.0 if al == "right" else cx + 5.0
                self.text(tx, self.y - 11.5, h, font="F2", size=8.0, color="FFFFFF", align=al, max_chars=48)
                cx += col_widths[idx]
            self.y -= row_h

        render_header()
        for r_i, row in enumerate(rows):
            if self.y - row_h < 48.0:
                self.new_page()
                render_header()
            is_hi = highlight_rows is not None and r_i in highlight_rows
            fill = "FEF3C7" if is_hi else ("F8FAFC" if r_i % 2 == 1 else "FFFFFF")
            self.rect(x0, self.y - row_h, total_w, row_h, fill=fill, stroke="E2E8F0", lw=0.4)
            cx = x0
            for idx, val in enumerate(row):
                al = col_aligns[idx] if col_aligns else "left"
                tx = cx + col_widths[idx] - 5.0 if al == "right" else cx + 5.0
                font = "F4" if (al == "right" and is_hi) else ("F3" if al == "right" else ("F2" if is_hi else "F1"))
                color = "92400E" if is_hi else "1E293B"
                max_ch = max(8, int(col_widths[idx] / 4.6))
                self.text(tx, self.y - 11.5, str(val), font=font, size=7.8, color=color, align=al, max_chars=max_ch)
                cx += col_widths[idx]
            self.y -= row_h
        self.y -= 8.0

    def finalize(self) -> bytes:
        # Add page footers
        total = len(self.pages)
        for i, page_cmds in enumerate(self.pages, start=1):
            page_cmds.append(f"0.5 w {_rgb('CBD5E1')} RG 42.00 34.00 m 570.00 34.00 l S")
            page_cmds.append(
                f"BT /F1 7.5 Tf {_rgb('64748B')} rg 42.00 22.00 Td "
                f"(PypeSim Engineering Simulation Report) Tj ET"
            )
            page_cmds.append(
                f"BT /F1 7.5 Tf {_rgb('64748B')} rg 522.00 22.00 Td "
                f"(Page {i} of {total}) Tj ET"
            )

        objects: List[bytes] = []
        # 1: Catalog, 2: Pages, 3..6: Fonts F1..F4
        font_defs = [
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>",
        ]
        page_obj_nums: List[int] = []
        content_objs: List[bytes] = []

        first_page_num = 7
        for idx, cmds in enumerate(self.pages):
            stream_data = zlib.compress("\n".join(cmds).encode("latin-1", "replace"))
            content_obj = (
                f"<< /Length {len(stream_data)} /Filter /FlateDecode >>\nstream\n".encode("ascii")
                + stream_data
                + b"\nendstream"
            )
            p_num = first_page_num + idx * 2
            c_num = p_num + 1
            page_obj_nums.append(p_num)
            page_obj = (
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {self.width:.0f} {self.height:.0f}] "
                f"/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> "
                f"/Contents {c_num} 0 R >>"
            ).encode("ascii")
            content_objs.append(page_obj)
            content_objs.append(content_obj)

        kids = " ".join(f"{n} 0 R" for n in page_obj_nums)
        objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
        objects.append(f"<< /Type /Pages /Kids [ {kids} ] /Count {len(page_obj_nums)} >>".encode("ascii"))
        objects.extend(font_defs)
        objects.extend(content_objs)

        out = io.BytesIO()
        out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets: List[int] = [0]
        for idx, obj_body in enumerate(objects, start=1):
            offsets.append(out.tell())
            out.write(f"{idx} 0 obj\n".encode("ascii"))
            out.write(obj_body)
            out.write(b"\nendobj\n")

        xref_pos = out.tell()
        out.write(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
        out.write(b"0000000000 65535 f \n")
        for off in offsets[1:]:
            out.write(f"{off:010d} 00000 n \n".encode("ascii"))
        out.write(
            f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
        )
        return out.getvalue()


def generate_pdf(ctx: Dict[str, Any]) -> bytes:
    u = ctx["units"]
    fs = ctx["fitShare"]
    r = ctx["rawResult"]
    pdf = _PdfCanvas()

    # Header Banner
    pdf.rect(42.0, pdf.y - 46.0, 528.0, 46.0, fill="0F172A")
    pdf.text(54.0, pdf.y - 20.0, ctx["title"], font="F2", size=13.5, color="FFFFFF", max_chars=74)
    pdf.text(
        54.0,
        pdf.y - 35.0,
        f"PypeSim Hydraulic Report  |  Generated {ctx['timestamp']}  |  {ctx['unitLabel']}",
        font="F1",
        size=8.2,
        color="CBD5E1",
        max_chars=95,
    )
    pdf.y -= 56.0

    # Metadata box
    pdf.rect(42.0, pdf.y - 40.0, 528.0, 40.0, fill="F8FAFC", stroke="CBD5E1", lw=0.6)
    pdf.text(50.0, pdf.y - 14.0, f"Fluid: {ctx['fluidName']}", font="F2", size=8.3, color="0F172A", max_chars=56)
    pdf.text(310.0, pdf.y - 14.0, f"Model: {ctx['modeLabel']}", font="F1", size=8.2, color="334155", max_chars=48)
    pdf.text(50.0, pdf.y - 29.0, f"Pipe: {ctx['pipeSpec']}", font="F1", size=8.2, color="334155", max_chars=56)
    pdf.text(310.0, pdf.y - 29.0, f"Solver: {ctx['solverLabel']}", font="F1", size=8.2, color="334155", max_chars=48)
    pdf.y -= 50.0

    # Alerts if any
    if ctx["alerts"]:
        for alert in ctx["alerts"]:
            pdf.ensure_space(24.0)
            pdf.rect(42.0, pdf.y - 18.0, 528.0, 18.0, fill="FEF2F2", stroke="FCA5A5", lw=0.6)
            pdf.text(50.0, pdf.y - 12.0, alert, font="F2", size=7.8, color="991B1B", max_chars=105)
            pdf.y -= 22.0
        pdf.y -= 4.0

    # Highlight Callout: Fittings Contribution Breakdown + Stacked Vector Bar
    pdf.ensure_space(58.0)
    pdf.rect(42.0, pdf.y - 50.0, 528.0, 50.0, fill="FFFBEB", stroke="FCD34D", lw=0.7)
    fit_pct_txt = (
        f"{fs['fitPctOfTotal']:.1f}% of Overall dP"
        if fs["fitPctOfTotal"] is not None
        else f"{fs['fitPctOfAbsBudget']:.1f}% of |dP| Budget (Net P Gain)"
    )
    pdf.text(52.0, pdf.y - 14.0, f"Fittings Pressure Drop Contribution: {fit_pct_txt}", font="F2", size=9.2, color="92400E")
    pdf.text(
        52.0,
        pdf.y - 26.5,
        f"dP_fit = {fmt_p(r['dpFit'], u)} {dp_unit(u)}  |  Friction Share = {fs['fitPctOfFriction']:.1f}%  |  "
        f"Fit Length L_fit = {m_to_len(r['totalFitLeq'], u):.2f} / {m_to_len(r['totalLeq'], u):.2f} {len_unit(u)} ({fs['fitPctOfLength']:.1f}%)",
        font="F1",
        size=8.0,
        color="78350F",
        max_chars=105,
    )
    # Stacked horizontal breakdown bar
    bar_x = 52.0
    bar_y = pdf.y - 40.0
    bar_w = 508.0
    bar_h = 7.0
    abs_sum = max(1e-6, abs(r["dpPipe"]) + abs(r["dpFit"]) + abs(r["dpElev"]))
    w_pipe = bar_w * (abs(r["dpPipe"]) / abs_sum)
    w_fit = bar_w * (abs(r["dpFit"]) / abs_sum)
    w_elev = max(0.0, bar_w - w_pipe - w_fit)
    if w_pipe > 0.5:
        pdf.rect(bar_x, bar_y, w_pipe, bar_h, fill="0284C7")
    if w_fit > 0.5:
        pdf.rect(bar_x + w_pipe, bar_y, w_fit, bar_h, fill="D97706")
    if w_elev > 0.5:
        pdf.rect(bar_x + w_pipe + w_fit, bar_y, w_elev, bar_h, fill="64748B")
    pdf.rect(bar_x, bar_y, bar_w, bar_h, stroke="CBD5E1", lw=0.4)
    pdf.y -= 60.0

    # Section 1: KPI Summary Table
    pdf.text(42.0, pdf.y - 10.0, "1. Executive Hydraulic Summary & Pressure Drop Breakdown", font="F2", size=10.5, color="0369A1")
    pdf.y -= 16.0
    kpi_rows = [[a, b, c] for a, b, c in ctx["kpis"]]
    hi_kpis = {i for i, row in enumerate(kpi_rows) if "Fittings" in row[0]}
    pdf.draw_table(
        ["Hydraulic Metric", "Solved Value", "Share / Context"],
        kpi_rows,
        [208.0, 175.0, 145.0],
        ["left", "left", "left"],
        highlight_rows=hi_kpis,
    )

    # Native Vector Axial Pressure Profile Chart
    profile = ctx["profileAll"]
    if len(profile) >= 2:
        pdf.ensure_space(165.0)
        pdf.text(42.0, pdf.y - 10.0, "2. Axial Pressure Profile Along Pipe", font="F2", size=10.5, color="0369A1")
        pdf.y -= 16.0

        cx, cy_top, cw, ch = 76.0, pdf.y, 488.0, 118.0
        cy_bot = cy_top - ch
        pdf.rect(cx, cy_bot, cw, ch, fill="FFFFFF", stroke="94A3B8", lw=0.7)

        x_max = max(1e-6, profile[-1]["x"])
        p_vals = [pt["P"] for pt in profile]
        p_min = min(p_vals)
        p_max = max(p_vals)
        p_span = max(1e-4, p_max - p_min)
        p_lo = p_min - 0.08 * p_span
        p_hi = p_max + 0.08 * p_span

        for gi in range(1, 4):
            gy = cy_bot + (gi / 4.0) * ch
            pdf.line(cx, gy, cx + cw, gy, stroke="E2E8F0", lw=0.4)
            pv = p_lo + (gi / 4.0) * (p_hi - p_lo)
            pdf.text(cx - 4.0, gy - 2.5, f"{pv:.2f}", font="F3", size=7.0, color="64748B", align="right")

        pdf.text(cx - 4.0, cy_bot + 1.0, f"{p_lo:.2f}", font="F3", size=7.0, color="64748B", align="right")
        pdf.text(cx - 4.0, cy_top - 6.0, f"{p_hi:.2f}", font="F3", size=7.0, color="64748B", align="right")
        pdf.text(cx, cy_bot - 10.0, f"0 {len_unit(u)}", font="F3", size=7.0, color="64748B")
        pdf.text(cx + cw, cy_bot - 10.0, f"{x_max:.1f} {len_unit(u)}", font="F3", size=7.0, color="64748B", align="right")
        pdf.text(cx + 8.0, cy_top - 11.0, f"Pressure P(x) [{p_unit(u)}]", font="F2", size=7.5, color="0284C7")

        pts_cmd = []
        for idx, pt in enumerate(profile):
            px = cx + (pt["x"] / x_max) * cw
            py = cy_bot + ((pt["P"] - p_lo) / max(1e-6, p_hi - p_lo)) * ch
            pts_cmd.append(f"{px:.2f} {py:.2f} {'m' if idx == 0 else 'l'}")
        pdf.cmd(f"1.4 w {_rgb('0284C7')} RG " + " ".join(pts_cmd) + " S")
        pdf.y = cy_bot - 22.0

    # Section 3: Pipe Segments
    pdf.ensure_space(64.0)
    pdf.text(42.0, pdf.y - 10.0, "3. Pipe Segments & Elevation Profile", font="F2", size=10.5, color="0369A1")
    pdf.y -= 16.0
    seg_rows = [
        [
            s["num"],
            f"{s['len']:.2f}",
            f"{s['dz']:+.2f}",
            f"{s['sinTheta']:+.4f}",
            str(s["fitCount"]),
            f"{s['fitLeq']:.2f}",
        ]
        for s in ctx["segments"]
    ]
    pdf.draw_table(
        ["Seg", f"Length ({len_unit(u)})", f"dz ({len_unit(u)})", "sin(theta)", "Fittings", f"Fit L_eq ({len_unit(u)})"],
        seg_rows,
        [52.0, 96.0, 96.0, 96.0, 82.0, 106.0],
        ["left", "right", "right", "right", "right", "right"],
    )

    # Section 4: Fittings Breakdown
    pdf.ensure_space(64.0)
    pdf.text(42.0, pdf.y - 10.0, "4. Pipe Fittings & Pressure Drop Contribution", font="F2", size=10.5, color="0369A1")
    pdf.y -= 16.0
    if ctx["fittings"]:
        fit_rows = [
            [
                f["name"],
                f["seg"],
                str(f["qty"]),
                f["factor"],
                f"{f['leq']:.2f}",
                f["dpStr"],
                f"{f['pctTotal']:.1f}%",
            ]
            for f in ctx["fittings"]
        ]
        tot_pct = fs["fitPctOfTotal"] if fs["fitPctOfTotal"] is not None else fs["fitPctOfAbsBudget"]
        fit_rows.append([
            "Total Fittings Contribution",
            "All",
            str(sum(f["qty"] for f in ctx["fittings"])),
            "-",
            f"{m_to_len(r['totalFitLeq'], u):.2f}",
            fmt_p(r["dpFit"], u),
            f"{tot_pct:.1f}%",
        ])
        pdf.draw_table(
            ["Fitting / Valve", "Seg", "Qty", "Crane Factor", f"L_eq ({len_unit(u)})", f"dP ({dp_unit(u)})", "% of dP" if not fs["hasNetPressureGain"] else "% |dP|"],
            fit_rows,
            [176.0, 42.0, 38.0, 80.0, 64.0, 64.0, 64.0],
            ["left", "left", "right", "left", "right", "right", "right"],
            highlight_rows={len(fit_rows) - 1},
        )
    else:
        pdf.text(42.0, pdf.y - 10.0, "No fittings configured (straight pipe run only).", font="F1", size=8.5, color="475569")
        pdf.y -= 20.0

    # Section 5: Sampled Axial Flow Profile
    pdf.ensure_space(64.0)
    pdf.text(42.0, pdf.y - 10.0, "5. Axial Flow Profile (Sampled Stations)", font="F2", size=10.5, color="0369A1")
    pdf.y -= 16.0
    prof_rows = [
        [
            f"{pt['x']:.2f}",
            f"{pt['z']:+.2f}",
            f"{pt['P']:.3f}",
            f"{pt['v']:.2f}",
            f"{pt['T']:.1f}",
            f"{pt['rho']:.2f}",
            f"{pt['ma']:.3f}",
        ]
        for pt in ctx["profileSampled"]
    ]
    pdf.draw_table(
        [f"x ({len_unit(u)})", f"z ({len_unit(u)})", f"P ({p_unit(u)})", f"v ({vel_unit(u)})", f"T ({temp_unit(u)})", f"rho ({rho_unit(u)})", "Ma"],
        prof_rows,
        [74.0, 74.0, 86.0, 76.0, 72.0, 86.0, 60.0],
        ["right", "right", "right", "right", "right", "right", "right"],
    )

    return pdf.finalize()


def generate_report(state: Dict[str, Any], result: Dict[str, Any], fmt: str, title: str = "") -> Dict[str, Any]:
    fmt_clean = str(fmt or "pdf").lower().strip()
    if fmt_clean not in MIME_TYPES:
        raise ValueError(f"Unsupported report format: {fmt}")

    ctx = _build_report_context(state, result, title)
    if fmt_clean == "xlsx":
        raw = generate_xlsx(ctx)
    elif fmt_clean == "docx":
        raw = generate_docx(ctx)
    else:
        raw = generate_pdf(ctx)

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M")
    filename = f"{_safe_filename_stem(ctx['title'])}-{stamp}.{fmt_clean}"
    return {
        "filename": filename,
        "mimeType": MIME_TYPES[fmt_clean],
        "dataBase64": base64.b64encode(raw).decode("ascii"),
    }
