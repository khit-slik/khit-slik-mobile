import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { createCreditPersona } from '../../../../../services/pos/posApi';
import AddCustomerSheet from '../AddCustomerSheet';

jest.mock('../../../../../services/pos/posApi', () => ({ createCreditPersona: jest.fn() }));
jest.mock('@expo/vector-icons/Ionicons', () => 'CheckIcon');
jest.mock('../../BottomSheet', () => function MockBottomSheet({ children, footer }: {
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return <>{children}{footer}</>;
});
jest.mock('../../../../preOrder/hooks/useMyanmarLocations', () => ({
  useMyanmarLocations: () => ({
    regions: [{ code: 'yangon', my: 'Yangon' }],
    yangonTownships: [{ code: 'ygn-hlaing', my: 'Hlaing' }],
    regionLabel: () => 'Yangon',
    townshipLabel: () => 'Hlaing',
  }),
}));
jest.mock('../../../hooks/useKeyboardAwareScroll', () => ({ useKeyboardAwareScroll: () => ({}) }));

let tree: ReactTestRenderer;
const press = async (label: string) => {
  const button = tree.root.findAllByType(TouchableOpacity).find(node =>
    node.findAllByType(Text).some(text => text.props.children === label));
  if (!button) throw new Error(`Missing button: ${label}`);
  await act(async () => { await button.props.onPress(); });
};

beforeEach(() => {
  jest.mocked(createCreditPersona).mockResolvedValue({
    success: true,
    message: 'Saved',
    data: {
      _id: 'customer', name: 'Aye', phone: '09123456', blacklist: false,
      blacklistReason: null, blacklistDate: null, createdAt: '', updatedAt: '',
    },
  });
  act(() => {
    tree = create(<AddCustomerSheet visible allowLocation onClose={jest.fn()} onCreated={jest.fn()} />);
  });
  act(() => {
    tree.root.findByProps({ placeholder: 'အမည်' }).props.onChangeText('Aye');
    tree.root.findByProps({ placeholder: '09xxxxxxxxx' }).props.onChangeText('09123456');
  });
});

afterEach(() => {
  act(() => { tree.unmount(); });
  jest.clearAllMocks();
});

it('saves a customer with just a name and phone', async () => {
  await press('သိမ်းမယ်');
  expect(createCreditPersona).toHaveBeenCalledWith({ name: 'Aye', phone: '09123456' });
});

it('lets a customer keep Yangon after clearing the selected township', async () => {
  await press('မရွေးပါ');
  await press('Yangon');
  await press('မရွေးပါ');
  await press('Hlaing');
  await press('Hlaing');
  await press('မရွေးပါ');
  await press('သိမ်းမယ်');
  expect(createCreditPersona).toHaveBeenCalledWith({ name: 'Aye', phone: '09123456', region: 'yangon' });
});
