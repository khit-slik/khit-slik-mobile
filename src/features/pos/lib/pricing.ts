import { Freight, readFreight } from '../../../services/freight';
import type { PosProduct, WholesalePrice } from '../../../services/pos/types';

export interface CartItem {
  product: PosProduct;
  qty: number;
}

export interface Totals extends Freight {
  itemCount: number;
  subtotal: number;
  discountAmount: number;
  extraCharge: number;
  markupAmount: number;
  deliveryFee: number;
  total: number;
}

// Whole, positive quantity; anything else counts as 0
export const getSafeQty = (qty: number) => (Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 0);

export const getSortedWholesaleTiers = (product: PosProduct): WholesalePrice[] =>
  (product.wholesalePrices || []).slice().sort((a, b) => a.quantity - b.quantity);

// Selling price, or the price of the highest wholesale tier the quantity reaches
export const getUnitPrice = (product: PosProduct, qty = 1) => {
  const basePrice = product.sellingPrice || 0;
  const eligibleTier = getSortedWholesaleTiers(product)
    .filter((tier) => qty >= tier.quantity)
    .pop();
  return eligibleTier?.price ?? basePrice;
};

export const getLineTotal = (item: CartItem) => {
  const qty = getSafeQty(item.qty);
  return getUnitPrice(item.product, qty || 1) * qty;
};

export const computeTotals = ({
  items,
  discountAmount = 0,
  extraCharge = 0,
  legacyMarkup = 0,
  inheritedTax = 0,
  deliveryFee = 0,
  isFoc = false,
  freightStatus,
  freightAmount,
}: Freight & {
  isFoc?: boolean;
  items: CartItem[];
  discountAmount?: number;
  extraCharge?: number;
  legacyMarkup?: number;
  inheritedTax?: number;
  deliveryFee?: number;
}): Totals => {
  const itemCount = items.reduce((sum, item) => sum + getSafeQty(item.qty), 0);
  const subtotal = items.reduce((sum, item) => sum + getLineTotal(item), 0);
  const markup = Math.max(0, legacyMarkup);
  const freight = readFreight({ freightStatus, freightAmount });
  const tax = inheritedTax > 0 ? Number(inheritedTax) || 0 : 0;
  return {
    itemCount,
    subtotal,
    discountAmount,
    extraCharge,
    markupAmount: markup,
    deliveryFee,
    ...freight,
    total: subtotal - discountAmount + extraCharge + markup + tax + deliveryFee + (isFoc ? 0 : freight.freightAmount),
  };
};

export const getChangeAmount = (paidAmount: number, total: number) => Math.max(0, paidAmount - total);
