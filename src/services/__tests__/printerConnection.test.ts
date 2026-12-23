import { AppState, DeviceEventEmitter, type AppStateStatus } from 'react-native';
import { BluetoothEscposPrinter, BluetoothManager } from 'react-native-bluetooth-escpos-printer';
import RNFS from 'react-native-fs';

import { createPrinterStore, usePrinterStore } from '../../store/printerStore';
import { printerService } from '../printerService';

jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/mock',
  exists: jest.fn(),
  readFile: jest.fn(),
  writeFile: jest.fn(),
}));

jest.mock('react-native-bluetooth-escpos-printer', () => ({
  BluetoothManager: {
    EVENT_CONNECTION_LOST: 'EVENT_CONNECTION_LOST',
    connect: jest.fn(),
    disconnect: jest.fn(),
    getConnectedAddress: jest.fn(),
  },
  BluetoothEscposPrinter: { printerInit: jest.fn() },
}));

const device = { name: 'Receipt 58', address: 'AB:00:00:00:00:01' };
const other = { name: 'Receipt 58', address: 'AB:00:00:00:00:02' };
const bt = jest.mocked(BluetoothManager);
const files = jest.mocked(RNFS);
const state = usePrinterStore.getState;
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const lose = (address = device.address) => DeviceEventEmitter.emit(bt.EVENT_CONNECTION_LOST, { address });
let stop: (() => void) | undefined;
let appChange: (value: AppStateStatus) => void;
const remove = jest.fn();
let file: Record<string, unknown>;
let socket: string | null;

beforeEach(() => {
  jest.clearAllMocks();
  usePrinterStore.setState(usePrinterStore.getInitialState(), true);
  file = { paperWidth: 58, autoPrint: true, showPaymentDetails: false, printMode: 'text' };
  socket = null;
  files.exists.mockResolvedValue(true);
  files.readFile.mockImplementation(async () => JSON.stringify(file));
  files.writeFile.mockImplementation(async (_path, data) => { file = JSON.parse(data); });
  jest.spyOn(printerService, 'isAvailable').mockReturnValue(true);
  jest.spyOn(printerService, 'requestBluetoothPermissions').mockResolvedValue(true);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, handler) => {
    appChange = handler as typeof appChange;
    return { remove };
  });
  bt.connect.mockImplementation(async (address) => {
    socket = address;
    return device.name;
  });
  bt.disconnect.mockImplementation(async () => { socket = null; });
  bt.getConnectedAddress.mockImplementation(async () => socket);
});

afterEach(() => {
  stop?.();
  stop = undefined;
  jest.restoreAllMocks();
});

const start = async (saved = true) => {
  if (saved) Object.assign(file, device);
  stop = printerService.startMonitoring();
  await flush();
};

it('restores the saved socket and preferences without a print or a startup warning', async () => {
  await start();
  expect(bt.connect).toHaveBeenCalledWith(device.address);
  expect(state()).toMatchObject({
    savedPrinter: device, connectedPrinter: device, connectingPrinter: null, loss: null,
    paperWidth: 58, autoPrint: true, showPaymentDetails: false, printMode: 'text',
  });
  expect(BluetoothEscposPrinter.printerInit).not.toHaveBeenCalled();
});

it('keeps an unavailable printer on startup without reporting a disconnection', async () => {
  bt.connect.mockRejectedValueOnce(new Error('BT_OFF'));
  await start();
  lose();
  expect(state()).toMatchObject({ savedPrinter: device, connectedPrinter: null, loss: null, connectingPrinter: null });
  expect(files.writeFile).not.toHaveBeenCalled();
});

it('handles printer power-off or out-of-range socket closure while idle, exactly once', async () => {
  await start();
  const before = { ...file };
  socket = null;
  lose(device.address.toLowerCase());
  const first = state();
  expect(first).toMatchObject({ loss: 'lost', savedPrinter: device, connectedPrinter: null });
  lose();
  appChange('active');
  expect(state()).toBe(first);
  expect(file).toEqual(before);
  expect(bt.connect).toHaveBeenCalledTimes(1);
  expect(BluetoothEscposPrinter.printerInit).not.toHaveBeenCalled();
});

it('reconciles a missed Bluetooth-off event on resume without polling in the background', async () => {
  await start();
  bt.getConnectedAddress.mockClear();
  appChange('background');
  socket = null;
  expect(bt.getConnectedAddress).not.toHaveBeenCalled();
  appChange('active');
  await flush();
  expect(bt.getConnectedAddress).toHaveBeenCalledTimes(1);
  expect(state().loss).toBe('lost');
});

