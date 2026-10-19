import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifySdkTransaction } from './esewa-sdk';

const productId = 'c324b2b8-f73e-4d41-a07f-11f88a139f02';
const receipt = () => ({
  productId,
  totalAmount: '488.00',
  code: '00',
  transactionDetails: { referenceId: 'TEST-123', status: 'COMPLETE' },
});
describe('native eSewa verification', () => {
  beforeEach(() => {
    vi.stubEnv('ESEWA_ENV', 'uat');
    vi.stubEnv('ESEWA_VERIFY_MERCHANT_ID', 'server-merchant');
    vi.stubEnv('ESEWA_VERIFY_MERCHANT_SECRET', 'server-secret');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const respond = (payload: unknown) =>
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => payload }));

  it('verifies exact recorded paisa, product, reference and COMPLETE status with server credentials', async () => {
    respond([receipt()]);
    await expect(verifySdkTransaction(48800, productId, 'TEST-123')).resolves.toBe('TEST-123');
    expect(fetch).toHaveBeenCalledWith(
      'https://rc.esewa.com.np/mobile/transaction?txnRefId=TEST-123',
      expect.objectContaining({
        headers: {
          merchantId: 'server-merchant',
          merchantSecret: 'server-secret',
          'Content-Type': 'application/json',
        },
      }),
    );
  });
  it('can reconcile a lost SDK callback using the recorded product and amount', async () => {
    respond([receipt()]);
    await expect(verifySdkTransaction(48800, productId)).resolves.toBe('TEST-123');
    expect(String(vi.mocked(fetch).mock.calls[0]?.[0])).toContain(
      `productId=${productId}&amount=488.00`,
    );
  });
  it.each([
    ['wrong amount', { ...receipt(), totalAmount: '487.99' }],
    ['wrong product', { ...receipt(), productId: 'different' }],
    [
      'wrong reference',
      { ...receipt(), transactionDetails: { referenceId: 'other', status: 'COMPLETE' } },
    ],
    [
      'pending',
      { ...receipt(), transactionDetails: { referenceId: 'TEST-123', status: 'PENDING' } },
    ],
    ['failed', { ...receipt(), code: '01' }],
    ['fractional paisa', { ...receipt(), totalAmount: '488.001' }],
  ])('rejects %s rather than confirming the booking', async (_label, row) => {
    respond([row]);
    await expect(verifySdkTransaction(48800, productId, 'TEST-123')).rejects.toThrow();
  });
  it('rejects ambiguous duplicated transactions', async () => {
    respond([receipt(), receipt()]);
    await expect(verifySdkTransaction(48800, productId)).rejects.toThrow('unique');
  });
  it('handles provider errors without leaking credentials or fabricating success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
    await expect(verifySdkTransaction(48800, productId)).rejects.toThrow(
      'verification is unavailable',
    );
    respond({ error: 'bad credentials' });
    await expect(verifySdkTransaction(48800, productId)).rejects.toThrow('unreadable');
  });
  it('never substitutes SDK keys for missing server verification credentials', async () => {
    vi.stubEnv('ESEWA_VERIFY_MERCHANT_SECRET', '');
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(verifySdkTransaction(48800, productId)).rejects.toThrow('not configured');
    expect(fetcher).not.toHaveBeenCalled();
  });
});
