import { describe, expect, it } from 'vitest';
import type { Product } from '@kheldim/domain';
import {
  DELIVERY_FEE,
  cartLines,
  cartTotals,
  orderCode,
  validateBilling,
  type BillingDetails,
} from './store-checkout';

const product = (id: string, price: number, extra: Partial<Product> = {}): Product => ({
  id,
  name: id,
  category: 'ESSENTIALS',
  price,
  icon: 'bag-outline',
  sizes: ['Free size'],
  ...extra,
});
const billing: BillingDetails = {
  name: 'Sita Shrestha',
  phone: '9812345678',
  area: 'Lalitpur',
  address: 'Jhamsikhel-3',
  landmark: '',
  note: '',
};

describe('store checkout', () => {
  it('builds cart lines in catalog order with single sizes filled in', () => {
    const lines = cartLines(
      [product('a', 100), product('b', 200, { sizes: ['S', 'M'] }), product('c', 300)],
      { c: 1, b: 2 },
      { b: 'M' },
    );
    expect(lines.map((l) => [l.product.id, l.quantity, l.size])).toEqual([
      ['b', 2, 'M'],
      ['c', 1, 'Free size'],
    ]);
  });

  it('leaves multi-size products without a size until one is chosen', () => {
    const [line] = cartLines([product('b', 200, { sizes: ['S', 'M'] })], { b: 1 }, {});
    expect(line?.size).toBeUndefined();
  });

  it('charges delivery below the free threshold and totals savings', () => {
    const lines = cartLines([product('a', 120000, { compareAtPrice: 150000 })], { a: 2 }, {});
    expect(cartTotals(lines)).toEqual({
      count: 2,
      subtotal: 240000,
      savings: 60000,
      delivery: DELIVERY_FEE,
      total: 240000 + DELIVERY_FEE,
    });
  });

  it('makes delivery free from the threshold and for an empty cart', () => {
    expect(cartTotals(cartLines([product('a', 500000)], { a: 1 }, {})).delivery).toBe(0);
    expect(cartTotals([]).total).toBe(0);
  });

  it('accepts complete billing details and rejects missing ones', () => {
    expect(validateBilling(billing)).toEqual({});
    expect(
      Object.keys(validateBilling({ ...billing, name: ' ', phone: '12345', address: 'x', area: ' ' })),
    ).toEqual(['name', 'phone', 'area', 'address']);
  });

  it('accepts delivery anywhere in Nepal', () => {
    expect(validateBilling({ ...billing, area: 'Dharan, Sunsari' })).toEqual({});
  });

  it('creates readable order codes', () => {
    expect(orderCode(() => 0)).toBe('KHS-AAAAAA');
    expect(orderCode()).toMatch(/^KHS-[A-Z2-9]{6}$/);
  });
});