it('does not treat a healthy foreground return or transient bridge failure as a disconnect', async () => {
  await start();
  appChange('active');
  await flush();
  bt.getConnectedAddress.mockRejectedValueOnce(new Error('unavailable'));
  appChange('active');
  await flush();
  expect(state()).toMatchObject({ connectedPrinter: device, loss: null });
});

it('deduplicates concurrent reconnects and preserves dismissal until a new connection drops', async () => {
  await start();
  lose();
  state().dismissLoss();
  lose();
  expect(state().loss).toBe('dismissed');
  bt.connect.mockRejectedValueOnce(new Error('offline'));
  await expect(printerService.connect(device)).rejects.toThrow('offline');
  expect(state().loss).toBe('dismissed');
  const retry = printerService.connect(device);
  expect(state().connectingPrinter).toEqual(device);
  expect(printerService.connect(device)).toBe(retry);
  expect(await printerService.ensureConnected()).toBe(true);
  expect(bt.connect).toHaveBeenCalledTimes(3);
  expect(state()).toMatchObject({ connectingPrinter: null, connectedPrinter: device, loss: null });
  lose();
  expect(state().loss).toBe('lost');
});

it('keeps the warning and saved address after failed reconnect and clears on success', async () => {
  await start();
  lose();
  bt.connect.mockRejectedValueOnce(new Error('offline'));
  await expect(printerService.connect(device)).rejects.toThrow();
  expect(state()).toMatchObject({ loss: 'lost', savedPrinter: device, connectingPrinter: null });
  expect(file.address).toBe(device.address);
  expect(await printerService.connect(device)).toBe(true);
  expect(state().loss).toBeNull();
});

it('forgets intentionally without warning, ignores late events and keeps preferences', async () => {
  await start();
  await printerService.disconnect();
  lose();
  appChange('active');
  expect(bt.disconnect).toHaveBeenCalledTimes(1);
  expect(file).toEqual({ paperWidth: 58, autoPrint: true, showPaymentDetails: false, printMode: 'text' });
  expect(state()).toMatchObject({ savedPrinter: null, connectedPrinter: null, loss: null });
  expect(await printerService.ensureConnected()).toBe(false);
});

it('prevents a late startup result from undoing an intentional removal', async () => {
  let finish!: (value: string) => void;
  bt.connect.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  await start();
  expect(state().connectingPrinter).toEqual(device);
  await printerService.disconnect();
  finish(device.name);
  await flush();
  expect(state()).toMatchObject({ savedPrinter: null, connectedPrinter: null, loss: null });
  expect(file.address).toBeUndefined();
});

it('isolates same-name printers by address across switches and stale foreground checks', async () => {
  await start();
  let finish!: (value: null) => void;
  bt.getConnectedAddress.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  appChange('active');
  const switching = printerService.connect(other);
  await expect(printerService.connect(device)).rejects.toThrow('in progress');
  await switching;
  finish(null);
  await flush();
  lose(device.address);
  expect(state()).toMatchObject({ connectedPrinter: other, savedPrinter: other, loss: null });
  lose(other.address);
  expect(state()).toMatchObject({ connectedPrinter: null, savedPrinter: other, loss: 'lost' });
});

it('keeps losses and dismissal independent for two isolated transports', () => {
  // The installed Android driver exposes just one transport. Exercise two independent stores here.
  const receipt = createPrinterStore();
  const label = createPrinterStore();
  receipt.setState({ connectedPrinter: device, savedPrinter: device });
  label.setState({ connectedPrinter: other, savedPrinter: other });
  const dispatch = (address: string) => [receipt, label].forEach((store) => store.getState().markLost(address));
  dispatch(device.address);
  expect(label.getState().connectedPrinter).toBe(other);
  dispatch(other.address);
  receipt.getState().dismissLoss();
  expect(receipt.getState().loss).toBe('dismissed');
  expect(label.getState().loss).toBe('lost');
});

it('cleans up subscriptions, ignores unconfigured devices and does not restore after unmount', async () => {
  await start(false);
  lose();
  expect(state().loss).toBeNull();
  expect(bt.connect).not.toHaveBeenCalled();
  await printerService.connect(device);
  stop?.();
  stop = undefined;
  lose();
  expect(state().connectedPrinter).toBe(device);
  expect(remove).toHaveBeenCalledTimes(1);
  printerService.startMonitoring()();
  await flush();
  expect(remove).toHaveBeenCalledTimes(2);
  expect(bt.connect).toHaveBeenCalledTimes(1);
});
