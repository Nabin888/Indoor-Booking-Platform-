import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { EsewaProvider, signEsewa } from './payments';
describe('eSewa trust boundary', () => {
  it('accepts the alternate documented status schema with an exact paisa match', async () => {
    vi.stubEnv('ESEWA_PRODUCT_CODE', 'EPAYTEST');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 'COMPLETE',
          pid: 'tx',
          totalAmount: '125.50',
          scd: 'EPAYTEST',
          refId: 'ref-verified',
        }),
      }),
    );
    await expect(new EsewaProvider().verify(12550, 'tx')).resolves.toBe('ref-verified');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it('signs ordered ePay fields using HMAC SHA256', () => {
    const expected = createHmac('sha256', 'test-key')
      .update('total_amount=200.00,transaction_uuid=payment-1,product_code=EPAYTEST')
      .digest('base64');
    expect(signEsewa('200.00', 'payment-1', 'EPAYTEST', 'test-key')).toBe(expected);
  });
  it('rejects tampered callback data', () => {
    vi.stubEnv('ESEWA_SECRET', 'test-secret');
    const uuid = '61742712-4430-4ace-a763-224e1e952bb2';
    const data = {
      total_amount: '200.00',
      transaction_uuid: uuid,
      product_code: 'EPAYTEST',
      status: 'COMPLETE',
      signed_field_names: 'total_amount,transaction_uuid,product_code,status',
      signature: createHmac('sha256', 'test-secret')
        .update(
          `total_amount=200.00,transaction_uuid=${uuid},product_code=EPAYTEST,status=COMPLETE`,
        )
        .digest('base64'),
    };
    const provider = new EsewaProvider();
    expect(provider.callback(Buffer.from(JSON.stringify(data)).toString('base64'))).toEqual({
      uuid,
      amount: '200.00',
      product: 'EPAYTEST',
    });
    expect(() =>
      provider.callback(
        Buffer.from(JSON.stringify({ ...data, total_amount: '1.00' })).toString('base64'),
      ),
    ).toThrow();
  });
  it('does not accept an incomplete payment or an incorrect amount', async () => {
    vi.stubEnv('ESEWA_PRODUCT_CODE', 'EPAYTEST');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 'PENDING',
          transaction_uuid: 'tx',
          total_amount: '200.00',
          product_code: 'EPAYTEST',
        }),
      }),
    );
    await expect(new EsewaProvider().verify(20000, 'tx')).rejects.toThrow('not complete');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 'COMPLETE',
          transaction_uuid: 'tx',
          total_amount: '1.00',
          product_code: 'EPAYTEST',
          ref_id: 'ref',
        }),
      }),
    );
    await expect(new EsewaProvider().verify(20000, 'tx')).rejects.toThrow('do not match');
  });
});
