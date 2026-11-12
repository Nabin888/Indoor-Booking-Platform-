// Turf owner POS data shapes, shared by the web POS and the phone app (owner mode).
export type Channel = 'APP' | 'WALK_IN' | 'PHONE';
export type BookingRow = {
  id: string;
  code: string;
  customerName: string;
  customerPhone: string;
  courtId: string | null;
  courtName: string;
  startsAt: string;
  endsAt: string;
  channel: Channel;
  status: string;
  state: 'UPCOMING' | 'IN_PLAY' | 'CHECKED_IN' | 'COMPLETED' | 'AWAITING_PAYMENT' | string;
  total: number;
  paid: number;
  outstanding: number;
  paymentState: 'PAID' | 'PARTIAL' | 'UNPAID' | 'AWAITING';
};
export type Dashboard = {
  date: string;
  isToday: boolean;
  kpis: {
    todaysBookings: number;
    completed: number;
    remaining: number;
    availableCourtHours: number;
    collectedToday: number;
    outstanding: number;
    occupancy: number | null;
    liveCourts: number;
    totalCourts: number;
  };
  week: { date: string; bookings: number; revenue: number }[];
  sources: { channel: Channel; count: number }[];
  courts: {
    courtId: string;
    name: string;
    format: string;
    sport: string;
    status: 'IN_PLAY' | 'NEXT' | 'AVAILABLE';
    current: BookingRow | null;
    next: BookingRow | null;
  }[];
  bookings: BookingRow[];
  attention: {
    balances: { count: number; total: number };
    awaiting: { count: number; first: BookingRow | null };
    maintenance: { court: string; reason: string; startsAt: string; endsAt: string }[];
  };
};
export type CalendarCourt = {
  id: string;
  name: string;
  format: string;
  sport: string;
  sportId: string;
  basePrice: number;
  slots: {
    id: string;
    hour: number;
    startsAt: string;
    endsAt: string;
    price: number;
    state: 'AVAILABLE' | 'BOOKED' | 'BLOCKED' | 'PAST';
    blockReason: string | null;
    booking: BookingRow | null;
  }[];
};
export type BookingDetail = BookingRow & {
  venue: {
    id: string;
    name: string;
    location: string;
    city: string;
    application: Record<string, string> | null;
  };
  courtTotal: number;
  equipmentTotal: number;
  discount: number;
  createdAt: string;
  hours: { startsAt: string; endsAt: string; price: number }[];
  equipment: { name: string; quantity: number; unitPrice: number; size: string | null }[];
  payments: {
    kind: string;
    method: string;
    amount: number;
    at: string | null;
    note?: string | null;
  }[];
  canCheckIn: boolean;
  canCancel: boolean;
};
