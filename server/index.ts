import express, { Request, Response } from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const INITIAL_PORT = parseInt(process.env.PORT || '3001', 10);
const PORT_FILE = path.resolve(__dirname, '..', '.api-port');

let currentActivePort = INITIAL_PORT;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

const SAVED_DOCS_DIR = path.join(__dirname, 'saved_docs');

if (!fs.existsSync(SAVED_DOCS_DIR)) {
  fs.mkdirSync(SAVED_DOCS_DIR, { recursive: true });
}

// Health check endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'mdx-preview-api',
    port: currentActivePort,
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// List saved docs from local disk
app.get('/api/docs', (_req: Request, res: Response) => {
  try {
    const files = fs.readdirSync(SAVED_DOCS_DIR).filter((f) => f.endsWith('.md') || f.endsWith('.mdx'));
    const docs = files.map((file) => {
      const filePath = path.join(SAVED_DOCS_DIR, file);
      const stat = fs.statSync(filePath);
      return {
        id: path.basename(file, path.extname(file)),
        filename: file,
        size: stat.size,
        updatedAt: stat.mtimeMs,
      };
    });
    res.json({ docs });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Load a specific doc from disk
app.get('/api/docs/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const candidates = [
      path.join(SAVED_DOCS_DIR, `${id}.mdx`),
      path.join(SAVED_DOCS_DIR, `${id}.md`),
    ];

    let foundFile = candidates.find((f) => fs.existsSync(f));
    if (!foundFile) {
      return res.status(404).json({ error: 'Document not found' });
    }

    const content = fs.readFileSync(foundFile, 'utf-8');
    res.json({ id, content, filename: path.basename(foundFile) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Save a doc to disk
app.post('/api/docs/save', (req: Request, res: Response) => {
  try {
    const { id, title, content } = req.body;
    if (!id || typeof content !== 'string') {
      return res.status(400).json({ error: 'Missing id or content' });
    }

    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetFile = path.join(SAVED_DOCS_DIR, `${safeId}.mdx`);

    fs.writeFileSync(targetFile, content, 'utf-8');
    res.json({ success: true, id: safeId, filename: `${safeId}.mdx`, title });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Starts the server on the specified port.
 * If the port is in use (EADDRINUSE), automatically increments the port and tries again.
 */
function startServer(startPort: number, maxAttempts = 100): Promise<{ port: number }> {
  return new Promise((resolve, reject) => {
    let port = startPort;

    const tryListen = () => {
      if (port >= startPort + maxAttempts) {
        return reject(
          new Error(
            `[MDX Preview API] Could not find a free port after ${maxAttempts} attempts (tried ${startPort} - ${
              startPort + maxAttempts - 1
            })`
          )
        );
      }

      const server = app.listen(port);

      server.once('listening', () => {
        currentActivePort = port;

        // Write the active port to .api-port so Vite's proxy can dynamically route to it
        try {
          fs.writeFileSync(PORT_FILE, String(port), 'utf-8');
        } catch (e) {
          console.warn('[MDX Preview API] Failed to write .api-port file:', e);
        }

        const cleanup = () => {
          try {
            if (fs.existsSync(PORT_FILE)) fs.unlinkSync(PORT_FILE);
          } catch {}
          process.exit(0);
        };

        process.on('SIGINT', cleanup);
        process.on('SIGTERM', cleanup);
        process.on('exit', () => {
          try {
            if (fs.existsSync(PORT_FILE)) fs.unlinkSync(PORT_FILE);
          } catch {}
        });

        console.log(`[MDX Preview API] Node/TypeScript server running on http://localhost:${port}`);
        resolve({ port });
      });

      server.once('error', (err: any) => {
        if (err.code === 'EADDRINUSE') {
          console.log(`[MDX Preview API] Port ${port} is in use, checking ${port + 1}...`);
          port++;
          tryListen();
        } else {
          reject(err);
        }
      });
    };

    tryListen();
  });
}

startServer(INITIAL_PORT).catch((err) => {
  console.error('[MDX Preview API] Startup error:', err);
  process.exit(1);
});
