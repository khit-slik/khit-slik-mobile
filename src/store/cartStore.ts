import type { FreightStatus } from '../services/freight';
import { createContext, useContext, useMemo } from 'react';
import { create, useStore } from 'zustand';

import { YANGON_REGION_CODE } from '../features/preOrder/lib/preOrder';
import type { CreditPersona, PosOrder, PosOrderDetail, PosProduct } from '../services/pos/types';
import {
  getFinalPaidAmount,
  cashdownPaymentIsPending,
  Totals,
  addItem,
  applyWholesaleTier,
  CartError,
  CartItem,
  CartResult,
  changeQty,
  computeTotals,
  getInitialPaidAmount,
  hasNoUpfrontPayment,
  isCod,
  getTodayDateString,
  isFoc,
  isCashdownKpayModeLocked,
  isOrderPaymentFormLocked,
  OrderEditDraft,
  OriginalQuantities,
  PAYMENT_METHODS,
  PaymentMethod,
  PaymentMode,
  PaymentType,
  removeItem,
  resolvePaymentMode,
  setItemQty,
  withFreshStock,
} from '../features/pos/lib';

// Business payment modes for regular POS orders
export type PaymentOption = 'paid' | 'credit' | 'foc';
export type PaymentForm = 'cod' | 'cash_down';

// What was sold, kept after the cart is cleared for the success screen and the receipt
export interface CompletedSale {
  order: PosOrder;
  items: CartItem[];
  totals: Totals;
  tax?: number;
  paymentType: PaymentType;
  paymentMethod: PaymentMethod;
  paidAmount: number;
  customer: CreditPersona | null;
  note: string;
  orderDate: string;
  completedAt: string;
}

export interface CartState {
  items: CartItem[];
  originalQuantities: OriginalQuantities;
  extraCharge: number;
  discountAmount: number;
  legacyMarkup: number;
  inheritedTax: number;
  paymentMode: PaymentMode | null;
  paymentType: PaymentType;
  paymentMethod: PaymentMethod;
  paidAmount: number;
  creditPersonId: string;
  deliveryRegion: string;
  deliveryTownship: string;
  freightStatus: FreightStatus;
  freightAmount: number;
  deliveryFee: number;
  salesChannel: string;
  note: string;
  orderDate: string;
  isCheckoutOpen: boolean;
  // The saved order this cart is changing; null when making a new sale
  editingOrder: PosOrderDetail | null;
  lastSale: CompletedSale | null;
  // Goes up with every sale, so the product grid knows to reload stock
  saleCount: number;

  // Cart actions return the problem to show, if any
  addProduct: (product: PosProduct) => CartError | undefined;
  changeQty: (productId: string, delta: number) => CartError | undefined;
  setQty: (productId: string, qty: number) => CartError | undefined;
  applyWholesaleTier: (product: PosProduct, tierQuantity: number) => CartError | undefined;
  removeItem: (productId: string) => void;
  // Empties the cart but keeps the chosen payment options
  clearItems: () => void;
  // Newly loaded products: cart lines take their current stock (their prices stay as they are)
  refreshStock: (products: PosProduct[]) => void;
  // Fill the cart from a saved order, replacing whatever was in it
  startEdit: (draft: OrderEditDraft) => void;

  setFreightStatus: (status: FreightStatus) => void;
  setFreightAmount: (amount: number) => void;
  setExtraCharge: (amount: number) => void;
  setDiscountAmount: (amount: number) => void;
  selectPaymentMode: (mode: PaymentMode) => void;
  selectPaymentOption: (option: PaymentOption) => void;
  selectPaymentForm: (form: PaymentForm) => void;
  setPaymentMethod: (method: PaymentMethod) => void;
  setPaidAmount: (amount: number) => void;
  setCustomer: (customer: Pick<CreditPersona, '_id' | 'region' | 'township'> | null) => void;
  setDeliveryRegion: (region: string) => void;
  setDeliveryTownship: (township: string) => void;
  setDeliveryFee: (fee: number) => void;
  setSalesChannel: (channel: string) => void;
  setNote: (note: string) => void;
  setOrderDate: (date: string) => void;

