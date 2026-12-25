import { printerService } from '../../services/printerService';
import { useAuthStore } from '../../store/authStore';
import type { CompletedSale } from '../../store/cartStore';
import { useShopStore } from '../../store/shopStore';
import { fetchOrderById } from '../../services/pos/posApi';
import { fromWebVoucher, resolveBranding, toReceiptData } from './lib';

export const getSaleReceipt = async (sale: CompletedSale) => {
  const shop = useShopStore.getState();
  if (!shop.settings) await shop.loadSettings();

  const { settings, receiptSlot } = useShopStore.getState();
  const options = {
    branding: resolveBranding(settings, receiptSlot),
    cashierName: useAuthStore.getState().userName ?? undefined,
  };
  // The success screen can stay open while someone else packs part of the sale.
  const result = await fetchOrderById(sale.order._id);
  const order = result.data;
  if (!result.success || !order || order.orderStatus === 'cancelled') {
    throw new Error('အော်ဒါကို ပြန်စစ်ပြီး ထပ်ထုတ်ပါ။');
  }
  if (!order.deli) return toReceiptData({ ...sale, order }, options);

  return fromWebVoucher({
    invoiceNumber: order.orderNumber, date: order.createdAt || sale.completedAt,
    deli: order.deli, salesChannel: order.salesChannel, isRegularOrder: true,
    items: order.ordersProducts.map(line => {
      const product = typeof line.inventoryId === 'object' ? line.inventoryId : null;
      return { name: product?.productName || '-', code: product?.productCode, qty: line.quantity, price: line.unitPrice || 0 };
    }),
    subtotal: order.subTotal || 0, total: order.finalAmount || 0,
    discountAmount: order.discount, extraCharge: order.extraCharge, tax: order.tax,
    deliveryRegion: order.deliveryRegion, deliveryFee: order.deliveryFee,
    freightStatus: order.freightStatus, freightAmount: order.freightAmount,
    paidAmount: order.paidAmount, note: order.note,
    customerName: order.customerName || sale.customer?.name,
    customerPhone: order.customerPhone || sale.customer?.phone,
    customerAddress: order.customerAddress || sale.customer?.address,
  }, { ...options, paymentType: order.paymentType, paymentMethod: order.paymentMethod });
};

export const printSale = async (sale: CompletedSale) => {
  await printerService.printReceipt(await getSaleReceipt(sale));
};
