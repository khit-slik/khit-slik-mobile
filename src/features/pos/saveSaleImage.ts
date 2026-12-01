import { receiptCaptureService } from '../../services/receiptCaptureService';
import { saveReceiptPng } from '../../services/saveReceiptPng';
import type { CompletedSale } from '../../store/cartStore';
import { usePrinterStore } from '../../store/printerStore';
import { getSaleReceipt } from './printSale';

export const saveSaleImage = async (sale: CompletedSale) => {
  const receipt = {
    ...(await getSaleReceipt(sale)),
    showPaymentDetails: usePrinterStore.getState().showPaymentDetails,
  };
  const png = await receiptCaptureService.capture(receipt, 80);
  const invoiceNumber = receipt.invoiceNo.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-');
  await saveReceiptPng(png, `Receipt-${invoiceNumber}.png`);
};