  openCheckout: () => void;
  closeCheckout: () => void;
  completeSale: (order: PosOrder, customer: CreditPersona | null) => CompletedSale;
  reset: () => void;
}

type CartData = Pick<
  CartState,
  | 'items'
  | 'originalQuantities'
  | 'extraCharge'
  | 'discountAmount'
  | 'legacyMarkup'
  | 'inheritedTax'
  | 'paymentMode'
  | 'paymentType'
  | 'paymentMethod'
  | 'paidAmount'
  | 'creditPersonId'
  | 'deliveryRegion'
  | 'deliveryTownship'
  | 'freightStatus'
  | 'freightAmount'
  | 'deliveryFee'
  | 'salesChannel'
  | 'note'
  | 'orderDate'
  | 'isCheckoutOpen'
  | 'editingOrder'
>;

const initialData = (): CartData => ({
  items: [],
  originalQuantities: {},
  extraCharge: 0,
  discountAmount: 0,
  legacyMarkup: 0,
  inheritedTax: 0,
  paymentMode: null,
  paymentType: 'paid',
  paymentMethod: PAYMENT_METHODS.COD,
  paidAmount: 0,
  creditPersonId: '',
  deliveryRegion: '',
  deliveryTownship: '',
  freightStatus: null,
  freightAmount: 0,
  deliveryFee: 0,
  salesChannel: '',
  note: '',
  orderDate: getTodayDateString(),
  isCheckoutOpen: false,
  editingOrder: null,
});

const effectiveTotalsFor = (
  state: Pick<CartData, 'items' | 'extraCharge' | 'discountAmount' | 'legacyMarkup' | 'inheritedTax' | 'freightStatus' | 'freightAmount' | 'deliveryFee' | 'paymentMode' | 'paymentMethod' | 'editingOrder'>,
): Totals => {
  const isFocOrder = state.paymentMode === 'foc' || isFoc(state.paymentMethod);
  const canInherit = Boolean(state.editingOrder) && !isFocOrder;
  return computeTotals({
    items: state.items,
    extraCharge: state.extraCharge,
    discountAmount: state.discountAmount,
    legacyMarkup: canInherit ? state.legacyMarkup : 0,
    inheritedTax: canInherit ? state.inheritedTax : 0,
    deliveryFee: state.deliveryFee,
    isFoc: isFocOrder,
    freightStatus: state.freightStatus,
    freightAmount: state.freightAmount,
  });
};

const totalOf = (
  state: Pick<CartData, 'items' | 'extraCharge' | 'discountAmount' | 'legacyMarkup' | 'inheritedTax' | 'freightStatus' | 'freightAmount' | 'deliveryFee' | 'paymentMode' | 'paymentMethod' | 'editingOrder'>,
) => effectiveTotalsFor(state).total;

// Syncs paidAmount to confirmed rules:
// - COD (Option B): paidAmount = finalAmount
// - FOC: paidAmount = 0
// - Cashdown: new and awaiting-transfer sales stay unpaid
const withSyncedPaidAmount = (state: CartData): CartData => {
  const mode = state.paymentMode ?? resolvePaymentMode(state);
  if (mode === 'foc' || isFoc(state.paymentMethod)) {
    return { ...state, paidAmount: 0 };
  }
  if (mode === 'cod' || isCod(state.paymentMethod)) {
    return { ...state, paidAmount: Math.ceil(totalOf(state)) };
  }
  if (mode === 'cashdown' && cashdownPaymentIsPending(state.editingOrder)) {
    return { ...state, paidAmount: 0 };
  }
  if (mode === 'cashdown' && state.isCheckoutOpen) {
    const total = Math.ceil(totalOf(state));
    if (state.paidAmount < total) {
      return { ...state, paidAmount: total };
    }
  }
  return state;
};

