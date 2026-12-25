import { focShipping } from './freight';
import { isOutsideYangon } from './deliveryRegion';
import { AppState, DeviceEventEmitter, Platform, PermissionsAndroid, NativeModules } from 'react-native';
import RNFS from 'react-native-fs';
import { BluetoothManager, BluetoothEscposPrinter } from 'react-native-bluetooth-escpos-printer';
import {
  THERMAL_SHOP_CONTACT_LINES,
  THERMAL_SHOP_TITLE,
  THERMAL_TRANSFER_ACCOUNTS,
  THERMAL_TRANSFER_FALLBACK_TITLE,
  THERMAL_TRANSFER_FALLBACK_WARNING,
  THERMAL_TRANSFER_KPAY_LINES,
} from '../features/pos/lib/thermalReceiptNotice';
import { usePrinterStore, BluetoothDevice, PrintMode, samePrinter } from '../store/printerStore';
import { formatDeliCaption, formatReceiptSequence, receiptCaptureService, type ReceiptData } from './receiptCaptureService';

const CONFIG_FILE_PATH = `${RNFS.DocumentDirectoryPath}/printer_config.json`;

// Discovery waits for Android's DISCOVERY_FINISHED, which can take long or never come
const SCAN_TIMEOUT_MS = 12000;

const ALIGN = { LEFT: 0, CENTER: 1, RIGHT: 2 };

interface StoredPrinterConfig {
  // Missing when only preferences were saved, before any printer was connected
  address?: string;
  name?: string;
  paperWidth: 58 | 80;
  printMode?: PrintMode;
  autoPrint?: boolean;
  showPaymentDetails?: boolean;
}

export interface ScanResult {
  paired: BluetoothDevice[];
  found: BluetoothDevice[];
  // False when Android refused to search (Location off or no location permission); paired devices still come back
  discoveryStarted: boolean;
}

const readConfigFile = async (): Promise<Partial<StoredPrinterConfig>> => {
  try {
    if (!(await RNFS.exists(CONFIG_FILE_PATH))) return {};
    return JSON.parse(await RNFS.readFile(CONFIG_FILE_PATH, 'utf8'));
  } catch {
    return {};
  }
};

// Merges into the saved file so device and preferences don't overwrite each other
let configQueue: Promise<void> = Promise.resolve();
const writeConfigFile = (patch: Partial<StoredPrinterConfig>) => {
  const write = configQueue.then(async () => {
    const current = await readConfigFile();
    await RNFS.writeFile(CONFIG_FILE_PATH, JSON.stringify({ ...current, ...patch }), 'utf8');
  });
  configQueue = write.catch(() => {});
  return write;
};

// Devices arrive as JSON strings or objects, from method results and discovery events alike
export const toDevice = (raw: unknown): BluetoothDevice | null => {
  try {
    const d = typeof raw === 'string' ? JSON.parse(raw) : (raw as { name?: string; address?: string });
    return d?.address ? { name: d.name || 'Unknown Device', address: d.address } : null;
  } catch {
    return null;
  }
};

export const toDevices = (list: unknown): BluetoothDevice[] => {
  let items = list;
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items);
    } catch {
      return [];
    }
  }
  return (Array.isArray(items) ? items : []).map(toDevice).filter((d): d is BluetoothDevice => !!d);
};

const errorText = (err: unknown) => String((err as Error)?.message ?? err ?? '').toUpperCase();

// The printer socket is gone (printer off, out of range, or slept); reconnecting usually fixes it
const isConnectionLost = (err: unknown) => {
  const text = errorText(err);
  return text.includes('COMMAND_NOT_SEND') || text.includes('NOT_CONNECTED');
};

// Android has one pending connect promise. Startup, printing and both UIs share it.
let attempt: Promise<boolean> | null = null;
let generation = 0;
let restoring: Promise<void> | null = null;

