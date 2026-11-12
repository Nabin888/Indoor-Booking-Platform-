import { normalizeNepalPhone, type Product } from '@kheldim/domain';

/** Store orders have no backend yet: they are kept on this device until the order API exists. */
export const STORE_ORDERS_LIVE = false;
/** Nationwide delivery pricing, in paisa. Confirm with operations before launch. */
export const DELIVERY_FEE = 15000;
export const FREE_DELIVERY_FROM = 500000;

export type PaymentMethod = 'COD' | 'ESEWA';
export type BillingDetails = {
  name: string;
  phone: string;
  area: string;
  address: string;
  landmark: string;
  note: string;
};
export type CartLine = { product: Product; quantity: number; size?: string };
export type StoreOrder = {
  id: string;
  code: string;
  createdAt: string;
  items: {
    productId: string;
    name: string;
    category: string;
    icon: string;
    image?: string;
    price: number;
    quantity: number;
    size?: string;
  }[];
  billing: BillingDetails;
  payment: PaymentMethod;
  paymentStatus: 'PAY_ON_DELIVERY' | 'DEMO_PAID';
  subtotal: number;
  delivery: number;
  total: number;
};

export const needsSize = (product: Product) => product.sizes.length > 1;

export function cartLines(
  products: Product[],
  cart: Record<string, number>,
  sizes: Record<string, string>,
): CartLine[] {
  return products
    .filter((product) => (cart[product.id] ?? 0) > 0)
    .map((product) => ({
      product,
      quantity: cart[product.id]!,
      size: needsSize(product) ? sizes[product.id] : product.sizes[0],
    }));
}

export function cartTotals(lines: CartLine[]) {
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
  const savings = lines.reduce(
    (sum, line) =>
      sum + Math.max(0, (line.product.compareAtPrice ?? 0) - line.product.price) * line.quantity,
    0,
  );
  const delivery = count === 0 || subtotal >= FREE_DELIVERY_FROM ? 0 : DELIVERY_FEE;
  return { count, subtotal, savings, delivery, total: subtotal + delivery };
}

export function validateBilling(billing: BillingDetails) {
  const errors: Partial<Record<keyof BillingDetails, string>> = {};
  if (billing.name.trim().length < 2) errors.name = 'Enter the receiver’s full name.';
  try {
    normalizeNepalPhone(billing.phone);
  } catch {
    errors.phone = 'Enter a valid Nepal mobile number, for example 98XXXXXXXX.';
  }
  if (billing.area.trim().length < 2) errors.area = 'Enter your city or district.';
  if (billing.address.trim().length < 5) errors.address = 'Enter your street address or tole.';
  return errors;
}

export function orderCode(random: () => number = Math.random) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return `KHS-${Array.from({ length: 6 }, () => alphabet[Math.floor(random() * alphabet.length)]).join('')}`;
}
