"""Standalone pure-Python HTTP server for PypeSim (runs without Node.js)."""

import base64
import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from .presets import INITIAL_STATE
from .reports import generate_report
from .solver import solve_simulation
from .tutor import build_tutor_payload

DIST_DIR = Path(__file__).resolve().parent.parent / "dist"


class PypeSimHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DIST_DIR), **kwargs)

    def _send_json(self, status: int, data: dict) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/api/bootstrap":
            result = solve_simulation(INITIAL_STATE)
            tutor = build_tutor_payload(INITIAL_STATE, result)
            self._send_json(200, {"initialState": INITIAL_STATE, "result": result, "tutor": tutor})
            return
        if not DIST_DIR.exists():
            self._send_json(503, {"error": "Build directory dist/ not found. Run npm run build first."})
            return
        target = DIST_DIR / self.path.lstrip("/")
        if self.path == "/" or not target.exists():
            self.path = "/index.html"
        super().do_GET()

    def do_POST(self) -> None:
        if self.path not in ("/api/solve", "/api/report"):
            self._send_json(404, {"error": "Not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(min(length, 1_048_576))
            req = json.loads(raw.decode("utf-8"))
            state = req.get("state") or INITIAL_STATE
            result = solve_simulation(state)
            if self.path == "/api/report":
                fmt = str(req.get("format", "pdf"))
                title = str(req.get("title", ""))
                rep = generate_report(state, result, fmt, title)
                blob = base64.b64decode(rep["dataBase64"])
                self.send_response(200)
                self.send_header("Content-Type", rep["mimeType"])
                self.send_header("Content-Disposition", f'attachment; filename="{rep["filename"]}"')
                self.send_header("Content-Length", str(len(blob)))
                self.end_headers()
                self.wfile.write(blob)
                return
            tutor = build_tutor_payload(state, result)
            self._send_json(200, {"result": result, "tutor": tutor})
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})


def run() -> None:
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer(("0.0.0.0", port), PypeSimHandler)
    print(f"PypeSim Python server running at http://0.0.0.0:{port}")
    server.serve_forever()


if __name__ == "__main__":
    run()
