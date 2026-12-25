import { BluetoothEscposPrinter } from 'react-native-bluetooth-escpos-printer';
import RNFS from 'react-native-fs';

import { fromWebVoucher } from '../../features/pos/lib/receipt';
import { usePrinterStore } from '../../store/printerStore';
import { printerService } from '../printerService';
import { formatReceiptSequence, receiptCaptureService, type ReceiptData } from '../receiptCaptureService';

jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/mock-docs',
  exists: jest.fn(),
  readFile: jest.fn(),
  writeFile: jest.fn(),
}));

jest.mock('react-native-bluetooth-escpos-printer', () => ({
  BluetoothManager: {
    isBluetoothEnabled: jest.fn(),
    enableBluetooth: jest.fn(),
    connect: jest.fn(),
    scanDevices: jest.fn(),
  },
  BluetoothEscposPrinter: {
    printerInit: jest.fn(() => Promise.resolve()),
    printerAlign: jest.fn(() => Promise.resolve()),
    printText: jest.fn(() => Promise.resolve()),
    printColumn: jest.fn(() => Promise.resolve()),
    printAndFeed: jest.fn(() => Promise.resolve()),
    setWidth: jest.fn(),
    printPic: jest.fn(),
  },
}));

const sampleReceipt: ReceiptData = {
  invoiceNo: 'INV/2026/0042',
  date: '28/11/2026 07:58',
  items: [{ name: 'Silk Fabric', quantity: 2, price: 12000, subTotal: 24000 }],
  subtotal: 24000,
  discount: 2000,
  netTotal: 22000,
  paymentType: 'Cash',
  paidAmount: 25000,
  changeAmount: 3000,
  dueAmount: 0,
};