export const createCartStore = () => create<CartState>((set, get) => {
  const applyCartResult = (result: CartResult) => {
    set({ items: result.items });
    // Leaving the cart empty also closes checkout, like the web POS's cart modal
    if (result.items.length === 0) set({ isCheckoutOpen: false });
    return result.error;
  };

  const update = (patch: Partial<CartData>) => {
    set(withSyncedPaidAmount({ ...get(), ...patch }));
  };

  const modeFields = (
    mode: PaymentMode,
  ): Pick<CartData, 'paymentMode' | 'paymentType' | 'paymentMethod' | 'paidAmount' | 'extraCharge' | 'discountAmount'> => {
    const state = get();
    if (mode === 'cod') {
      return {
        paymentMode: 'cod',
        paymentType: 'paid',
        paymentMethod: PAYMENT_METHODS.COD,
        paidAmount: Math.ceil(totalOf({ ...state, paymentMode: 'cod', paymentMethod: PAYMENT_METHODS.COD })),
        extraCharge: state.extraCharge,
        discountAmount: state.discountAmount,
      };
    }
    if (mode === 'cashdown') {
      return {
        paymentMode: 'cashdown',
        paymentType: 'credit',
        paymentMethod: PAYMENT_METHODS.KBZ_PAY,
        paidAmount: cashdownPaymentIsPending(state.editingOrder) ? 0 : Math.max(
          Math.ceil(totalOf({ ...state, paymentMode: 'cashdown', paymentMethod: PAYMENT_METHODS.KBZ_PAY })),
          state.paidAmount || 0,
        ),
        extraCharge: state.extraCharge,
        discountAmount: state.discountAmount,
      };
    }
    return {
      paymentMode: 'foc',
      paymentType: 'foc',
      paymentMethod: PAYMENT_METHODS.FOC,
      paidAmount: 0,
      extraCharge: 0,
      discountAmount: 0,
    };
  };

  const paymentFor = (form: PaymentForm): Pick<CartData, 'paymentMode' | 'paymentType' | 'paymentMethod' | 'paidAmount'> => {
    const fields = modeFields(form === 'cod' ? 'cod' : 'cashdown');
    return {
      paymentMode: fields.paymentMode,
      paymentType: fields.paymentType,
      paymentMethod: fields.paymentMethod,
      paidAmount: fields.paidAmount,
    };
  };

  return {
    ...initialData(),
    lastSale: null,
    saleCount: 0,

    addProduct: (product) => applyCartResult(addItem(get().items, product, get().originalQuantities)),
    changeQty: (productId, delta) =>
      applyCartResult(changeQty(get().items, productId, delta, get().originalQuantities)),
    setQty: (productId, qty) =>
      applyCartResult(setItemQty(get().items, productId, qty, get().originalQuantities)),
    applyWholesaleTier: (product, tierQuantity) =>
      applyCartResult(applyWholesaleTier(get().items, product, tierQuantity, get().originalQuantities)),
    removeItem: (productId) => {
      applyCartResult({ items: removeItem(get().items, productId) });
    },
    clearItems: () => {
      applyCartResult({ items: [] });
    },
    refreshStock: (products) => {
      const fresh = new Map(products.map((product) => [product._id, product]));
      const { items } = get();
      if (!items.some((item) => fresh.has(item.product._id))) return;
      set({
        items: items.map((item) => {
          const product = fresh.get(item.product._id);
          return product ? { ...item, product: withFreshStock(item.product, product) } : item;
        }),
      });
    },
    startEdit: (draft) => set({ ...initialData(), ...draft, editingOrder: draft.order }),

    setDiscountAmount: (amount) => {
      if (!isFoc(get().paymentMethod) && Number.isFinite(amount) && amount >= 0) update({ discountAmount: amount });
    },
    setFreightStatus: (freightStatus) => {
      if (freightStatus !== get().freightStatus) update({ freightStatus, freightAmount: 0 });
    },
    setFreightAmount: (freightAmount) => {
      if (get().freightStatus === 'prepaid' && Number.isFinite(freightAmount) && freightAmount >= 0) {
        update({ freightAmount });
      }
    },
    setExtraCharge: (amount) => {
      if (!isFoc(get().paymentMethod) && Number.isFinite(amount) && amount >= 0) update({ extraCharge: amount });
    },

    selectPaymentMode: (mode) => {
      const state = get();
      if (isOrderPaymentFormLocked(state.editingOrder)) return;
      if (isCashdownKpayModeLocked(state.editingOrder) && mode !== 'cashdown') return;
      if (mode === 'cod' && state.deliveryRegion && state.deliveryRegion !== YANGON_REGION_CODE) return;
      update(modeFields(mode));
    },
    selectPaymentOption: (option) => {
      const state = get();
      if (isOrderPaymentFormLocked(state.editingOrder)) return;
      const targetMode = option === 'foc' ? 'foc' : option === 'credit' ? 'cashdown' : 'cod';
      if (isCashdownKpayModeLocked(state.editingOrder) && targetMode !== 'cashdown') return;
      if (option === 'foc') {
        update(modeFields('foc'));
      } else if (option === 'credit') {
        update(modeFields('cashdown'));
      } else {
        update(modeFields('cod'));
      }
    },
    selectPaymentForm: (form) => {
      const state = get();
      if (isOrderPaymentFormLocked(state.editingOrder)) return;
      if (isCashdownKpayModeLocked(state.editingOrder) && form !== 'cash_down') return;
      if (form === 'cod' && state.deliveryRegion && state.deliveryRegion !== YANGON_REGION_CODE) return;
      update(paymentFor(form));
    },
    setPaymentMethod: (paymentMethod) => {
      const state = get();
      if (state.paymentMode === 'cashdown' && paymentMethod !== PAYMENT_METHODS.KBZ_PAY) return;
      if (hasNoUpfrontPayment(state.paymentMethod) || hasNoUpfrontPayment(paymentMethod)) return;
      update({ paymentMethod });
    },
    setPaidAmount: (amount) => {
      const state = get();
      if (state.paymentMode === 'cashdown' && cashdownPaymentIsPending(state.editingOrder)) return;
      if (state.paymentMode === 'cod' || state.paymentMode === 'foc' || hasNoUpfrontPayment(state.paymentMethod)) return;
      const value = Number(amount);
      set({ paidAmount: Number.isFinite(value) && value > 0 ? Math.ceil(value) : 0 });
    },
    setCustomer: (customer) => {
      const creditPersonId = customer?._id ?? '';
      // Keep a manual override or the saved order's destination when the same customer is reselected.
      const state = get();
      if (creditPersonId === state.creditPersonId) return;
      const customerDetails = {
        creditPersonId,
        deliveryRegion: customer?.region || '',
        deliveryTownship: customer?.region === YANGON_REGION_CODE ? customer?.township || '' : '',
      };
      if (!state.editingOrder) {
        if (!customer) {
          update({ ...customerDetails, paymentMode: null, paidAmount: 0 });
          return;
        }
        if (customer.region === YANGON_REGION_CODE) {
          update({ ...customerDetails, ...modeFields('cod') });
          return;
        }
        if (customer.region) {
          update({ ...customerDetails, ...modeFields('cashdown') });
          return;
        }
        // Empty customer region: allow both COD and Cashdown without silently defaulting
        update({ ...customerDetails, paymentMode: null, paidAmount: 0 });
        return;
      }
      set(customerDetails);
    },
    setDeliveryRegion: (deliveryRegion) => {
      if (deliveryRegion !== get().deliveryRegion) {
        // Decision 1: never auto-switch paymentMode when region changes outside Yangon; user must switch manually.
        set({ deliveryRegion, deliveryTownship: '' });
      }
    },
    setDeliveryTownship: (deliveryTownship) => set({ deliveryTownship }),
    setDeliveryFee: (deliveryFee) => {
      if (Number.isFinite(deliveryFee) && deliveryFee >= 0) update({ deliveryFee });
    },
    setSalesChannel: (salesChannel) => set({ salesChannel }),
    setNote: (note) => set({ note }),
    setOrderDate: (orderDate) => set({ orderDate }),

    openCheckout: () => {
      const state = get();
      if (state.items.length === 0) return;
      set({
        isCheckoutOpen: true,
        paidAmount: getInitialPaidAmount({
          paymentMode: state.paymentMode,
          paymentType: state.paymentType,
          paymentMethod: state.paymentMethod,
          paidAmount: state.paidAmount,
          total: totalOf(state),
          cashdownPaymentPending: cashdownPaymentIsPending(state.editingOrder),
        }),
      });
    },
    closeCheckout: () => set({ isCheckoutOpen: false }),

    // The order was saved: remember it and start a fresh cart
    completeSale: (order, customer) => {
      const state = get();
      const totals = effectiveTotalsFor(state);
      const mode = state.paymentMode ?? resolvePaymentMode(state) ?? 'cod';
      const isFocOrder = mode === 'foc' || isFoc(state.paymentMethod);
      const effectiveTax = Boolean(state.editingOrder) && !isFocOrder && state.inheritedTax > 0 ? state.inheritedTax : 0;
      const sale: CompletedSale = {
        order,
        items: state.items,
        // An old FOC order can still lack freight fields after a note-only edit.
        totals: state.editingOrder && isFocOrder && order.freightStatus === undefined && totals.freightStatus === null
          ? { ...totals, freightStatus: undefined }
          : totals,
        ...(effectiveTax > 0 ? { tax: effectiveTax } : {}),
        paymentType: mode === 'cashdown' ? 'credit' : mode === 'foc' ? 'foc' : 'paid',
        paymentMethod: state.paymentMethod,
        paidAmount: mode === 'cashdown' && cashdownPaymentIsPending(state.editingOrder)
          ? 0
          : getFinalPaidAmount(state.paymentMethod, state.paidAmount, totals.total, mode),
        customer,
        note: state.note,
        orderDate: state.orderDate,
        completedAt: new Date().toISOString(),
      };
      set({ ...initialData(), lastSale: sale, saleCount: state.saleCount + 1 });
      return sale;
    },

    // Empty cart and default options, with today's date (the last sale is kept)
    reset: () => set(initialData()),
  };
});