export const printerService = {
  // The native module only exists in an Android dev/production build, never in Expo Go
  isAvailable(): boolean {
    return Platform.OS === 'android' && !!NativeModules.BluetoothManager && !!NativeModules.BluetoothEscposPrinter;
  },

  // Android 12+ asks only for Bluetooth (scanning is declared neverForLocation in the manifest);
  // older versions need location to discover printers
  async requestBluetoothPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return true;

    try {
      const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : parseInt(Platform.Version, 10);
      const { PERMISSIONS, RESULTS } = PermissionsAndroid;

      if (apiLevel >= 31) {
        const statuses = await PermissionsAndroid.requestMultiple([
          PERMISSIONS.BLUETOOTH_SCAN,
          PERMISSIONS.BLUETOOTH_CONNECT,
        ]);
        return (
          statuses[PERMISSIONS.BLUETOOTH_SCAN] === RESULTS.GRANTED &&
          statuses[PERMISSIONS.BLUETOOTH_CONNECT] === RESULTS.GRANTED
        );
      }

      const statuses = await PermissionsAndroid.requestMultiple([
        PERMISSIONS.ACCESS_FINE_LOCATION,
        PERMISSIONS.ACCESS_COARSE_LOCATION,
      ]);
      return (
        statuses[PERMISSIONS.ACCESS_FINE_LOCATION] === RESULTS.GRANTED ||
        statuses[PERMISSIONS.ACCESS_COARSE_LOCATION] === RESULTS.GRANTED
      );
    } catch (err) {
      console.warn('Bluetooth permission request failed:', err);
      return false;
    }
  },

  // Restores the saved preferences into the store; the saved printer comes back without connecting
  async loadSavedConfig(): Promise<Partial<StoredPrinterConfig>> {
    const version = generation;
    const config = await readConfigFile();
    if (version !== generation) return config;
    if (config.address) {
      usePrinterStore.setState({ savedPrinter: { address: config.address, name: config.name || 'Printer' } });
    }
    const store = usePrinterStore.getState();
    if (config.paperWidth) store.setPaperWidth(config.paperWidth);
    if (config.printMode) store.setPrintMode(config.printMode);
    if (typeof config.autoPrint === 'boolean') store.setAutoPrint(config.autoPrint);
    if (typeof config.showPaymentDetails === 'boolean') {
      store.setShowPaymentDetails(config.showPaymentDetails);
    }
    return config;
  },

  async saveConfig(device: BluetoothDevice): Promise<void> {
    try {
      await writeConfigFile({ address: device.address, name: device.name });
    } catch (err) {
      console.warn('Failed to save printer config:', err);
    }
  },

  // Paper width, print mode, auto-print, and receipt display toggles, kept whether or not a printer is connected
  async savePreferences(): Promise<void> {
    const { paperWidth, printMode, autoPrint, showPaymentDetails } = usePrinterStore.getState();
    try {
      await writeConfigFile({ paperWidth, printMode, autoPrint, showPaymentDetails });
    } catch (err) {
      console.warn('Failed to save printer preferences:', err);
    }
  },

  // Devices already paired in Android settings, straight away and without a search
  async getPairedDevices(): Promise<BluetoothDevice[]> {
    if (!this.isAvailable()) return [];
    try {
      if (!(await BluetoothManager.isBluetoothEnabled())) return [];
      const paired = toDevices(await BluetoothManager.enableBluetooth());
      usePrinterStore.getState().setPairedDevices(paired);
      return paired;
    } catch (err) {
      console.warn('Failed to read paired devices:', err);
      return [];
    }
  },

  async scanDevices(): Promise<ScanResult> {
    if (!this.isAvailable()) {
      throw new Error('Bluetooth printing needs the Android app build (not available here).');
    }
    if (!(await this.requestBluetoothPermissions())) {
      throw new Error('Bluetooth ခွင့်ပြုချက် (Nearby devices) ကို Allow ပေးပါ။');
    }

    const store = usePrinterStore.getState();
    store.setIsScanning(true);
    store.setFoundDevices([]);
    let timer: ReturnType<typeof setTimeout> | null = null;

    try {
      if (!(await BluetoothManager.isBluetoothEnabled())) {
        // Shows Android's "turn on Bluetooth" prompt
        await BluetoothManager.enableBluetooth();
      }

      const initialPaired = await this.getPairedDevices();

      const scan = BluetoothManager.scanDevices().then((raw) => {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return {
          paired: toDevices(parsed?.paired),
          found: toDevices(parsed?.found),
          discoveryStarted: true,
        };
      });
      const timeout = new Promise<ScanResult>((resolve) => {
        timer = setTimeout(
          () => resolve({ paired: initialPaired, found: usePrinterStore.getState().foundDevices, discoveryStarted: true }),
          SCAN_TIMEOUT_MS,
        );
      });

      let result: ScanResult;
      try {
        result = await Promise.race([scan, timeout]);
      } catch (err) {
        // NOT_STARTED and friends: discovery was refused, but paired printers still work
        console.warn('Bluetooth discovery failed:', err);
        result = { paired: initialPaired, found: [], discoveryStarted: false };
      }

      const paired = result.paired.length > 0 ? result.paired : initialPaired;
      store.setPairedDevices(paired);
      // Keep devices that arrived through live discovery events as well
      const found = [...usePrinterStore.getState().foundDevices];
      for (const device of result.found) {
        if (!found.some((d) => d.address === device.address)) found.push(device);
      }
      store.setFoundDevices(found.filter((d) => !paired.some((p) => p.address === d.address)));
      return { paired, found, discoveryStarted: result.discoveryStarted };
    } finally {
      if (timer) clearTimeout(timer);
      store.setIsScanning(false);
    }
  },

  // Subscribe before restore so a loss immediately after the handshake isn't missed.
  startMonitoring(): () => void {
    let active = true;
    const available = this.isAvailable();
    const loss = available && DeviceEventEmitter.addListener(
      BluetoothManager.EVENT_CONNECTION_LOST || 'EVENT_CONNECTION_LOST',
      (event?: { address?: string }) => {
        if (event?.address) usePrinterStore.getState().markLost(event.address);
        else void this.checkConnection();
      },
    );
    const app = available && AppState.addEventListener('change', (state) => {
      if (state === 'active') void this.checkConnection();
    });

    const restore = async () => {
      await this.loadSavedConfig();
      if (!active || !available) return;
      const { savedPrinter, connectedPrinter, loss } = usePrinterStore.getState();
      if (connectedPrinter) await this.checkConnection();
      else if (savedPrinter && !loss && !attempt) await this.connect(savedPrinter);
    };
    const startup = restore().catch(() => {
      // A saved address is not evidence of a live connection. Leave it available in Settings.
    });
    restoring = startup;
    void startup.then(() => {
      if (restoring === startup) restoring = null;
    });
    return () => {
      active = false;
      if (restoring === startup) restoring = null;
      if (loss) loss.remove();
      if (app) app.remove();
    };
  },

  async checkConnection(): Promise<boolean> {
    const { connectedPrinter } = usePrinterStore.getState();
    if (!connectedPrinter) return false;
    const version = generation;
    let address: string | null;
    try {
      address = await BluetoothManager.getConnectedAddress();
    } catch {
      // An unavailable bridge is not a confirmed socket loss.
      return false;
    }
    const state = usePrinterStore.getState();
    if (version !== generation || state.connectedPrinter !== connectedPrinter) return false;
    if (samePrinter(address ?? undefined, connectedPrinter.address)) return true;
    state.markLost(connectedPrinter.address);
    return false;
  },

  connect(device: BluetoothDevice): Promise<boolean> {
    if (!this.isAvailable()) return Promise.reject(new Error('Bluetooth printing needs the Android app build.'));
    if (attempt) {
      return samePrinter(usePrinterStore.getState().connectingPrinter?.address, device.address)
        ? attempt
        : Promise.reject(new Error('Printer connection already in progress'));
    }
    const version = ++generation;
    usePrinterStore.setState({ connectingPrinter: device });

    const open = async () => {
      if (!(await this.requestBluetoothPermissions())) {
        throw new Error('Bluetooth ခွင့်ပြုချက် (Nearby devices) ကို Allow ပေးပါ။');
      }
      if (version !== generation) return false;

      // The next native connect intentionally replaces the previous socket.
      usePrinterStore.setState({ connectedPrinter: null });
      await BluetoothManager.connect(device.address);
      if (version !== generation) return false;
      // Confirm that the reader is still alive before clearing a previously dismissed loss.
      const address = await BluetoothManager.getConnectedAddress();
      if (version !== generation) return false;
      if (!samePrinter(address ?? undefined, device.address)) throw new Error('NOT_CONNECTED');

      usePrinterStore.setState({ connectedPrinter: device, savedPrinter: device, loss: null });
      await this.saveConfig(device);
      return version === generation && usePrinterStore.getState().connectedPrinter === device;
    };
    attempt = open().finally(() => {
      if (version !== generation) return;
      attempt = null;
      usePrinterStore.setState({ connectingPrinter: null });
    });
    return attempt;
  },

  async disconnect(): Promise<void> {
    // Forget only on explicit removal, never from a loss callback or failed reconnect.
    ++generation;
    attempt = null;
    usePrinterStore.setState({
      savedPrinter: null, connectedPrinter: null, connectingPrinter: null, loss: null,
    });
    const close = this.isAvailable() ? BluetoothManager.disconnect() : Promise.resolve();
    await Promise.all([close, writeConfigFile({ address: undefined, name: undefined })]);
  },

  async ensureConnected(): Promise<boolean> {
    if (!this.isAvailable()) return false;
    try {
      if (attempt) return await attempt;
      if (restoring) {
        await restoring;
        return !!usePrinterStore.getState().connectedPrinter;
      }
      if (await this.checkConnection()) return true;
      const { savedPrinter } = usePrinterStore.getState();
      if (!savedPrinter) return false;
      return await this.connect(savedPrinter);
    } catch {
      return false;
    }
  },

  async printReceipt(receipt: ReceiptData, paperWidth?: 58 | 80): Promise<void> {
    if (!this.isAvailable()) {
      throw new Error('Bluetooth printing needs the Android app build (not available here).');
    }
    const { paperWidth: savedWidth, printMode, showPaymentDetails } = usePrinterStore.getState();
    const width = paperWidth || savedWidth;
    const resolvedReceipt: ReceiptData = {
      ...receipt,
      showPaymentDetails: receipt.showPaymentDetails ?? showPaymentDetails,
    };

    if (!(await this.ensureConnected())) {
      throw new Error('Printer is not connected. Please connect via printer settings.');
    }

    if (printMode === 'text') {
      await this.printTextReceipt(resolvedReceipt, width);
      return;
    }

    try {
      await this.printImageReceipt(resolvedReceipt, width);
    } catch (err) {
      if (!isConnectionLost(err) || !(await this.ensureConnected())) throw err;
      // The socket dropped while the receipt was being drawn: once more after reconnecting
      await this.printImageReceipt(resolvedReceipt, width);
    }
  },

  // Burmese text prints correctly only this way: the receipt is drawn as a picture
  async printImageReceipt(receipt: ReceiptData, width: 58 | 80): Promise<void> {
    const base64Image = await receiptCaptureService.capture(receipt, width);
    const dots = width === 80 ? 576 : 384;
    await BluetoothEscposPrinter.printerInit();
    BluetoothEscposPrinter.setWidth(dots);
    // printPic feeds and cuts by itself; another feed here would come out after the cut
    BluetoothEscposPrinter.printPic(base64Image, { width: dots, left: 0 });
  },

  // Plain ESC/POS text for printers that can't print pictures; Burmese letters don't print
  async printTextReceipt(receipt: ReceiptData, width: 58 | 80): Promise<void> {
    const is80mm = width === 80;
    const separator = `${'-'.repeat(is80mm ? 46 : 32)}\n`;
    // Item / Price / Qty / Total, in the web voucher's order
    const columns = is80mm ? [22, 8, 6, 10] : [14, 6, 4, 8];
    const totals = is80mm ? [34, 12] : [20, 12];
    const amount = (value?: number) => Number(value || 0).toLocaleString('en-US');
    const line = (text: string) => BluetoothEscposPrinter.printText(`${text}\n`, {});
    const totalRow = (label: string, value: string) =>
      BluetoothEscposPrinter.printColumn(totals, [ALIGN.LEFT, ALIGN.RIGHT], [label, value], {});

    // Same sections as the picture receipt (ReceiptPrintTemplate), in English
    await BluetoothEscposPrinter.printerInit();
    await BluetoothEscposPrinter.printerAlign(ALIGN.CENTER);
    await line(THERMAL_SHOP_TITLE);
    for (const contact of THERMAL_SHOP_CONTACT_LINES) await line(contact);
    await line(separator.trimEnd());

    await BluetoothEscposPrinter.printerAlign(ALIGN.LEFT);
    // ESC/POS text can't draw Burmese glyphs, so this path prints the English fallback notice
    await line(THERMAL_TRANSFER_FALLBACK_TITLE);
    await line(THERMAL_TRANSFER_FALLBACK_WARNING);
    for (const kpayLine of THERMAL_TRANSFER_KPAY_LINES) await line(kpayLine);
    for (const account of THERMAL_TRANSFER_ACCOUNTS) {
      await line(`${account.bank} (${account.holder})`);
      await line(account.number);
    }
    await line(separator.trimEnd());
    if (receipt.salesChannel) await line('Channel: ' + receipt.salesChannel);
    if (receipt.customerName) await line(`Customer: ${receipt.customerName}`);
    if (receipt.customerPhone) await line(`Phone: ${receipt.customerPhone}`);
    if (receipt.customerAddress) await line(`Address: ${receipt.customerAddress}`);

    const aligns = [ALIGN.LEFT, ALIGN.RIGHT, ALIGN.CENTER, ALIGN.RIGHT];
    await BluetoothEscposPrinter.printColumn(columns, aligns, ['ITEM', 'PRICE', 'QTY', 'AMOUNT'], {});
    for (const item of receipt.items) {
      await BluetoothEscposPrinter.printColumn(
        columns,
        aligns,
        [item.name || '', amount(item.price), String(item.quantity || 0), amount(item.subTotal)],
        {},
      );
      if (item.code) await line(`  ${item.code}`);
    }
    await line(separator.trimEnd());

    await totalRow('Gross:', amount(receipt.subtotal));
    if (receipt.discount) await totalRow('Discount:', `-${amount(receipt.discount)}`);
    if (receipt.extraCharge) await totalRow('Extra Charge:', `+${amount(receipt.extraCharge)}`);
    if (receipt.markup) await totalRow('Mark Up:', `+${amount(receipt.markup)}`);
    if (receipt.serviceCharge) await totalRow('Service charge:', amount(receipt.serviceCharge));
    const gateDelivery = isOutsideYangon(receipt.deliveryRegion);
    if (receipt.deliveryFee) await totalRow(gateDelivery ? 'Gate delivery fee:' : 'Delivery fee:', `+${amount(receipt.deliveryFee)}`);
    if (receipt.freightStatus === 'collect') await totalRow('Freight:', 'Collect');
    if (receipt.freightStatus === 'prepaid') await totalRow('Freight (prepaid):', amount(receipt.freightAmount));
    const shipping = focShipping(receipt);
    if (shipping > 0) await totalRow(gateDelivery ? 'Gate fee + freight:' : 'Delivery + freight:', amount(shipping));
    if (receipt.tax) await totalRow('Tax:', amount(receipt.tax));
    await line(separator.trimEnd());
    if (receipt.isFoc && receipt.freightStatus !== undefined) {
      await totalRow('Item value (FOC):', amount(receipt.subtotal));
    } else {
      await totalRow('TOTAL:', amount(receipt.netTotal));
    }
    await line(separator.trimEnd());

    if (receipt.showPaymentDetails ?? true) {
      if (receipt.paymentType) await totalRow('Payment:', receipt.paymentType);
      if (receipt.paidAmount !== undefined) await totalRow('Paid:', amount(receipt.paidAmount));
      if (receipt.changeAmount) await totalRow('Change:', amount(receipt.changeAmount));
      if (receipt.dueAmount) await totalRow('Balance due:', amount(receipt.dueAmount));
      await line(separator.trimEnd());
    }

    if (receipt.note) await line(`Note: ${receipt.note}`);
    await totalRow('Receipt:', receipt.invoiceNo);
    await totalRow(receipt.date, 'Thank you!');
    await line('='.repeat(is80mm ? 46 : 32));

    await BluetoothEscposPrinter.printerAlign(ALIGN.CENTER);
    const sequenceLabel = formatReceiptSequence(receipt);
    if (sequenceLabel) await line(sequenceLabel);
    const caption = formatDeliCaption(receipt, true);
    if (caption) await line(caption);
    if (receipt.cashierName) {
      const label = receipt.showOrderSignatures ? 'Voucher opened by' : 'Printed by';
      await line(`${label}: ${receipt.cashierName}`);
    }
    if (receipt.showOrderSignatures) {
      const signatureWidth = is80mm ? 23 : 16;
      const signatureWidths = [signatureWidth, signatureWidth];
      const signatureAligns = [ALIGN.CENTER, ALIGN.CENTER];
      await BluetoothEscposPrinter.printAndFeed(120);
      await BluetoothEscposPrinter.printColumn(signatureWidths, signatureAligns, ['____________', '____________'], {});
      await BluetoothEscposPrinter.printColumn(signatureWidths, signatureAligns, ['Packed by', 'Printed by'], {});
    }
    await BluetoothEscposPrinter.printAndFeed(150);
    try {
      // ESC/POS cut (GS V 66 0); printers without a cutter ignore it
      await BluetoothEscposPrinter.printText(`${String.fromCharCode(29, 86, 66, 0)}\n`, {});
      await BluetoothEscposPrinter.printerInit();
    } catch {
      // ignore
    }
  },

  async testPrint(overrides: Partial<ReceiptData> = {}): Promise<void> {
    const sampleReceipt: ReceiptData = {
      invoiceNo: `TEST-${Date.now().toString().slice(-4)}`,
      date: new Date().toLocaleString('en-GB'),
      customerName: 'ဆိုင်အစမ်းစစ်ဆေးမှု (Test Print)',
      paymentType: 'ငွေသား',
      items: [
        { name: 'အင်ဂျင်ဝိုင် 4L (10W-40)', quantity: 1, price: 65000, subTotal: 65000 },
        { name: 'ဆီစစ် (Oil Filter)', quantity: 1, price: 12000, subTotal: 12000 },
      ],
      subtotal: 77000,
      discount: 2000,
      netTotal: 75000,
      paidAmount: 75000,
      dueAmount: 0,
      changeAmount: 0,
      deli: { category: 'cashdown', batchNo: 1, number: 'D251226 - 001' },
      showOrderSignatures: true,
      footerMessage: 'စမ်းသပ်ပုံနှိပ်ခြင်း အောင်မြင်ပါသည်။\nTest Print Succeeded!',
      ...overrides,
    };
    await this.printReceipt(sampleReceipt);
  },
};
