const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

function start(project, args, env) {
  const child = spawn(
    process.execPath,
    [require.resolve('expo/bin/cli'), 'start', '--clear', ...args],
    {
      cwd: project,
      stdio: 'inherit',
      env: { ...process.env, ...env },
    },
  );
  child.on('error', (error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
  child.on('exit', (code) => {
    process.exitCode = code ?? 1;
  });
}

async function main() {
  const args = process.argv.slice(2);
  // Some PowerShell/npm combinations consume --web as an npm setting.
  if (process.env.npm_config_web === 'true' && !args.includes('--web')) args.push('--web');
  const project = path.resolve(__dirname, '../apps/mobile');
  if (args.includes('--demo')) {
    console.log(
      'Starting Expo Go design preview. Native eSewa payments require the Kheldim development app.',
    );
    start(project, ['--go', ...args.filter((a) => a !== '--demo')], {
      EXPO_PUBLIC_DEMO_MODE: 'true',
    });
    return;
  }
  if (args.includes('--help')) {
    console.log('Starts the API-connected Kheldim development app, with demo mode disabled.');
    console.log(
      'Local development uses the Metro API proxy. Set EXPO_PUBLIC_API_URL=http://localhost:3001/api/v1, or use your hosted HTTPS API.',
    );
    console.log('Install a custom development build first. Expo Go cannot load native eSewa.');
    console.log('Usage: npm run mobile:sandbox -- [Expo start options]');
    console.log('Browser: npm run web:sandbox');
    return;
  }
  if (args.includes('--go'))
    throw new Error(
      'Native eSewa requires a custom development app. Use npm run mobile:demo for Expo Go previews.',
    );
  let fileEnv = {};
  for (const file of ['.env', '.env.development', '.env.local', '.env.development.local']) {
    const target = path.join(project, file);
    if (fs.existsSync(target))
      fileEnv = { ...fileEnv, ...parseEnv(fs.readFileSync(target, 'utf8')) };
  }
  const api = process.env.EXPO_PUBLIC_API_URL || fileEnv.EXPO_PUBLIC_API_URL;
  if (!api)
    throw new Error(
      'Run npm run sandbox:configure to create the local API settings, then start the backend.',
    );
  const url = new URL(api);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/\/api\/v1\/?$/.test(url.pathname)
  )
    throw new Error('EXPO_PUBLIC_API_URL must be an HTTP(S) API URL ending in /api/v1.');
  const base = api.replace(/\/$/, '');
  const local =
    ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(url.hostname) ||
    url.hostname.endsWith('.local') ||
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname);
  const checkBase = local ? 'http://127.0.0.1:3001/api/v1' : base;
  let config,
    lastFailure,
    announced = false;
  const deadline = Date.now() + 45000;
  do {
    try {
      const response = await fetch(`${checkBase}/config`, { signal: AbortSignal.timeout(5000) });
      const body = await response.json();
      if (!response.ok || !body.success || !body.data)
        throw new Error(`HTTP ${response.status}: the API is not ready`);
      config = body.data;
      break;
    } catch (error) {
      lastFailure = error.cause?.code || error.message;
      if (!local) break;
      if (Date.now() + 2000 >= deadline) break;
      if (!announced) {
        console.log(
          'Waiting for the local API. In another terminal, run npm run api:sandbox and keep it open.',
        );
        announced = true;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  } while (Date.now() < deadline);
  if (!config) {
    throw new Error(
      [
        `Sandbox API unavailable at ${checkBase}/config (${lastFailure}).`,
        local
          ? 'In another terminal at the project root, run npm run api:sandbox. Wait for "Sandbox API ready", keep that terminal open, then retry npm run web:sandbox (browser) or npm run mobile:sandbox (phone).'
          : 'Check that the hosted sandbox API is running and EXPO_PUBLIC_API_URL points to it.',
      ].join('\n'),
    );
  }
  if (config.paymentEnvironment !== 'uat' || config.developmentPayments)
    throw new Error(
      'The API is not in eSewa sandbox mode. Use PAYMENT_MODE=esewa and ESEWA_ENV=uat in .env.sandbox.local.',
    );
  console.log(
    `Starting Kheldim sandbox: API mode, ${args.includes('--web') ? 'web browser' : 'native development app'}, fresh Metro cache.`,
  );
  if (!config.nativeVerificationReady)
    console.log(
      'SDK tests can open checkout; booking confirmation is blocked until server verification credentials are configured.',
    );
  start(project, ['--dev-client', ...args], {
    EXPO_PUBLIC_API_URL: base,
    EXPO_PUBLIC_DEMO_MODE: 'false',
  });
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
