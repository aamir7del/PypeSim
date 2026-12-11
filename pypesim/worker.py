"""Persistent JSON-line Python worker for PypeSim backend requests."""

import json
import sys
from .presets import INITIAL_STATE
from .reports import generate_report
from .solver import solve_simulation
from .tutor import build_tutor_payload


def handle_request(req: dict) -> dict:
    cmd = req.get("cmd", "solve")
    state = req.get("state") or INITIAL_STATE
    result = solve_simulation(state)
    if cmd == "report":
        fmt = str(req.get("format", "pdf"))
        title = str(req.get("title", ""))
        rep = generate_report(state, result, fmt, title)
        return {"ok": True, **rep}
    tutor = build_tutor_payload(state, result)
    if cmd == "bootstrap":
        return {"ok": True, "initialState": INITIAL_STATE, "result": result, "tutor": tutor}
    return {"ok": True, "result": result, "tutor": tutor}


def main() -> None:
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            payload = handle_request(req)
            payload["id"] = req_id
            sys.stdout.write(json.dumps(payload) + "\n")
            sys.stdout.flush()
        except Exception as exc:
            sys.stdout.write(json.dumps({"id": req_id, "ok": False, "error": str(exc)}) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
