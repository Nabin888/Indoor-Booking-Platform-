// Public UAT credentials only. SDK credentials are delivered by authenticated native intents.
const fs = require('node:fs');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');
const path = require('node:path');
const file = '.env.sandbox.local';
const args = process.argv.slice(2);
const dockerDatabase = 'postgresql://kheldim:kheldim_local@localhost:5432/kheldim?schema=public';
const dockerRedis = 'redis://localhost:6379';
const secret = () => crypto.randomBytes(32).toString('hex');
const values = {
  NODE_ENV: 'development',
  PORT: '3001',
  DATABASE_URL: dockerDatabase,
  REDIS_URL: dockerRedis,
  JWT_SECRET: secret(),
  OTP_SECRET: secret(),
  QR_SECRET: secret(),
  CORS_ORIGINS: 'http://localhost:8081,http://127.0.0.1:8081',
  PUBLIC_API_URL: 'http://localhost:3001',
  PUBLIC_APP_URL: 'http://localhost:8081',
  APP_RETURN_URL: 'kheldim://payment',
  PAYMENT_MODE: 'esewa',
  SMS_MODE: 'development',
  COMMISSION_BPS: '800',
  ADVANCE_BPS: '800',
  ESEWA_ENV: 'uat',
  ESEWA_PRODUCT_CODE: 'EPAYTEST',
  // Public ePay UAT signing key documented by eSewa, distinct from the native SDK keys.
  ESEWA_SECRET: '8gBm/:&EnhH.1/q',
  ESEWA_STATUS_URL: '',
  NESTSMS_API_KEY: '',
  NESTSMS_OTP_TEMPLATE_ID: '',
  NESTSMS_OTP_VARIABLES: '',
  NESTSMS_SENDER_ID: '',
  SMS_REMINDERS_ENABLED: 'false',
  ESEWA_SDK_CLIENT_ID: 'JB0BBQ4aD0UqIThFJwAKBgAXEUkEGQUBBAwdOgABHD4DChwUAB0R',
  ESEWA_SDK_SECRET: 'BhwIWQQADhIYSxILExMcAgFXFhcOBwAKBgAXEQ==',
  ESEWA_VERIFY_MERCHANT_ID: '',
  ESEWA_VERIFY_MERCHANT_SECRET: '',
};
function setValue(contents, key, value) {
  const line = new RegExp(`^${key}=.*$`, 'm');
  return line.test(contents)
    ? contents.replace(line, () => `${key}=${value}`)
    : `${contents.trimEnd()}\n${key}=${value}\n`;
}
if (!fs.existsSync(file)) {
  fs.writeFileSync(
    file,
    Object.entries(values)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n') + '\n',
    { mode: 0o600 },
  );
  console.log('Created ignored eSewa UAT server settings.');
} else if (args.includes('--docker')) {
  let contents = fs.readFileSync(file, 'utf8');
  contents = setValue(contents, 'DATABASE_URL', dockerDatabase);
  contents = setValue(contents, 'REDIS_URL', dockerRedis);
  fs.writeFileSync(file, contents, { mode: 0o600 });
  console.log(
    'Configured PostgreSQL/Redis for docker-compose.yml. Existing application and payment credentials retained.',
  );
} else console.log('Existing server settings retained.');

const mobileFile = path.join('apps', 'mobile', '.env.local');
fs.mkdirSync(path.dirname(mobileFile), { recursive: true });
let mobile = fs.existsSync(mobileFile) ? fs.readFileSync(mobileFile, 'utf8') : '';
const requestedUrl = args.indexOf('--api-url');
let api = requestedUrl >= 0 ? args[requestedUrl + 1] : parseEnv(mobile).EXPO_PUBLIC_API_URL;
if (requestedUrl >= 0 && (!api || api.startsWith('--')))
  throw new Error('--api-url requires a URL ending in /api/v1.');
if (!api) {
  api = 'http://localhost:3001/api/v1';
}
const url = new URL(api);
if (
  !['http:', 'https:'].includes(url.protocol) ||
  url.username ||
  url.password ||
  url.search ||
  url.hash ||
  !/\/api\/v1\/?$/.test(url.pathname)
)
  throw new Error('Use an HTTP(S) API URL ending in /api/v1, without credentials.');
api = api.replace(/\/$/, '');
mobile = setValue(setValue(mobile, 'EXPO_PUBLIC_DEMO_MODE', 'false'), 'EXPO_PUBLIC_API_URL', api);
fs.writeFileSync(mobileFile, mobile.trimStart().trimEnd() + '\n', { mode: 0o600 });
console.log(`Mobile API configured in apps/mobile/.env.local: ${api}`);
console.log('This configures the address; the API must still be started.');
if (
  process.platform === 'win32' &&
  fs.existsSync('.dist/sandbox-services.json') &&
  !args.includes('--docker')
) {
  console.log(
    'Existing WSL sandbox detected. Run npm run api:sandbox and wait for "Sandbox API ready".',
  );
} else {
  console.log('Start Docker Desktop, then: docker compose up -d --wait');
  console.log(
    'Next: npm run db:generate, npm run sandbox:migrate, npm run sandbox:seed, npm run api:sandbox:docker',
  );
}
console.log(
  'Keep the backend terminal open. In another terminal run npm run web:sandbox or npm run mobile:sandbox. Local API traffic follows Metro through /api/v1.',
);
