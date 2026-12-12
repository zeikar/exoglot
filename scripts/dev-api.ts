// A local server for the translate function on a fixed port, passing requests to the same
// handler the Vercel entry uses. OPENAI_API_KEY comes from the process environment; an optional
// .env.local is loaded if it exists (this script never creates one).
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';

const envFile = new URL('../.env.local', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const PORT = 3001;
// Imported after the env file, since the entry reads the environment at call time anyway.
const { default: api } = await import('../api/translate.ts');

createServer(async (req, res) => {
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req) as ReadableStream;
  const request = new Request(`http://localhost:${PORT}${req.url ?? '/'}`, {
    method: req.method,
    headers: req.headers as Record<string, string>,
    ...(body ? { body, duplex: 'half' } : {}),
  } as RequestInit);
  try {
    const response = await api.fetch(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error instanceof Error ? error.name : 'error');
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'upstream_error', message: 'the translation failed' } }));
  }
}).listen(PORT, 'localhost', () => console.log(`Exoglot API on http://localhost:${PORT}`));
