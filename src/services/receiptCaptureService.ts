import type { Freight } from './freight';
export interface ReceiptItem {
  name: string;
  code?: string;
  quantity: number;
  price: number;
  subTotal: number;
}

export interface ReceiptData extends Freight {
  isFoc?: boolean;
  invoiceNo: string;
  salesChannel?: string;
  date: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  paymentType?: string;
  items: ReceiptItem[];
  subtotal: number;
  discount?: number;
  extraCharge?: number;
  markup?: number;
  serviceCharge?: number;
  deliveryRegion?: string | null;
  deliveryFee?: number;
  tax?: number;
  netTotal: number;
  paidAmount?: number;
  dueAmount?: number;
  changeAmount?: number;
  cashierName?: string;
  note?: string;
  deli?: import('./pos/types').DeliNumber;
  receiptOrderSequence?: number;
  showOrderSignatures?: boolean;
  // The previous footer number on pre-order receipts.
  sequenceNumber?: number;
  logoUrl?: string;
  shopName?: string;
  shopAddress?: string;
  shopPhone?: string;
  footerMessage?: string;
  showPaymentDetails?: boolean;
}

export const formatDeliCaption = (receipt: ReceiptData, textMode = false) => {
  const { deli } = receipt;
  if (!deli || receipt.isFoc || !receipt.showOrderSignatures) return undefined;
  return `${deli.category === 'cod' ? 'COD' : 'Cashdown'} | ${textMode ? 'Batch' : 'အကြိမ်'} ${deli.batchNo}`;
};

export const formatReceiptSequence = ({ deli, isFoc, showOrderSignatures, sequenceNumber }: ReceiptData) => {
  if (showOrderSignatures) return isFoc ? undefined : deli?.number;
  if (sequenceNumber != null) return `#${String(sequenceNumber).padStart(4, '0')}`;
  return undefined;
};

type CaptureCallback = (receipt: ReceiptData, paperWidth: 58 | 80) => Promise<string>;

let globalCaptureFn: CaptureCallback | null = null;
let captureQueue: Promise<any> = Promise.resolve();

export const receiptCaptureService = {
  registerCapturer(fn: CaptureCallback) {
    globalCaptureFn = fn;
  },

  unregisterCapturer() {
    globalCaptureFn = null;
  },

  async capture(receipt: ReceiptData, paperWidth: 58 | 80): Promise<string> {
    if (!globalCaptureFn) {
      throw new Error('Receipt capture component is not mounted');
    }
    const fn = globalCaptureFn;
    const runWithTimeout = async () => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        return await Promise.race([
          fn(receipt, paperWidth),
          new Promise<string>((_, reject) => {
            timer = setTimeout(() => {
              reject(new Error('Receipt capture timed out after 8000ms'));
            }, 8000);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };
    const nextTask = captureQueue.then(runWithTimeout, runWithTimeout);
    captureQueue = nextTask.catch(() => {});
    return await nextTask;
  },

  isAvailable(): boolean {
    return !!globalCaptureFn;
  },
};
