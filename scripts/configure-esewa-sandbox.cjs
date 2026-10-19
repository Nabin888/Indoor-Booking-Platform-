// Public UAT credentials only. SDK credentials are delivered by authenticated native intents.
const fs = require('node:fs');
const crypto = require('node:crypto');
const file = '.env.sandbox.local';
if (fs.existsSync(file)) {
  console.log('Sandbox configuration already exists; retained its settings.');
  process.exit(0);
}
const services = fs.existsSync('.dist/sandbox-services.json')
  ? JSON.parse(fs.readFileSync('.dist/sandbox-services.json', 'utf8'))
  : null;
const secret = () => crypto.randomBytes(32).toString('hex');
const values = {
  NODE_ENV: 'development',
  PORT: '3001',
  DATABASE_URL: services
    ? `postgresql://kheldim_test:${services.pgPassword}@localhost:55432/kheldim_sandbox?schema=public`
    : 'postgresql://kheldim:kheldim_local@localhost:5432/kheldim?schema=public',
  REDIS_URL: services
    ? `redis://:${services.redisPassword}@localhost:56379`
    : 'redis://localhost:6379',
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
  SMS_GATEWAY_URL: '',
  SMS_GATEWAY_TOKEN: '',
  ESEWA_SDK_CLIENT_ID: 'JB0BBQ4aD0UqIThFJwAKBgAXEUkEGQUBBAwdOgABHD4DChwUAB0R',
  ESEWA_SDK_SECRET: 'BhwIWQQADhIYSxILExMcAgFXFhcOBwAKBgAXEQ==',
  ESEWA_VERIFY_MERCHANT_ID: '',
  ESEWA_VERIFY_MERCHANT_SECRET: '',
};
fs.writeFileSync(
  file,
  Object.entries(values)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n') + '\n',
  { mode: 0o600 },
);
console.log('Created ignored sandbox server settings. Signing keys stay on the server.');
console.log('Use API mode in apps/mobile/.env.local when the sandbox API is running.');
