import type { PosProduct } from '../../../../services/pos/types';
import {
  computeTotals,
  getChangeAmount,
  getLineTotal,
  getSafeQty,
  getSortedWholesaleTiers,
  getUnitPrice,
} from '../pricing';

const product = (overrides: Partial<PosProduct> = {}): PosProduct => ({
  _id: 'p1',
  productName: 'Engine Oil',
  sellingPrice: 1000,
  availableQuantity: 100,
  ...overrides,
});

// Tiers deliberately out of order
const wholesale = product({
  wholesalePrices: [
    { quantity: 10, price: 900 },
    { quantity: 5, price: 950 },
  ],
});

describe('getUnitPrice', () => {
  it('uses the selling price below the first tier', () => {
    expect(getUnitPrice(wholesale, 1)).toBe(1000);
    expect(getUnitPrice(wholesale, 4)).toBe(1000);
  });

  it('uses the highest tier the quantity reaches', () => {
    expect(getUnitPrice(wholesale, 5)).toBe(950);
    expect(getUnitPrice(wholesale, 9)).toBe(950);
    expect(getUnitPrice(wholesale, 10)).toBe(900);
    expect(getUnitPrice(wholesale, 100)).toBe(900);
  });

  it('defaults to quantity 1', () => {
    expect(getUnitPrice(wholesale)).toBe(1000);
  });

  it('handles products without tiers or price', () => {
    expect(getUnitPrice(product(), 50)).toBe(1000);
    expect(getUnitPrice(product({ sellingPrice: undefined as unknown as number }), 1)).toBe(0);
  });
});

describe('getSortedWholesaleTiers', () => {
  it('sorts by quantity without changing the product', () => {
    expect(getSortedWholesaleTiers(wholesale).map((t) => t.quantity)).toEqual([5, 10]);
    expect(wholesale.wholesalePrices?.map((t) => t.quantity)).toEqual([10, 5]);
  });
});

describe('getSafeQty', () => {
  it('floors positive numbers and zeroes everything else', () => {
    expect(getSafeQty(2.7)).toBe(2);
    expect(getSafeQty(3)).toBe(3);
    expect(getSafeQty(0)).toBe(0);
    expect(getSafeQty(-1)).toBe(0);
    expect(getSafeQty(NaN)).toBe(0);
    expect(getSafeQty(Infinity)).toBe(0);
  });
});

describe('getLineTotal', () => {
  it('prices the whole line at the tier for its quantity', () => {
    expect(getLineTotal({ product: wholesale, qty: 6 })).toBe(5700);
  });

  it('is 0 for an invalid quantity', () => {
    expect(getLineTotal({ product: wholesale, qty: 0 })).toBe(0);
  });
});

describe('computeTotals', () => {
  // 2 x 1000 + 3 x 333 = 2999
  const items = [
    { product: product(), qty: 2 },
    { product: product({ _id: 'p2', sellingPrice: 333 }), qty: 3 },
  ];

  it('normal price: total is the subtotal', () => {
    expect(computeTotals({ items, discountAmount: 0 })).toEqual({
      itemCount: 5,
      subtotal: 2999,
      discountAmount: 0,
      extraCharge: 0,
      freightStatus: null,
      freightAmount: 0,
      markupAmount: 0,
      deliveryFee: 0,
      total: 2999,
    });
  });

  it('subtracts the exact MMK amount', () => {
    const totals = computeTotals({ items, discountAmount: 300 });
    expect(totals.total).toBe(2699);
    expect(totals.discountAmount).toBe(300);
  });

  it('a discount equal to subtotal makes it free', () => {
    const totals = computeTotals({ items, discountAmount: 2999 });
    expect(totals.total).toBe(0);
    expect(totals.discountAmount).toBe(2999);
  });

  it('adds delivery, read-only legacyMarkup, and inheritedTax after the goods discount', () => {
    expect(
      computeTotals({ items, discountAmount: 300, deliveryFee: 400 }),
    ).toMatchObject({
      discountAmount: 300,
      extraCharge: 0,
      freightStatus: null,
      freightAmount: 0,
      markupAmount: 0,
      deliveryFee: 400,
      total: 3099,
    });
    expect(
      computeTotals({
        items,
        discountAmount: 0,
        legacyMarkup: 500,
        inheritedTax: 200,
        deliveryFee: 400,
      }),
    ).toMatchObject({
      markupAmount: 500,
      deliveryFee: 400,
      total: 4099,
    });
  });

  it('keeps flat charges fixed as quantities change', () => {
    const buy = (qty: number) => computeTotals({ items: [{ ...items[0], qty }], discountAmount: 100, extraCharge: 250 });
    for (const qty of [1, 3, 8]) expect(buy(qty).total).toBe(buy(qty).subtotal + 150);
  });

  it('an empty cart totals 0', () => {
    expect(computeTotals({ items: [], discountAmount: 0 })).toEqual({
      itemCount: 0,
      subtotal: 0,
      discountAmount: 0,
      extraCharge: 0,
      freightStatus: null,
      freightAmount: 0,
      markupAmount: 0,
      deliveryFee: 0,
      total: 0,
    });
  });
});

describe('getChangeAmount', () => {
  it('never goes negative', () => {
    expect(getChangeAmount(5000, 4200)).toBe(800);
    expect(getChangeAmount(4000, 4200)).toBe(0);
  });
});
