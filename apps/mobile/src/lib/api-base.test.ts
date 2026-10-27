import { describe, expect, it } from 'vitest';
import { resolveApiBase } from './api-base';

describe('local API connectivity', () => {
  it('uses the browser origin instead of an obsolete private IP', () => {
    expect(resolveApiBase('http://10.147.199.144:3001/api/v1', true, 'http://localhost:8081')).toBe(
      'http://localhost:8081/api/v1',
    );
    expect(
      resolveApiBase('http://10.147.199.144:3001/api/v1', true, 'http://10.147.199.128:8081'),
    ).toBe('http://10.147.199.128:8081/api/v1');
  });
  it('uses the native bundle host and supports Metro HTTPS tunnels', () => {
    expect(
      resolveApiBase(
        'http://192.168.1.20:3001/api/v1',
        true,
        'http://192.168.1.30:8081/index.bundle?platform=android',
      ),
    ).toBe('http://192.168.1.30:8081/api/v1');
    expect(
      resolveApiBase(
        'http://localhost:3001/api/v1',
        true,
        'https://example.exp.direct/index.bundle',
      ),
    ).toBe('https://example.exp.direct/api/v1');
  });
  it('preserves a deliberately configured hosted API', () => {
    expect(
      resolveApiBase('https://sandbox.example.com/api/v1/', true, 'http://localhost:8081'),
    ).toBe('https://sandbox.example.com/api/v1');
  });
  it('does not replace production endpoints or use file/invalid origins', () => {
    expect(resolveApiBase('http://10.0.0.1:3001/api/v1', false, 'http://localhost:8081')).toBe(
      'http://10.0.0.1:3001/api/v1',
    );
    expect(resolveApiBase(undefined, true, 'file:///app/main.js')).toBe(
      'http://localhost:3001/api/v1',
    );
    expect(resolveApiBase(undefined, true)).toBe('http://localhost:3001/api/v1');
    expect(resolveApiBase('broken-url', true, 'http://localhost:8081')).toBe('broken-url');
  });
});
