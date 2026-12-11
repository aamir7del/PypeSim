import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import http from 'node:http';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

interface PendingJob {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

class PythonSolverWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingJob>();

  private ensureProcess(): ChildProcessWithoutNullStreams {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }

    const proc = spawn('python3', ['-u', '-m', 'pypesim.worker'], {
      cwd: __dirname,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as { id?: number; ok?: boolean; error?: string };
        const id = msg.id;
        if (typeof id === 'number') {
          const job = this.pending.get(id);
          if (job) {
            clearTimeout(job.timer);
            this.pending.delete(id);
            if (msg.ok === false) {
              job.reject(new Error(msg.error || 'Python solver error'));
            } else {
              job.resolve(msg);
            }
          }
        }
      } catch (err) {
        console.error('[pypesim-worker] invalid JSON line:', err);
      }
    });

    proc.stderr.on('data', (chunk) => {
      console.error('[pypesim-worker stderr]', String(chunk));
    });

    proc.on('exit', (code) => {
      this.proc = null;
      for (const [id, job] of this.pending.entries()) {
        clearTimeout(job.timer);
        job.reject(new Error(`Python worker exited with code ${code}`));
        this.pending.delete(id);
      }
    });

    this.proc = proc;
    return proc;
  }

  request(
    cmd: 'bootstrap' | 'solve' | 'report',
    state?: unknown,
    extra?: Record<string, unknown>
  ): Promise<unknown> {
    const proc = this.ensureProcess();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Python solver timeout'));
      }, 15000);

      this.pending.set(id, { resolve, reject, timer });
      const line = JSON.stringify({ id, cmd, state, ...extra }) + '\n';
      proc.stdin.write(line, 'utf8', (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const worker = new PythonSolverWorker();

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/bootstrap', async (_req, res) => {
    try {
      const data = await worker.request('bootstrap');
      res.json(data);
    } catch (err) {
      console.error('Bootstrap error:', err);
      res.status(500).json({ error: 'Failed to initialize Python solver' });
    }
  });

  app.post('/api/solve', async (req, res) => {
    try {
      const body = req.body as { state?: unknown } | undefined;
      if (!body || typeof body !== 'object' || !body.state || typeof body.state !== 'object') {
        res.status(400).json({ error: 'Invalid simulation state payload' });
        return;
      }
      const data = await worker.request('solve', body.state);
      res.json(data);
    } catch (err) {
      console.error('Solve error:', err);
      res.status(500).json({ error: 'Python calculation error' });
    }
  });

  app.post('/api/report', async (req, res) => {
    try {
      const body = req.body as
        | { state?: unknown; format?: unknown; title?: unknown }
        | undefined;
      if (!body || typeof body !== 'object' || !body.state || typeof body.state !== 'object') {
        res.status(400).json({ error: 'Invalid simulation state payload' });
        return;
      }
      const fmt = typeof body.format === 'string' ? body.format.toLowerCase().trim() : '';
      if (fmt !== 'pdf' && fmt !== 'docx' && fmt !== 'xlsx') {
        res.status(400).json({ error: 'Report format must be pdf, docx, or xlsx' });
        return;
      }
      const title =
        typeof body.title === 'string' ? body.title.slice(0, 120) : 'PypeSim Hydraulic Report';
      const data = (await worker.request('report', body.state, {
        format: fmt,
        title,
      })) as {
        filename?: string;
        mimeType?: string;
        dataBase64?: string;
      };
      if (!data.dataBase64 || !data.mimeType || !data.filename) {
        res.status(500).json({ error: 'Report generation failed' });
        return;
      }
      const buf = Buffer.from(data.dataBase64, 'base64');
      res.setHeader('Content-Type', data.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${data.filename}"`);
      res.setHeader('Content-Length', String(buf.length));
      res.status(200).send(buf);
    } catch (err) {
      console.error('Report error:', err);
      res.status(500).json({ error: 'Python report generation error' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: { server: httpServer },
        hmr: !disableHmr,
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (disableHmr) {
      const noOpViteClient = [
        'import "/@vite/env";',
        'const sheetsMap = new Map();',
        'const linkSheetsMap = new Map();',
        'if ("document" in globalThis) {',
        '  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {',
        '    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);',
        '  });',
        '  document.querySelectorAll("link[rel=\\"stylesheet\\"][data-vite-dev-id]").forEach((el) => {',
        '    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);',
        '  });',
        '}',
        'const cspNonce = "document" in globalThis ? document.querySelector("meta[property=csp-nonce]")?.nonce : undefined;',
        'let lastInsertedStyle;',
        'export function updateStyle(id, content) {',
        '  if (linkSheetsMap.has(id)) return;',
        '  let style = sheetsMap.get(id);',
        '  if (!style) {',
        '    style = document.createElement("style");',
        '    style.setAttribute("type", "text/css");',
        '    style.setAttribute("data-vite-dev-id", id);',
        '    style.textContent = content;',
        '    if (cspNonce) style.setAttribute("nonce", cspNonce);',
        '    if (!lastInsertedStyle) {',
        '      document.head.appendChild(style);',
        '      setTimeout(() => { lastInsertedStyle = undefined; }, 0);',
        '    } else {',
        '      lastInsertedStyle.insertAdjacentElement("afterend", style);',
        '    }',
        '    lastInsertedStyle = style;',
        '  } else if (style.textContent !== content) {',
        '    style.textContent = content;',
        '  }',
        '  sheetsMap.set(id, style);',
        '}',
        'export function removeStyle(id) {',
        '  if (linkSheetsMap.has(id)) {',
        '    document.querySelectorAll(`link[rel="stylesheet"][data-vite-dev-id="${CSS.escape(id)}"]`).forEach((el) => el.remove());',
        '    linkSheetsMap.delete(id);',
        '  }',
        '  const style = sheetsMap.get(id);',
        '  if (style) {',
        '    document.head.removeChild(style);',
        '    sheetsMap.delete(id);',
        '  }',
        '}',
        'export function injectQuery(url, queryToInject) {',
        '  if (url[0] !== "." && url[0] !== "/") return url;',
        '  const pathname = url.replace(/[?#].*$/, "");',
        '  const { search, hash } = new URL(url, "http://vite.dev");',
        '  return `${pathname}?${queryToInject}${search ? "&" + search.slice(1) : ""}${hash || ""}`;',
        '}',
        'export function createHotContext() {',
        '  return {',
        '    data: {},',
        '    accept() {},',
        '    acceptExports() {},',
        '    dispose() {},',
        '    prune() {},',
        '    decline() {},',
        '    invalidate() {},',
        '    on() {},',
        '    off() {},',
        '    send() {},',
        '    acceptDeps() {},',
        '  };',
        '}',
        'const BaseHTMLElement = typeof HTMLElement !== "undefined" ? HTMLElement : class {};',
        'export class ErrorOverlay extends BaseHTMLElement {}',
      ].join('\n');

      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.status(200).send(noOpViteClient);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PypeSim server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
