import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Database } from './core';
import { NestSmsError, type NestSmsService } from './nestsms';
import { SmsDeliveryWorker } from './sms-delivery';

const messageId = '312056d2-cb38-4ca2-ad93-6bf843198391';
const batchId = '1f0c2883-7130-4448-81e4-0194ae4df45a';
function setup(overrides = {}) {
  vi.stubEnv('SMS_MODE', 'nestsms');
  const row = { id: 'receipt', messageId, batchId: null, statusAttempts: 1, ...overrides };
  const db = {
    $queryRaw: vi.fn().mockResolvedValue([row]),
    smsDelivery: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  const provider = {
    status: vi.fn().mockResolvedValue({ messageId, status: 'delivered' }),
    sendTransactional: vi.fn(),
    sendOtp: vi.fn(),
  };
  return {
    db,
    provider,
    worker: new SmsDeliveryWorker(db as unknown as Database, provider as unknown as NestSmsService),
  };
}
afterEach(() => vi.unstubAllEnvs());

describe('SMS delivery tracking', () => {
  it('does not contact the provider while live SMS is disabled', async () => {
    const { db, provider, worker } = setup();
    vi.stubEnv('SMS_MODE', 'development');
    await worker.poll();
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(provider.status).not.toHaveBeenCalled();
  });
  it('records actual delivery using message ID and never resubmits an SMS', async () => {
    const { db, provider, worker } = setup();
    await worker.poll();
    expect(provider.status).toHaveBeenCalledWith(messageId);
    expect(db.smsDelivery.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'DELIVERED', nextStatusAt: null }),
      }),
    );
    expect(provider.sendTransactional).not.toHaveBeenCalled();
    expect(provider.sendOtp).not.toHaveBeenCalled();
  });
  it('uses a batch ID when no message ID was returned, never a job identifier', async () => {
    const { provider, worker } = setup({ messageId: null, batchId });
    await worker.poll();
    expect(provider.status).toHaveBeenCalledWith(batchId);
    const untrackable = setup({ messageId: null, batchId: null, jobId: 'queue-job' });
    await untrackable.worker.poll();
    expect(untrackable.provider.status).not.toHaveBeenCalled();
  });
  it('keeps queued distinct from delivered and schedules another bounded check', async () => {
    const { db, provider, worker } = setup();
    provider.status.mockResolvedValue({ messageId, status: 'queued' });
    await worker.poll();
    expect(db.smsDelivery.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'QUEUED', nextStatusAt: expect.any(Date) }),
      }),
    );
  });
  it('marks expired tracking unknown rather than pretending it failed or delivered', async () => {
    const { db, worker } = setup();
    db.$queryRaw.mockResolvedValue([]);
    await worker.poll();
    expect(db.smsDelivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'QUEUED', expiresAt: expect.anything() }),
        data: { status: 'UNKNOWN', nextStatusAt: null, lastErrorCode: 'TRACKING_EXPIRED' },
      }),
    );
  });
  it('retries read-only rate limits without exposing raw provider errors', async () => {
    const { db, provider, worker } = setup();
    provider.status.mockRejectedValue(new NestSmsError('RATE_LIMIT_EXCEEDED', true, false, 90));
    await worker.poll();
    expect(db.smsDelivery.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'QUEUED', lastErrorCode: 'RATE_LIMIT_EXCEEDED' }),
      }),
    );
  });
  it('stops automatic tracking for rejected credentials and unsupported responses', async () => {
    const { db, provider, worker } = setup();
    provider.status.mockRejectedValue(new NestSmsError('INVALID_API_KEY'));
    await worker.poll();
    expect(db.smsDelivery.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'UNKNOWN',
          nextStatusAt: null,
          lastErrorCode: 'INVALID_API_KEY',
        }),
      }),
    );
  });
  it('limits repeated status attempts without retrying the original send', async () => {
    const { db, provider, worker } = setup({ statusAttempts: 8 });
    provider.status.mockResolvedValue({ messageId, status: 'queued' });
    await worker.poll();
    expect(db.smsDelivery.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'UNKNOWN', lastErrorCode: 'TRACKING_LIMIT' }),
      }),
    );
    expect(provider.sendTransactional).not.toHaveBeenCalled();
  });
});