export type CartStore = ReturnType<typeof createCartStore>;

// The new-sale cart, and a separate one for editing a saved order so a sale in progress is kept
export const useCartStore = createCartStore();
export const useOrderEditCartStore = createCartStore();

// Which cart the shared POS components (product grid, cart sheet, checkout form) work on
export const CartStoreContext = createContext<CartStore>(useCartStore);

export const useCartStoreApi = () => useContext(CartStoreContext);

export const useCart = <T>(selector: (state: CartState) => T) => useStore(useCartStoreApi(), selector);

// Totals for the current cart; memoised so components don't re-render on unrelated changes
export const useCartTotals = () => {
  const items = useCart((state) => state.items);
  const freightStatus = useCart((state) => state.freightStatus);
  const freightAmount = useCart((state) => state.freightAmount);
  const extraCharge = useCart((state) => state.extraCharge);
  const discountAmount = useCart((state) => state.discountAmount);
  const legacyMarkup = useCart((state) => state.legacyMarkup);
  const inheritedTax = useCart((state) => state.inheritedTax);
  const deliveryFee = useCart((state) => state.deliveryFee);
  const paymentMode = useCart((state) => state.paymentMode);
  const paymentMethod = useCart((state) => state.paymentMethod);
  const editingOrder = useCart((state) => state.editingOrder);
  return useMemo(
    () =>
      effectiveTotalsFor({
        items,
        extraCharge,
        discountAmount,
        legacyMarkup,
        inheritedTax,
        deliveryFee,
        freightStatus,
        freightAmount,
        paymentMode,
        paymentMethod,
        editingOrder,
      }),
    [items, freightStatus, freightAmount, extraCharge, discountAmount, legacyMarkup, inheritedTax, deliveryFee, paymentMode, paymentMethod, editingOrder],
  );
};