describe('printerService payment details toggle & header', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePrinterStore.setState({
      paperWidth: 80,
      printMode: 'image',
      autoPrint: false,
      showPaymentDetails: true,
    });
  });

  it('defaults showPaymentDetails to true and persists saved changes', async () => {
    (RNFS.exists as jest.Mock).mockResolvedValue(true);
    (RNFS.readFile as jest.Mock).mockResolvedValue(JSON.stringify({ paperWidth: 58 }));

    await printerService.loadSavedConfig();
    expect(usePrinterStore.getState().showPaymentDetails).toBe(true);

    usePrinterStore.getState().setShowPaymentDetails(false);
    await printerService.savePreferences();

    expect(RNFS.writeFile).toHaveBeenCalledWith(
      '/mock-docs/printer_config.json',
      expect.stringContaining('"showPaymentDetails":false'),
      'utf8',
    );

    (RNFS.readFile as jest.Mock).mockResolvedValue(
      JSON.stringify({ paperWidth: 58, showPaymentDetails: false }),
    );
    await printerService.loadSavedConfig();
    expect(usePrinterStore.getState().showPaymentDetails).toBe(false);
  });

  it('prints ITEM/PRICE/QTY/AMOUNT header and hides payment rows & divider when OFF', async () => {
    await printerService.printTextReceipt({ ...sampleReceipt, showPaymentDetails: true }, 58);

    const onColumns = (BluetoothEscposPrinter.printColumn as jest.Mock).mock.calls.map(
      (call) => call[2],
    );
    expect(onColumns).toContainEqual(['ITEM', 'PRICE', 'QTY', 'AMOUNT']);
    expect(onColumns.some((row: string[]) => row[0] === 'Payment:')).toBe(true);
    expect(onColumns.some((row: string[]) => row[0] === 'Paid:')).toBe(true);
    expect(onColumns.some((row: string[]) => row[0] === 'Change:')).toBe(true);
    const onTextCalls = (BluetoothEscposPrinter.printText as jest.Mock).mock.calls.map(
      (call) => call[0],
    );
    const onSeparators = onTextCalls.filter((t: string) => t.startsWith('---')).length;

    jest.clearAllMocks();
    await printerService.printTextReceipt({ ...sampleReceipt, showPaymentDetails: false }, 58);

    const offColumns = (BluetoothEscposPrinter.printColumn as jest.Mock).mock.calls.map(
      (call) => call[2],
    );
    expect(offColumns).toContainEqual(['ITEM', 'PRICE', 'QTY', 'AMOUNT']);
    expect(offColumns.some((row: string[]) => row[0] === 'Payment:')).toBe(false);
    expect(offColumns.some((row: string[]) => row[0] === 'Paid:')).toBe(false);
    expect(offColumns.some((row: string[]) => row[0] === 'Change:')).toBe(false);
    expect(offColumns.some((row: string[]) => row[0] === 'Balance due:')).toBe(false);
    expect(offColumns.some((row: string[]) => row[0] === 'TOTAL:')).toBe(true);
    const offTextCalls = (BluetoothEscposPrinter.printText as jest.Mock).mock.calls.map(
      (call) => call[0],
    );
    const offSeparators = offTextCalls.filter((t: string) => t.startsWith('---')).length;
    expect(offSeparators).toBe(onSeparators - 1);
  });

  it('prints an order detail delivery fee separately from markup', async () => {
    const receipt = fromWebVoucher({
      invoiceNumber: 'INV/2026/0043',
      date: '01/12/2026 06:59',
      items: [{ name: 'Trial Kit', qty: 1, price: 20000 }],
      subtotal: 20000,
      deliveryFee: 2000,
      total: 22000,
    });
    await printerService.printTextReceipt(receipt, 58);
    const columns = (BluetoothEscposPrinter.printColumn as jest.Mock).mock.calls.map((call) => call[2]);
    expect(columns).toContainEqual(['Delivery fee:', '+2,000']);
    expect(columns).toContainEqual(['TOTAL:', '22,000']);
    expect(columns.some((row: string[]) => row[0] === 'Mark Up:')).toBe(false);
  });

  it('uses the gate delivery label on out-of-Yangon text receipts', async () => {
    await printerService.printTextReceipt({
      ...sampleReceipt, deliveryRegion: 'bago', deliveryFee: 3000, netTotal: 25000,
    }, 58);
    const rows = (BluetoothEscposPrinter.printColumn as jest.Mock).mock.calls.map(call => call[2]);
    expect(rows).toContainEqual(['Gate delivery fee:', '+3,000']);
    expect(rows).toContainEqual(['TOTAL:', '25,000']);
  });

  it.each([58, 80] as const)('prints only a selected channel in %s mm text mode', async (width) => {
    await printerService.printTextReceipt(sampleReceipt, width);
    expect(BluetoothEscposPrinter.printText).not.toHaveBeenCalledWith(expect.stringContaining('Channel:'), {});
    await printerService.printTextReceipt({ ...sampleReceipt, salesChannel: 'Facebook', showPaymentDetails: false }, width);
    expect(BluetoothEscposPrinter.printText).toHaveBeenCalledWith('Channel: Facebook\n', {});
  });

  it.each([58, 80] as const)('prints the stored number and two signature lines in %s mm text mode', async (width) => {
    await printerService.printTextReceipt({
      ...sampleReceipt,
      receiptOrderSequence: 1,
      deli: { category: 'cod', batchNo: 3, number: 'D261226 - 010' },
      cashierName: 'tester',
      showOrderSignatures: true,
    }, width);
    const column = width === 80 ? 23 : 16;
    expect(BluetoothEscposPrinter.printText).toHaveBeenCalledWith('D261226 - 010\n', {});
    expect(BluetoothEscposPrinter.printText).toHaveBeenCalledWith('COD | Batch 3\n', {});
    expect(BluetoothEscposPrinter.printText).toHaveBeenCalledWith('Voucher opened by: tester\n', {});
    expect(BluetoothEscposPrinter.printAndFeed).toHaveBeenNthCalledWith(1, 120);
    expect(BluetoothEscposPrinter.printColumn).toHaveBeenCalledWith(
      [column, column], [1, 1], ['____________', '____________'], {},
    );
    expect(BluetoothEscposPrinter.printColumn).toHaveBeenCalledWith(
      [column, column], [1, 1], ['Packed by', 'Printed by'], {},
    );
    expect(BluetoothEscposPrinter.printAndFeed).toHaveBeenLastCalledWith(150);
  });

  it.each([58, 80] as const)('captures the same receipt data in %s mm image mode', async (width) => {
    const capture = jest.spyOn(receiptCaptureService, 'capture').mockResolvedValue('sample-image');
    const receipt = { ...sampleReceipt, salesChannel: 'ဆိုင် ၂', receiptOrderSequence: 10000, showOrderSignatures: true };
    try {
      await printerService.printImageReceipt(receipt, width);
      expect(capture).toHaveBeenCalledWith(receipt, width);
      expect(BluetoothEscposPrinter.printPic).toHaveBeenCalledWith('sample-image', {
        width: width === 80 ? 576 : 384, left: 0,
      });
      expect(formatReceiptSequence(receipt)).toBeUndefined();
      expect(formatReceiptSequence({ ...receipt, deli: { category: 'cod', number: 'D261226 - 1000', batchNo: 5 } })).toBe('D261226 - 1000');
      expect(formatReceiptSequence(sampleReceipt)).toBeUndefined();
    } finally {
      capture.mockRestore();
    }
  });
});

it.each([58, 80] as const)('prints FOC shipping outside payment details on %i mm paper', async (width) => {
  jest.clearAllMocks();
  await printerService.printTextReceipt({
    ...sampleReceipt, isFoc: true, paymentType: 'အခမဲ့ (FOC)', paidAmount: 0, changeAmount: 0,
    discount: 0, deliveryFee: 3000, freightStatus: 'prepaid', freightAmount: 4000,
    netTotal: 27000, showPaymentDetails: false,
  }, width);
  const rows = (BluetoothEscposPrinter.printColumn as jest.Mock).mock.calls.map(call => call[2]);
  expect(rows).toContainEqual(['Freight (prepaid):', '4,000']);
  expect(rows).toContainEqual(['Delivery + freight:', '7,000']);
  expect(rows).toContainEqual(['Item value (FOC):', '24,000']);
  expect(rows.some(([label]) => label === 'Paid:' || label === 'Balance due:')).toBe(false);
});
