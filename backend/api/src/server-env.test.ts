import { createRequire } from 'node:module';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
// Vitest runs from the repository root (vitest.config.ts).
const load = createRequire(path.join(process.cwd(), 'package.json'));
const { withServerOverrides } = load('./scripts/server-env.cjs') as {
  withServerOverrides(source: string, values: Record<string, string>): string;
};
describe('sandbox server environment preservation', () => {
  it('preserves template JSON and quoted settings while changing local service addresses', () => {
    const source = `# operator configuration\nNESTSMS_OTP_VARIABLES='{"company_name":"Keldim","otp":"$otp","time":"5 minutes"}'\nPORT=3001\nDATABASE_URL=old\nREDIS_URL=old\n`;
    const output = withServerOverrides(source, {
      PORT: '3002',
      DATABASE_URL: 'postgresql://localhost:55432/test',
      REDIS_URL: 'redis://localhost:56379',
    });
    expect(parseEnv(output).NESTSMS_OTP_VARIABLES).toBe(parseEnv(source).NESTSMS_OTP_VARIABLES);
    expect(JSON.parse(parseEnv(output).NESTSMS_OTP_VARIABLES ?? '')).toEqual({
      company_name: 'Keldim',
      otp: '$otp',
      time: '5 minutes',
    });
    expect(parseEnv(output).PORT).toBe('3002');
    expect(output.startsWith('# operator configuration')).toBe(true);
  });
  it('does not allow unrelated secrets or provider settings to be overwritten', () => {
    expect(() =>
      withServerOverrides('SMS_MODE=nestsms\n', { NESTSMS_API_KEY: 'not-a-real-key' }),
    ).toThrow('Unsupported');
  });
});
