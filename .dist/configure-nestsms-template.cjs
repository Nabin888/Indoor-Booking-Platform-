const fs = require('node:fs');
const { parseEnv } = require('node:util');
const variables = { company_name: 'Keldim', otp: '$otp', time: '5 minutes' };
const updates = {
  NESTSMS_OTP_TEMPLATE_ID: '9e297afe-fe2b-4d2d-9171-9261d6a3ae3d',
  NESTSMS_OTP_VARIABLES: `'${JSON.stringify(variables)}'`,
  SMS_MODE: 'nestsms',
};
for (const file of ['.env.sandbox.local', '.env.runtime.local']) {
  if (!fs.existsSync(file)) continue;
  let content = fs.readFileSync(file, 'utf8');
  for (const [key, value] of Object.entries(updates)) {
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    content = pattern.test(content) ? content.replace(pattern, () => `${key}=${value}`)
      : `${content.trimEnd()}\n${key}=${value}\n`;
  }
  if (!/^NESTSMS_API_KEY=/m.test(content)) content += 'NESTSMS_API_KEY=\n';
  if (!/^SMS_REMINDERS_ENABLED=/m.test(content)) content += 'SMS_REMINDERS_ENABLED=false\n';
  fs.writeFileSync(file, content, { mode: 0o600 });
  const parsed = parseEnv(content);
  if (JSON.stringify(JSON.parse(parsed.NESTSMS_OTP_VARIABLES)) !== JSON.stringify(variables))
    throw new Error('Template variable parsing failed');
  console.log(`${file}: configured verified template and exact variables; API key ${parsed.NESTSMS_API_KEY ? 'already present (not changed)' : 'unset; rotation required'}.`);
}
const nested = JSON.stringify(JSON.stringify(variables));
console.log('Existing runtime env serializer round-trip works for template JSON: ' +
  (parseEnv('VALUE=' + nested).VALUE === JSON.stringify(variables)));
