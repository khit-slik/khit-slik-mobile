import { create } from 'zustand';

export interface BluetoothDevice {
  name: string;
  address: string;
}

// image: the receipt is printed as a picture (Burmese prints); text: plain ESC/POS text (no Burmese)
export type PrintMode = 'image' | 'text';

export const samePrinter = (a?: string, b?: string) =>
  !!a && !!b && a.toUpperCase() === b.toUpperCase();

interface PrinterState {
  savedPrinter: BluetoothDevice | null;
  connectingPrinter: BluetoothDevice | null;
  loss: 'lost' | 'dismissed' | null;
  connectedPrinter: BluetoothDevice | null;
  pairedDevices: BluetoothDevice[];
  foundDevices: BluetoothDevice[];
  isScanning: boolean;
  paperWidth: 58 | 80;
  printMode: PrintMode;
  // Print the receipt as soon as a native POS sale is saved
  autoPrint: boolean;
  // Show payment method, paid amount, change, and balance due on thermal receipts
  showPaymentDetails: boolean;

  markLost: (address: string) => void;
  dismissLoss: () => void;
  setPairedDevices: (devices: BluetoothDevice[]) => void;
  setFoundDevices: (devices: BluetoothDevice[]) => void;
  addFoundDevice: (device: BluetoothDevice) => void;
  setIsScanning: (val: boolean) => void;
  setPaperWidth: (width: 58 | 80) => void;
  setPrintMode: (mode: PrintMode) => void;
  setAutoPrint: (enabled: boolean) => void;
  setShowPaymentDetails: (show: boolean) => void;
}

// One store per independent transport. The Android ESC/POS and TSC modules share a socket.
export const createPrinterStore = () => create<PrinterState>((set) => ({
  savedPrinter: null,
  connectingPrinter: null,
  loss: null,
  connectedPrinter: null,
  pairedDevices: [],
  foundDevices: [],
  isScanning: false,
  paperWidth: 80,
  printMode: 'image',
  autoPrint: false,
  showPaymentDetails: true,

  markLost: (address) =>
    set((state) => {
      if (!samePrinter(address, state.connectedPrinter?.address)) return state;
      return { connectedPrinter: null, loss: 'lost' };
    }),
  dismissLoss: () => set((state) => (state.loss === 'lost' ? { loss: 'dismissed' } : state)),
  setPairedDevices: (pairedDevices) => set({ pairedDevices }),
  setFoundDevices: (foundDevices) => set({ foundDevices }),
  // Live discovery results; skips devices already listed as paired or found
  addFoundDevice: (device) =>
    set((state) => {
      const known = [...state.foundDevices, ...state.pairedDevices].some((d) => d.address === device.address);
      return known ? state : { foundDevices: [...state.foundDevices, device] };
    }),
  setIsScanning: (isScanning) => set({ isScanning }),
  setPaperWidth: (paperWidth) => set({ paperWidth }),
  setPrintMode: (printMode) => set({ printMode }),
  setAutoPrint: (autoPrint) => set({ autoPrint }),
  setShowPaymentDetails: (showPaymentDetails) => set({ showPaymentDetails }),
}));

export const usePrinterStore = createPrinterStore();
