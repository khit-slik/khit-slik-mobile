import React from 'react';
import { ActivityIndicator } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import PrinterLossBanner from '../PrinterLossBanner';
import { printerService } from '../../services/printerService';
import { usePrinterStore } from '../../store/printerStore';
import { useToastStore } from '../../store/toastStore';

jest.mock('@expo/vector-icons/Ionicons', () => 'BluetoothIcon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 32, left: 0, right: 0 }) }));
jest.mock('../../services/printerService', () => ({ printerService: { connect: jest.fn() } }));

const device = { address: 'AA:01:02:03:04:05', name: 'Shop printer' };
const connect = jest.mocked(printerService.connect);
let tree: ReactTestRenderer;

beforeEach(() => {
  useToastStore.getState().hide();
  usePrinterStore.setState({ ...usePrinterStore.getInitialState(), connectedPrinter: device, savedPrinter: device });
  act(() => { tree = create(<PrinterLossBanner />); });
});

afterEach(() => {
  act(() => { tree.unmount(); });
  jest.clearAllMocks();
});

it('renders only for an unexpected loss, shows the name and dismisses without forgetting it', () => {
  expect(tree.toJSON()).toBeNull();
  act(() => { usePrinterStore.getState().markLost(device.address); });
  const json = JSON.stringify(tree.toJSON());
  expect(json).toContain('ပရင်တာ ချိတ်ဆက်မှု ပြတ်သွားပါပြီ');
  expect(json).toContain(device.name);
  expect(json).toContain('✕');
  act(() => { tree.root.findByProps({ accessibilityLabel: 'သတိပေးချက် ပိတ်မယ်' }).props.onPress(); });
  expect(tree.toJSON()).toBeNull();
  expect(usePrinterStore.getState().savedPrinter).toEqual(device);
});

it('retries the saved address once, shows a spinner, handles failure and clears on success', async () => {
  act(() => { usePrinterStore.getState().markLost(device.address); });
  const button = () => tree.root.findByProps({ accessibilityLabel: 'ပြန်ချိတ်မယ်' });
  connect.mockRejectedValueOnce(new Error('offline'));
  await act(async () => { await button().props.onPress(); });
  expect(useToastStore.getState().message).toBe('ပြန်ချိတ်လို့ မရပါ။ Bluetooth နဲ့ ပရင်တာ ဖွင့်ထားမထား စစ်ပါ။');
  expect(tree.toJSON()).not.toBeNull();
  let finish!: (result: boolean) => void;
  connect.mockImplementationOnce((printer) => {
    usePrinterStore.setState({ connectingPrinter: printer });
    return new Promise((resolve) => { finish = resolve; });
  });
  let pending!: Promise<void>;
  act(() => { pending = button().props.onPress(); });
  expect(button().props.disabled).toBe(true);
  expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(1);
  await button().props.onPress();
  expect(connect).toHaveBeenCalledTimes(2);
  expect(connect).toHaveBeenLastCalledWith(device);
  await act(async () => {
    usePrinterStore.setState({ connectingPrinter: null, connectedPrinter: device, loss: null });
    finish(true);
    await pending;
  });
  expect(tree.toJSON()).toBeNull();
  expect(useToastStore.getState().message).toBe('ပရင်တာ ပြန်ချိတ်ပြီးပါပြီ');
});
