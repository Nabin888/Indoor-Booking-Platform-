import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeNepalPhone } from '@kheldim/domain';
import { NestSmsError, NestSmsService } from './nestsms';

const messageId = '312056d2-cb38-4ca2-ad93-6bf843198391';
const batchId = '1f0c2883-7130-4448-81e4-0194ae4df45a';
const templateId = '4e087745-d367-49bc-b50d-fd3c22e07303';
function response(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
function configure() {
  vi.stubEnv('NESTSMS_API_KEY', 'mock-provider-key-not-valid');
  vi.stubEnv('NESTSMS_OTP_TEMPLATE_ID', templateId);
  vi.stubEnv(
    'NESTSMS_OTP_VARIABLES',
    JSON.stringify({ code: '$otp', brand: 'Keldim', expires: '5' }),
  );
  vi.stubEnv('NESTSMS_SENDER_ID', '');
}
describe('NestSMS documented provider contract', () => {
  beforeEach(configure);
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each(['9841234567', '9741234567', '+9779841234567', '+9779741234567'])(
    'normalizes valid Nepal mobile number %s',
    async (phone) => {
      const fetcher = vi
        .fn()
        .mockResolvedValue(response({ success: true, data: { message_id: messageId } }));
      vi.stubGlobal('fetch', fetcher);
      await new NestSmsService().sendTransactional(phone, 'Your court is ready.');
      expect(normalizeNepalPhone(phone)).toMatch(/^\+9779[78]\d{8}$/);
      expect(JSON.parse(fetcher.mock.calls[0]![1].body).to).toMatch(/^9[78]\d{8}$/);
    },
  );
  it.each(['984123', '+918412345678', '0141234567', '9641234567', '98412345678', '98412abc67'])(
    'rejects invalid recipient %s before contacting provider',
    async (phone) => {
      const fetcher = vi.fn();
      vi.stubGlobal('fetch', fetcher);
      await expect(new NestSmsService().sendTransactional(phone, 'Reminder')).rejects.toMatchObject(
        { code: 'INVALID_PHONE', ambiguous: false },
      );
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it('sends approved template variables without a raw OTP message', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        response({ success: true, data: { message_id: messageId, batch_id: batchId } }),
      );
    vi.stubGlobal('fetch', fetcher);
    await expect(new NestSmsService().sendOtp('+9779841234567', '123456')).resolves.toEqual({
      messageId,
      batchId,
      jobId: undefined,
      status: 'queued',
    });
    expect(fetcher.mock.calls[0]![0]).toBe('https://auth.nestsms.com/api/v1/sms/send');
    expect(fetcher.mock.calls[0]![1].headers).toMatchObject({
      'X-API-Key': 'mock-provider-key-not-valid',
    });
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual({
      to: '9841234567',
      template_id: templateId,
      variables: { code: '123456', brand: 'Keldim', expires: '5' },
      message_type: 'otp',
    });
    expect(fetcher.mock.calls[0]![1].redirect).toBe('error');
  });
  it('accepts the documented legacy queue acknowledgement without inventing a delivery ID', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(response({ success: true, data: { job_id: 'queue-only' } }));
    vi.stubGlobal('fetch', fetcher);
    const receipt = await new NestSmsService().sendTransactional('9841234567', 'Reminder');
    expect(receipt).toEqual({
      status: 'queued',
      jobId: 'queue-only',
      messageId: undefined,
      batchId: undefined,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('sends raw transactional content using the documented encoding and optional sender', async () => {
    vi.stubEnv('NESTSMS_SENDER_ID', 'Keldim');
    const fetcher = vi
      .fn()
      .mockResolvedValue(response({ success: true, data: { message_id: messageId } }));
    vi.stubGlobal('fetch', fetcher);
    await new NestSmsService().sendTransactional('9841234567', 'नमस्ते');
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual({
      to: '9841234567',
      message: 'नमस्ते',
      type: 'unicode',
      message_type: 'transactional',
      sender_id: 'Keldim',
    });
  });
  it.each([
    ['NESTSMS_OTP_TEMPLATE_ID', ''],
    ['NESTSMS_OTP_TEMPLATE_ID', 'invented-template'],
    ['NESTSMS_OTP_VARIABLES', ''],
    ['NESTSMS_OTP_VARIABLES', '{}'],
    ['NESTSMS_OTP_VARIABLES', '{"otp":"123456"}'],
    ['NESTSMS_OTP_VARIABLES', '{"otp":"$otp","code":"$otp"}'],
    ['NESTSMS_OTP_VARIABLES', '{"bad name":"$otp"}'],
  ])('fails closed on missing or invalid template configuration %s=%s', async (name, value) => {
    vi.stubEnv(name, value);
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    expect(() => new NestSmsService().assertOtpConfigured()).toThrow(NestSmsError);
    await expect(new NestSmsService().sendOtp('9841234567', '123456')).rejects.toMatchObject({
      code: 'OTP_TEMPLATE_CONFIGURATION',
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('fails closed with a missing server key', async () => {
    vi.stubEnv('NESTSMS_API_KEY', '');
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(new NestSmsService().sendOtp('9841234567', '123456')).rejects.toMatchObject({
      code: 'CONFIGURATION_MISSING',
      retryable: false,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each(['12345', '1234567', '12abcd'])(
    'rejects an invalid internal OTP format %s',
    async (otp) => {
      const fetcher = vi.fn();
      vi.stubGlobal('fetch', fetcher);
      await expect(new NestSmsService().sendOtp('9841234567', otp)).rejects.toMatchObject({
        code: 'INVALID_OTP_FORMAT',
      });
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it.each([
    ['INVALID_API_KEY', 401],
    ['INSUFFICIENT_BALANCE', 400],
    ['INSUFFICIENT_PERMISSIONS', 403],
    ['INVALID_TO_FORMAT', 400],
  ])(
    'handles %s as a definite rejection without retry or private error echo',
    async (code, status) => {
      const fetcher = vi
        .fn()
        .mockResolvedValue(
          response({ success: false, code, error: 'PRIVATE OTP secret-token' }, status),
        );
      vi.stubGlobal('fetch', fetcher);
      await expect(
        new NestSmsService().sendTransactional('9841234567', 'Reminder'),
      ).rejects.toMatchObject({
        code,
        retryable: false,
        ambiguous: false,
        message: `SMS service error: ${code}`,
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
  it('permits deferred retry only for an explicit rate-limit rejection', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        response({ success: false, code: 'RATE_LIMIT_EXCEEDED', retry_after: 30 }, 429),
      );
    vi.stubGlobal('fetch', fetcher);
    await expect(
      new NestSmsService().sendTransactional('9841234567', 'Reminder'),
    ).rejects.toMatchObject({
      code: 'RATE_LIMIT_EXCEEDED',
      retryable: true,
      ambiguous: false,
      retryAfterSeconds: 30,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('does not retry an ambiguous send timeout', async () => {
    const fetcher = vi.fn().mockRejectedValue(new DOMException('PRIVATE CONTENT', 'TimeoutError'));
    vi.stubGlobal('fetch', fetcher);
    await expect(
      new NestSmsService().sendTransactional('9841234567', 'Reminder'),
    ).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT', retryable: false, ambiguous: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([
    response({ success: false }, 503),
    response({ success: true, data: {} }),
    response({ unexpected: 'body' }),
  ])('never retries a send after an outage or malformed acknowledgement', async (reply) => {
    const fetcher = vi.fn().mockResolvedValue(reply);
    vi.stubGlobal('fetch', fetcher);
    await expect(
      new NestSmsService().sendTransactional('9841234567', 'Reminder'),
    ).rejects.toMatchObject({ retryable: false, ambiguous: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('parses the documented wallet response', async () => {
    const data = {
      balance: 500,
      currency: 'NPR',
      per_message_cost: 1,
      messages_remaining: 500,
      usage: {
        total_messages_sent: 1234,
        successful: 1200,
        delivered: 1150,
        failed: 34,
        total_spent: 1234,
      },
    };
    const fetcher = vi.fn().mockResolvedValue(response({ success: true, data }));
    vi.stubGlobal('fetch', fetcher);
    await expect(new NestSmsService().balance()).resolves.toEqual(data);
    expect(fetcher.mock.calls[0]![0]).toBe('https://auth.nestsms.com/api/v1/sms/balance');
  });
  it('parses single-message delivery status without leaking recipient or provider message', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      response({
        success: true,
        data: {
          message_id: messageId,
          status: 'delivered',
          recipient: '9841234567',
          delivered_at: '2026-10-23T06:15:00.000Z',
          error_message: 'Private information',
        },
      }),
    );
    vi.stubGlobal('fetch', fetcher);
    const result = await new NestSmsService().status(messageId);
    expect(result).toMatchObject({
      messageId,
      status: 'delivered',
      deliveredAt: new Date('2026-10-23T06:15:00.000Z'),
    });
    expect(result).not.toHaveProperty('recipient');
    expect(result).not.toHaveProperty('error_message');
    expect(fetcher.mock.calls[0]![0]).toBe(
      `https://auth.nestsms.com/api/v1/sms/status/${messageId}`,
    );
  });
  it('rejects a job-only ID and undocumented batch aggregate status', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(response({ success: true, data: { batch_id: batchId, messages: [] } }));
    vi.stubGlobal('fetch', fetcher);
    await expect(new NestSmsService().status('job-uuid-here')).rejects.toMatchObject({
      code: 'INVALID_STATUS_ID',
    });
    expect(fetcher).not.toHaveBeenCalled();
    await expect(new NestSmsService().status(batchId)).rejects.toMatchObject({
      code: 'INVALID_STATUS_RESPONSE',
    });
  });
  it('does not accept a different message ID as delivery confirmation', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          response({ success: true, data: { message_id: batchId, status: 'delivered' } }),
        ),
    );
    await expect(new NestSmsService().status(messageId)).rejects.toMatchObject({
      code: 'INVALID_STATUS_RESPONSE',
    });
  });
  it('retries only idempotent GET requests on a network outage with bounded backoff', async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(
        response({ success: true, data: { message_id: messageId, status: 'sent' } }),
      );
    vi.stubGlobal('fetch', fetcher);
    const pending = new NestSmsService().status(messageId);
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toMatchObject({ status: 'sent' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
