import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface WasmAssetCache {
  raw: Buffer;
  gzip: Buffer;
  br: Buffer;
}

let wasmCache: WasmAssetCache | null = null;

function getRelateWasmCache(): WasmAssetCache {
  if (wasmCache) return wasmCache;
  const wasmPath = path.resolve(
    __dirname,
    'node_modules/@relate/relate-wasm/relate_bg.wasm'
  );
  const raw = fs.readFileSync(wasmPath);
  const gzip = zlib.gzipSync(raw, { level: 6 });
  const br = zlib.brotliCompressSync(raw, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
    },
  });
  wasmCache = { raw, gzip, br };
  return wasmCache;
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  const isProdMode = process.env.NODE_ENV === 'production';
  const connectSrc = isProdMode
    ? "'self' blob: data:"
    : "'self' ws://localhost:* blob: data:";

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src ${connectSrc}; form-action 'none'; base-uri 'self'; object-src 'none'`
    );
    next();
  });

  app.get('/api/relate.wasm', (req, res) => {
    try {
      const assets = getRelateWasmCache();
      const acceptEncoding = String(req.headers['accept-encoding'] ?? '');

      res.setHeader('Content-Type', 'application/wasm');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (acceptEncoding.includes('br')) {
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Content-Length', String(assets.br.byteLength));
        res.status(200).end(assets.br);
        return;
      }

      if (acceptEncoding.includes('gzip')) {
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Length', String(assets.gzip.byteLength));
        res.status(200).end(assets.gzip);
        return;
      }

      res.setHeader('Content-Length', String(assets.raw.byteLength));
      res.status(200).end(assets.raw);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to read Relate WASM binary.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: 'browser-local', engine: '@relate/relate-wasm' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(__dirname, 'dist');

  if (isProd && fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian server running on http://0.0.0.0:${PORT}`);
    setImmediate(() => {
      try {
        getRelateWasmCache();
      } catch {
        // Fallback to on-demand load if startup warmup fails
      }
    });
  });
}

createServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
