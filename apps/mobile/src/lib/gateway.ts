import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import {
  dateAfter,
  quote,
  type Booking,
  type CreateBooking,
  type Match,
  type Product,
  type Session,
  type Slot,
  type Sport,
  type User,
  type Venue,
  type ApiEnvelope,
} from '@kheldim/domain';
import {
  venues as demoVenues,
  sports as demoSports,
  matches as demoMatches,
  products as demoProducts,
} from '@kheldim/domain/fixtures';
import { sessionStorage } from './session';
import { useApp } from './state';
import { resolveApiBase } from './api-base';
import { devServerUrl } from './dev-server';
export const DEMO =
  process.env.EXPO_PUBLIC_DEMO_MODE === 'true' ||
  (__DEV__ && process.env.EXPO_PUBLIC_DEMO_MODE !== 'false');
const API = resolveApiBase(process.env.EXPO_PUBLIC_API_URL, __DEV__, devServerUrl());
export type Announcement = {
  id: string;
  version: number;
  title: string;
  body: string;
  kind: string;
  placement: 'HOME_BANNER' | 'CARD' | 'POPUP';
  priority: number;
  imageUrl: string | null;
  ctaLabel: string | null;
  ctaLink: string | null;
  frequency: 'ALWAYS' | 'ONCE_PER_USER' | 'ONCE_PER_SESSION';
  dismissible: boolean;
  expiresAt: string | null;
};
let refreshing: Promise<Session> | null = null;
export class ApiError extends Error {
  constructor(
    message: string,
    public status = 0,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}
async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(sessionStorage.get()
          ? { Authorization: `Bearer ${sessionStorage.get()!.accessToken}` }
          : {}),
        ...init.headers,
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ApiError('Cannot connect. Check your internet connection and try again.');
  }
  if (response.status === 401 && retry && sessionStorage.get() && path !== '/auth/refresh') {
    refreshing ??= request<Session>(
      '/auth/refresh',
      {
        method: 'POST',
        body: JSON.stringify({ refreshToken: sessionStorage.get()!.refreshToken }),
      },
      false,
    )
      .then(async (s) => {
        await sessionStorage.set(s);
        return s;
      })
      .finally(() => {
        refreshing = null;
      });
    try {
      await refreshing;
    } catch {
      await useApp.getState().setSession(null);
      throw new ApiError('Your session expired. Please sign in again.', 401);
    }
    return request(path, init, false);
  }
  const body = (await response.json()) as ApiEnvelope<T>;
  if (!body.success)
    throw new ApiError(body.error.message, response.status, body.error.retryAfterSeconds);
  if (!response.ok) throw new ApiError('Request failed. Please try again.', response.status);
  return body.data;
}
/** Authenticated API call with session refresh, for feature modules such as the owner POS. */
export const apiRequest = request;
export type AuthFlow = 'register' | 'login' | 'reset';
const AUTH_PATHS: Record<AuthFlow, string> = {
  register: '/auth/register/start',
  login: '/auth/login/start',
  reset: '/auth/password/reset/start',
};
export const apiBase = () => API;
async function demoBookings(): Promise<Booking[]> {
  const raw = await AsyncStorage.getItem('kheldim.demo.bookings.v1');
  let rows: Booking[] = [];
  try {
    rows = raw ? (JSON.parse(raw) as Booking[]) : [];
  } catch {
    /* Ignore invalid development-only cache. */
  }
  return rows.map((b) =>
    b.status === 'PAYMENT_PENDING' && new Date(b.expiresAt) <= new Date()
      ? { ...b, status: 'EXPIRED' }
      : b,
  );
}
async function saveBooking(booking: Booking) {
  const rows = await demoBookings();
  await AsyncStorage.setItem(
    'kheldim.demo.bookings.v1',
    JSON.stringify([booking, ...rows.filter((b) => b.id !== booking.id)]),
  );
  return booking;
}
async function cachedCatalog<T>(path: string): Promise<T> {
  try {
    const data = await request<T>(path);
    await AsyncStorage.setItem(`kheldim.catalog.v1.${path}`, JSON.stringify(data));
    useApp.getState().setOffline(false);
    return data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      const saved = await AsyncStorage.getItem(`kheldim.catalog.v1.${path}`);
      if (saved) {
        useApp.getState().setOffline(true);
        return JSON.parse(saved) as T;
      }
    }
    throw error;
  }
}
function venue(id: string) {
  const v = demoVenues.find((v) => v.id === id);
  if (!v) throw new ApiError('Venue not found');
  return v;
}
const demoSlots = new Map<string, Slot>();
export const gateway = {
  registerPushDevice(data: {
    installationId: string;
    installationSecret: string;
    platform: 'android' | 'ios';
    token: string;
  }) {
    if (DEMO) return Promise.resolve({ id: '', platform: data.platform, active: false });
    return request<{ id: string; platform: string; active: boolean }>('/notifications/devices', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  revokePushDevice(data: { installationId: string; installationSecret: string }) {
    return DEMO
      ? Promise.resolve(null)
      : request('/notifications/devices', { method: 'DELETE', body: JSON.stringify(data) });
  },
  testPushNotification() {
    if (!__DEV__ || DEMO)
      return Promise.reject(new ApiError('Push testing is unavailable in this build.'));
    return request('/notifications/devices/test', { method: 'POST', body: '{}' });
  },
  config: (): Promise<{
    commissionBps: number;
    advanceBps: number;
    developmentPayments: boolean;
    paymentEnvironment?: 'simulation' | 'uat' | 'production';
    nativeVerificationReady?: boolean;
  }> =>
    DEMO
      ? Promise.resolve({
          commissionBps: 800,
          advanceBps: 800,
          developmentPayments: true,
          paymentEnvironment: 'simulation',
        })
      : request('/config'),
  async notifications(): Promise<{ id: string; title: string; body: string }[]> {
    return DEMO
      ? (await demoBookings())
          .filter((b) => b.status === 'CONFIRMED')
          .map((b) => ({
            id: b.id,
            title: 'Your court is booked!',
            body: `${b.venueName} · ${b.code}`,
          }))
      : request('/users/me/notifications');
  },
  async rewards(): Promise<{ id: string; reason: string; points: number }[]> {
    return DEMO
      ? [{ id: 'demo-reward', reason: 'Sample welcome reward', points: 850 }]
      : request('/users/me/rewards');
  },
  async teams(): Promise<{ id: string; name: string; members: number; inviteCode: string }[]> {
    return DEMO
      ? JSON.parse((await AsyncStorage.getItem('kheldim.demo.teams')) ?? '[]')
      : request('/teams');
  },
  async createTeam(name: string, sportId: string) {
    if (!DEMO)
      return request('/teams', { method: 'POST', body: JSON.stringify({ name, sportId }) });
    const team = {
      id: Crypto.randomUUID(),
      name,
      members: 1,
      inviteCode: Crypto.randomUUID().replace(/-/g, ''),
    };
    await AsyncStorage.setItem(
      'kheldim.demo.teams',
      JSON.stringify([...(await this.teams()), team]),
    );
    return team;
  },
  async joinTeam(code: string) {
    if (DEMO)
      throw new ApiError('Demo teams stay on this device. Use API mode to invite other players.');
    return request('/teams/join', { method: 'POST', body: JSON.stringify({ code }) });
  },
  async messages(
    id: string,
  ): Promise<{ id: string; userId: string; sender: string; text: string; createdAt: string }[]> {
    return DEMO
      ? JSON.parse((await AsyncStorage.getItem(`kheldim.demo.chat.${id}`)) ?? '[]')
      : request(`/teams/${id}/messages`);
  },
  async sendMessage(id: string, text: string) {
    if (!DEMO)
      return request(`/teams/${id}/messages`, { method: 'POST', body: JSON.stringify({ text }) });
    const message = {
      id: Crypto.randomUUID(),
      userId: sessionStorage.get()!.user.id,
      sender: sessionStorage.get()!.user.name,
      text,
      createdAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(
      `kheldim.demo.chat.${id}`,
      JSON.stringify([...(await this.messages(id)), message]),
    );
    return message;
  },
  async postMatch(input: {
    title: string;
    sportId: string;
    venue: string;
    startsAt: string;
    fee: number;
    capacity: number;
    skill: string;
    description: string;
  }) {
    if (!DEMO)
      return request('/community/matches', { method: 'POST', body: JSON.stringify(input) });
    const m = {
      ...input,
      id: Crypto.randomUUID(),
      host: sessionStorage.get()!.user.name,
      joined: 1,
    };
    const rows = JSON.parse(
      (await AsyncStorage.getItem('kheldim.demo.matches')) ?? '[]',
    ) as Match[];
    await AsyncStorage.setItem('kheldim.demo.matches', JSON.stringify([...rows, m]));
    return m;
  },
  /** Published in-app content from the admin portal. Demo builds show none. */
  announcements: (): Promise<Announcement[]> =>
    DEMO ? Promise.resolve([]) : cachedCatalog('/content/announcements'),
  sports: (): Promise<Sport[]> => (DEMO ? Promise.resolve(demoSports) : cachedCatalog('/sports')),
  venues: (): Promise<Venue[]> => (DEMO ? Promise.resolve(demoVenues) : cachedCatalog('/venues')),
  venue: (id: string): Promise<Venue> =>
    DEMO ? Promise.resolve(venue(id)) : cachedCatalog(`/venues/${encodeURIComponent(id)}`),
  async slots(venueId: string, courtId: string, date: string): Promise<Slot[]> {
    if (!DEMO)
      return request(
        `/venues/${encodeURIComponent(venueId)}/availability?courtId=${encodeURIComponent(courtId)}&date=${date}`,
      );
    const bookings = await demoBookings();
    const v = venue(venueId);
    return Array.from({ length: 16 }, (_, index) => {
      const hour = index + 6;
      const id = `demo-${courtId}-${date}-${hour}`;
      const startsAt = new Date(
        `${date}T${String(hour).padStart(2, '0')}:00:00+05:45`,
      ).toISOString();
      const slot = {
        id,
        courtId,
        startsAt,
        endsAt: new Date(new Date(startsAt).getTime() + 3600000).toISOString(),
        price: v.startingPrice + (hour >= 17 ? 50000 : 0),
        available:
          hour % 5 !== 1 &&
          new Date(startsAt) > new Date() &&
          !bookings.some(
            (b) =>
              b.courtName === v.courts.find((c) => c.id === courtId)?.name &&
              b.venueId === venueId &&
              b.startsAt === startsAt &&
              ['CONFIRMED', 'PAYMENT_PENDING', 'CHECKED_IN'].includes(b.status),
          ),
      };
      demoSlots.set(id, slot);
      return slot;
    });
  },
  /**
   * Step 1 of create account (name + number + password), log in (number + password) or forgot
   * password: the server checks the details, then texts a 6-digit code.
   */
  async authStart(flow: AuthFlow, body: { phone: string; name?: string; password?: string }) {
    const { phone, name, password } = body;
    // The server accepts only each step's own fields.
    const fields =
      flow === 'register'
        ? { phone, name, password }
        : flow === 'login'
          ? { phone, password }
          : { phone };
    return DEMO
      ? { expiresIn: 300, resendAfter: 60 }
      : request<{ expiresIn: number; resendAfter: number }>(AUTH_PATHS[flow], {
          method: 'POST',
          body: JSON.stringify(fields),
        });
  },
  /**
   * Step 2: the SMS code (plus the new password when resetting). Log in and reset return the
   * signed-in session; create account returns null (the new account then logs in).
   */
  async authVerify(
    flow: AuthFlow,
    input: { phone: string; code: string; password?: string; name: string; owner: boolean },
  ): Promise<Session | null> {
    const { phone, code, password, name, owner } = input;
    if (!DEMO) {
      const result = await request<Session | { registered: true }>(
        AUTH_PATHS[flow].replace(/start$/, 'verify'),
        {
          method: 'POST',
          body: JSON.stringify({ phone, code, ...(flow === 'reset' ? { password } : {}) }),
        },
      );
      return flow === 'register' ? null : (result as Session);
    }
    if (code !== '123456') throw new ApiError('Use the development code 123456');
    if (flow === 'register') return null;
    return {
      accessToken: 'demo-access',
      refreshToken: 'demo-refresh',
      user: {
        id: 'demo-player',
        name: name || 'Nabin Shahi',
        phone,
        role: owner ? 'VENUE_OWNER' : 'PLAYER',
        points: 850,
      },
    };
  },
  async logout() {
    if (!DEMO) await request('/auth/logout', { method: 'POST' });
  },
  async profile(): Promise<User> {
    return DEMO ? sessionStorage.get()!.user : request('/users/me');
  },
  async updateProfile(name: string): Promise<User> {
    if (!DEMO) return request('/users/me', { method: 'PATCH', body: JSON.stringify({ name }) });
    const s = sessionStorage.get()!;
    const user = { ...s.user, name };
    await sessionStorage.set({ ...s, user });
    return user;
  },
  bookings: (): Promise<Booking[]> => (DEMO ? demoBookings() : request('/bookings')),
  async booking(id: string): Promise<Booking> {
    if (!DEMO) return request(`/bookings/${id}`);
    const b = (await demoBookings()).find((b) => b.id === id);
    if (!b) throw new ApiError('Booking not found');
    return b;
  },
  async createBooking(input: CreateBooking, key: string): Promise<Booking> {
    if (!DEMO)
      return request('/bookings', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify(input),
      });
    if (!sessionStorage.get()) throw new ApiError('Please sign in', 401);
    const previous = (await demoBookings()).find((b) => b.id === key);
    if (previous) return previous;
    const slot = demoSlots.get(input.slotId);
    if (!slot) throw new ApiError('Please select your slot again');
    const v = demoVenues.find((v) => v.courts.some((c) => c.id === slot.courtId))!;
    const fresh = await this.slots(
      v.id,
      slot.courtId,
      slot.startsAt.length
        ? new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kathmandu',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date(slot.startsAt))
        : dateAfter(0),
    );
    if (!fresh.find((s) => s.id === slot.id)?.available)
      throw new ApiError('This slot is no longer available', 409);
    const equipmentTotal = input.equipment.reduce(
      (sum, e) => sum + (v.equipment.find((i) => i.id === e.equipmentId)?.price ?? 0) * e.quantity,
      0,
    );
    const totals = quote(slot.price, equipmentTotal);
    return saveBooking({
      id: key,
      code: `DEMO-${key.slice(0, 8).toUpperCase()}`,
      venueId: v.id,
      venueName: v.name,
      venueImage: v.image,
      courtName: v.courts.find((c) => c.id === slot.courtId)!.name,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      status: 'PAYMENT_PENDING',
      total: totals.total,
      advance: totals.advance,
      remaining: totals.remaining,
      equipmentTotal,
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      createdAt: new Date().toISOString(),
    });
  },
  async cancelBooking(id: string) {
    if (!DEMO) return request<Booking>(`/bookings/${id}/cancel`, { method: 'POST' });
    const b = await this.booking(id);
    return saveBooking({
      ...b,
      status: b.status === 'CONFIRMED' ? 'REFUND_PENDING' : 'CANCELLED',
      qrToken: undefined,
    });
  },
  async paymentIntent(id: string) {
    return request<{ bookingId: string; checkoutUrl: string }>(`/payments/${id}/intent`, {
      method: 'POST',
    });
  },
  async verifyPayment(id: string): Promise<Booking> {
    return request(`/payments/${id}/verify`, { method: 'POST' });
  },
  async nativePaymentIntent(id: string) {
    return request<import('../../modules/kheldim-esewa').NativeEsewaIntent>(
      `/payments/${id}/native-intent`,
      { method: 'POST' },
    );
  },
  async verifyNativePayment(id: string, reference?: string): Promise<Booking> {
    return request(`/payments/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ reference }),
    });
  },
  async simulatePayment(id: string): Promise<Booking> {
    if (!DEMO) return request(`/payments/${id}/simulate`, { method: 'POST' });
    const b = await this.booking(id);
    if (b.status !== 'PAYMENT_PENDING')
      throw new ApiError('This reservation is no longer awaiting payment');
    return saveBooking({ ...b, status: 'CONFIRMED', qrToken: `DEMO-ONLY:${Crypto.randomUUID()}` });
  },
  async matches(): Promise<Match[]> {
    return DEMO
      ? [
          ...demoMatches,
          ...(JSON.parse((await AsyncStorage.getItem('kheldim.demo.matches')) ?? '[]') as Match[]),
        ].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      : request('/community/matches');
  },
  async joinMatch(id: string) {
    if (!sessionStorage.get()) throw new ApiError('Please sign in to request a place', 401);
    if (!DEMO)
      return request<{ status: string }>(`/community/matches/${id}/join`, { method: 'POST' });
    const ids = await this.requestedMatches();
    await AsyncStorage.setItem('kheldim.demo.requests', JSON.stringify([...new Set([...ids, id])]));
    return { status: 'REQUESTED' };
  },
  async requestedMatches(): Promise<string[]> {
    return DEMO
      ? JSON.parse((await AsyncStorage.getItem('kheldim.demo.requests')) ?? '[]')
      : request('/community/requests');
  },
  products: (): Promise<Product[]> => (DEMO ? Promise.resolve(demoProducts) : request('/products')),
  async ownerBookings(): Promise<Booking[]> {
    return DEMO ? demoBookings() : request('/owner/bookings');
  },
  async ownerVenues(): Promise<Venue[]> {
    return DEMO ? demoVenues : request('/owner/venues');
  },
  async walkIn(
    input: { slotId: string; name: string; phone: string; equipment: CreateBooking['equipment'] },
    key: string,
  ): Promise<Booking> {
    if (!DEMO)
      return request('/owner/walk-ins', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify(input),
      });
    if (sessionStorage.get()?.user.role !== 'VENUE_OWNER')
      throw new ApiError('Venue owner access required', 403);
    const b = await this.createBooking({ slotId: input.slotId, equipment: input.equipment }, key);
    if (b.status !== 'PAYMENT_PENDING' && b.status !== 'CONFIRMED')
      throw new ApiError('Reservation expired. Choose another slot.');
    return saveBooking({
      ...b,
      customerName: input.name,
      customerPhone: input.phone,
      source: 'WALK_IN',
      status: 'CONFIRMED',
      advance: b.total,
      remaining: 0,
      qrToken: b.qrToken ?? `DEMO-ONLY:${Crypto.randomUUID()}`,
    });
  },
  async checkIn(code: string) {
    if (!DEMO)
      return request<Booking>('/owner/check-in', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
    const b = (await demoBookings()).find((b) => b.code === code.trim().toUpperCase());
    if (!b || b.status !== 'CONFIRMED') throw new ApiError('No confirmed booking with this code');
    return saveBooking({ ...b, status: 'CHECKED_IN' });
  },
  async checkInToken(token: string) {
    if (!DEMO)
      return request<Booking>('/owner/check-in', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
    const b = (await demoBookings()).find((b) => b.qrToken === token);
    if (!b) throw new ApiError('Pass not found');
    return this.checkIn(b.code);
  },
};
