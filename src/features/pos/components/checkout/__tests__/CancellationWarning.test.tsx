import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { fetchCancellationCount, fetchCancelledOrders } from '../../../../../services/pos/posApi';
import { CancellationWarning, useCancellationCount } from '../CancellationWarning';

jest.mock('../../../../../services/pos/posApi', () => ({ fetchCancellationCount: jest.fn(), fetchCancelledOrders: jest.fn() }));
jest.mock('@expo/vector-icons/Ionicons', () => 'Icon');
jest.mock('../../BottomSheet', () => 'Sheet');

function Status({ id }: { id: string }) {
  const { count, warn, failed } = useCancellationCount(id);
  return <Text>{failed ? 'retry' : warn ? 'warning ' + count : 'normal'}</Text>;
}

it('warns at two, ignores stale counts, clears selection and offers retry on failure', async () => {
  let late!: (value: number) => void;
  const fetch = jest.mocked(fetchCancellationCount);
  fetch.mockResolvedValueOnce(1).mockResolvedValueOnce(2)
    .mockImplementationOnce(() => new Promise(resolve => { late = resolve; }))
    .mockResolvedValueOnce(0).mockRejectedValueOnce(new Error('offline'));
  let tree!: ReactTestRenderer;
  const label = () => tree.root.findByType(Text).props.children;
  await act(async () => { tree = create(<Status id="one" />); });
  expect(label()).toBe('normal');
  const select = async (id: string) => { await act(async () => { tree.update(<Status id={id} />); }); };
  await select('two');
  expect(label()).toBe('warning 2');
  await select('');
  expect(label()).toBe('normal');
  await select('slow');
  await select('zero');
  await act(async () => { late(4); });
  expect(label()).toBe('normal');
  await select('error');
  expect(label()).toBe('retry');
  act(() => tree.unmount());
});

it('loads a read-only warning sheet with the original note and unknown COD collection', async () => {
  const history = jest.mocked(fetchCancelledOrders);
  history.mockResolvedValueOnce({
    success: true, message: 'ok',
    data: [{
      _id: 'order', orderNumber: 'ORD-001', finalAmount: 48000, workflowStatus: 'delivered',
      ordersProducts: [{ inventoryId: 'product', quantity: 2 }],
      cancellation: { reason: 'Courier return', confirmedAmount: null },
    }],
    cancelledTotals: { orderCount: 2, itemQuantity: 5, totalAmount: 120000 },
    pagination: { currentPage: 1, itemsPerPage: 20, totalPages: 1, totalItems: 2 },
  });
  const update = jest.fn();
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<CancellationWarning customerId="customer" visible onOpen={jest.fn()} onClose={jest.fn()}
      status={{ count: 2, warn: true, failed: false, retry: jest.fn(), update }} />);
  });
  expect(history).toHaveBeenCalledWith('customer', 1);
  expect(update).toHaveBeenCalledWith(2);
  const content = tree.root.findAllByType(Text).map(node => React.Children.toArray(node.props.children).join('')).join(' ');
  expect(content).toContain('120,000 MMK');
  expect(content).toContain('Courier return');
  expect(content).toContain('လက်ခံငွေ —');
  expect(content).not.toContain('ပြန်အမ်းရန်');
  act(() => tree.unmount());
});
