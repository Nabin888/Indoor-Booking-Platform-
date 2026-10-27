// Local launcher. Service passwords stay in ignored local files, never CLI arguments.
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { withServerOverrides } = require('./server-env.cjs');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const distro = process.env.KHELDIM_WSL_DISTRO || 'kali-linux';
const apiBase = 'http://127.0.0.1:3001/api/v1';
const children = new Set();
let proxy,
  stopping = false;

function launch(command, params) {
  const child = spawn(command, params, { cwd: root, stdio: 'inherit', windowsHide: true });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}

function complete(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) =>
      code === 0
        ? resolve()
        : reject(new Error(`Startup step failed (${signal || code}). See the message above.`)),
    );
  });
}

function npm(script) {
  const cli =
    process.env.npm_execpath ||
    path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
  return launch(process.execPath, [cli, 'run', script]);
}

function wsl(...params) {
  return launch('wsl.exe', ['-d', distro, '--cd', root, '--', ...params]);
}

async function ready(base) {
  try {
    const response = await fetch(`${base}/config`, { signal: AbortSignal.timeout(2000) });
    const body = await response.json();
    return (
      response.ok &&
      body.success &&
      body.data?.paymentEnvironment === 'uat' &&
      !body.data.developmentPayments
    );
  } catch {
    return false;
  }
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  proxy?.close();
  for (const child of children) child.kill();
  process.exitCode = code;
}
process.once('SIGINT', () => shutdown());
process.once('SIGTERM', () => shutdown());

function runtimeSettings() {
  const source = path.join(root, '.env.sandbox.local');
  if (!fs.existsSync(source)) throw new Error('Run npm run sandbox:configure first.');
  const original = fs.readFileSync(source, 'utf8');
  const env = parseEnv(original);
  if (env.NODE_ENV === 'production' || env.PAYMENT_MODE !== 'esewa' || env.ESEWA_ENV !== 'uat')
    throw new Error('This launcher requires development eSewa UAT settings in .env.sandbox.local.');
  const credentials = JSON.parse(
    fs.readFileSync(path.join(root, '.dist/sandbox-services.json'), 'utf8'),
  );
  for (const key of ['pgPassword', 'redisPassword'])
    if (typeof credentials[key] !== 'string' || !/^[a-zA-Z0-9_-]{16,}$/.test(credentials[key]))
      throw new Error('Local WSL service credentials are missing or invalid.');
  const overrides = {
    PORT: '3002',
    DATABASE_URL: `postgresql://kheldim_test:${credentials.pgPassword}@127.0.0.1:55432/kheldim_sandbox?schema=public`,
    REDIS_URL: `redis://:${credentials.redisPassword}@127.0.0.1:56379`,
  };
  fs.writeFileSync(
    path.join(root, '.env.runtime.local'),
    withServerOverrides(original, overrides),
    { mode: 0o600 },
  );
}

async function forward(target) {
  proxy = http.createServer((request, response) => {
    const upstream = http.request(
      {
        hostname: target,
        port: 3002,
        method: request.method,
        path: request.url,
        headers: request.headers,
        timeout: 30000,
      },
      (incoming) => {
        response.writeHead(incoming.statusCode, incoming.headers);
        incoming.pipe(response);
      },
    );
    upstream.on('error', () => {
      if (response.headersSent) return response.destroy();
      response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(
        JSON.stringify({
          success: false,
          error: { message: 'The sandbox API is unavailable. Restart npm run api:sandbox.' },
        }),
      );
    });
    upstream.on('timeout', () => upstream.destroy());
    request.on('aborted', () => upstream.destroy());
    response.on('close', () => {
      if (!response.writableEnded) upstream.destroy();
    });
    request.pipe(upstream);
  });
  await new Promise((resolve, reject) => {
    proxy.once('error', reject);
    // Phones access Metro, not this port. Databases stay on WSL loopback as well.
    proxy.listen(3001, '127.0.0.1', resolve);
  });
}

async function main() {
  if (args.includes('--help')) {
    console.log(
      'npm run api:sandbox starts the existing local WSL setup on Windows, or the configured API elsewhere.',
    );
    console.log(
      'Keep this terminal open. Then run npm run web:sandbox or npm run mobile:sandbox in a second terminal.',
    );
    console.log(
      'For Docker instead: follow docs/esewa-native.md and use npm run api:sandbox:docker.',
    );
    return;
  }
  if (await ready(apiBase)) {
    console.log('Sandbox API ready: http://localhost:3001/api/v1 (already running).');
    console.log(
      'Keep its existing backend terminal open. Start npm run web:sandbox in another terminal.',
    );
    return;
  }
  const useWsl =
    process.platform === 'win32' && fs.existsSync(path.join(root, '.dist/sandbox-services.json'));
  if (!useWsl) {
    console.log(
      'Starting the configured sandbox API. PostgreSQL and Redis must already be running.',
    );
    await complete(npm('api:sandbox:docker'));
    return;
  }
  runtimeSettings();
  const address = spawnSync('wsl.exe', ['-d', distro, '--', 'hostname', '-I'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  const target = (address.stdout || '')
    .trim()
    .split(/\s+/)
    .find(
      (value) =>
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)\d/.test(value) &&
        /^\d+\.\d+\.\d+\.\d+$/.test(value),
    );
  if (address.error || address.status !== 0 || !target)
    throw new Error(
      `Cannot start WSL distribution ${distro}. Check wsl -l -v, or use the documented Docker setup.`,
    );
  if (!(await ready(`http://${target}:3002/api/v1`))) {
    console.log(
      'Starting local PostgreSQL and Redis in WSL; applying migrations and refreshing development slots.',
    );
    await complete(npm('build'));
    await complete(wsl('bash', 'scripts/start-wsl-sandbox.sh', 'prepare'));
    if (stopping) return;
    console.log('Starting NestJS. The first WSL startup can take a few minutes.');
    const api = wsl('bash', 'scripts/start-wsl-sandbox.sh', 'api');
    let failed = false;
    api.once('error', (error) => {
      failed = true;
      console.error(`Cannot launch the WSL API: ${error.message}`);
      shutdown(1);
    });
    api.once('exit', () => {
      failed = true;
      if (!stopping) {
        console.error('The sandbox API stopped. Restart npm run api:sandbox.');
        shutdown(1);
      }
    });
    const deadline = Date.now() + 180000;
    let nextNotice = Date.now() + 15000;
    while (!(await ready(`http://${target}:3002/api/v1`))) {
      if (failed || stopping) return;
      if (Date.now() > deadline)
        throw new Error(
          'NestJS did not become ready within three minutes. Check its startup messages above.',
        );
      if (Date.now() > nextNotice) {
        console.log('Waiting for NestJS to finish starting...');
        nextNotice = Date.now() + 15000;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  } else console.log('Reusing the existing WSL API.');
  await forward(target);
  if (!(await ready(apiBase)))
    throw new Error('The WSL API started but the Windows forwarding check failed.');
  console.log('Sandbox API ready: http://localhost:3001/api/v1');
  console.log(
    'Keep this terminal open. In another terminal: npm run web:sandbox (browser) or npm run mobile:sandbox (phone).',
  );
}
main().catch((error) => {
  if (stopping) return;
  console.error(
    error.code === 'EADDRINUSE'
      ? 'Port 3001 is occupied by another server. Stop that server and retry npm run api:sandbox.'
      : error.message,
  );
  shutdown(1);
});
