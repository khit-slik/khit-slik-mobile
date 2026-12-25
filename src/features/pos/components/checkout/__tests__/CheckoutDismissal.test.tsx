import React from 'react';
import { BackHandler, Keyboard, Text, TouchableOpacity } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useCartStore } from '../../../../../store/cartStore';
import { usePreOrderStore } from '../../../../../store/preOrderStore';
import PreOrderCheckoutForm from '../../../../preOrder/components/PreOrderCheckoutForm';
import CheckoutBackdrop from '../CheckoutBackdrop';
import CheckoutForm from '../CheckoutForm';

jest.mock('expo-router', () => ({ useFocusEffect: jest.requireActual('react').useEffect }));
jest.mock('@expo/vector-icons/Ionicons', () => 'Icon');
jest.mock('@react-native-community/datetimepicker', () => 'DatePicker');
jest.mock('../../../../../components/AppModal', () => () => null);
jest.mock('../../BottomSheet', () => () => null);
jest.mock('../../../../../services/pos/posApi', () => ({
  fetchSalesChannels: async () => ({ success: true, data: { names: [] } }),
}));
jest.mock('../../../hooks/usePosData', () => ({
  useCreditPersonas: () => ({ personas: [], isLoading: false }),
}));
jest.mock('../../../../preOrder/hooks/useMyanmarLocations', () => ({
  useMyanmarLocations: () => ({ regions: [], yangonTownships: [], regionLabel: () => '', townshipLabel: () => '' }),
}));

afterEach(() => {
  jest.restoreAllMocks();
  useCartStore.getState().reset();
  usePreOrderStore.getState().reset();
});

it.each([
  { name: 'POS', Form: CheckoutForm, store: useCartStore },
  { name: 'pre-order', Form: PreOrderCheckoutForm, store: usePreOrderStore },
])('$name keeps checkout open on outside taps and Back until X or Cancel', async ({ Form, store }) => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  const remove = jest.fn();
  const back = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove });
  const close = jest.fn();
  const submit = jest.fn();
  store.getState().addProduct({ _id: '1', productName: 'Silk', sellingPrice: 10000, availableQuantity: 3 });
  store.getState().setExtraCharge(2500);

  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<Form title="Checkout" submitLabel="Save" onSubmit={submit} onClose={close} />);
  });
  const backdrop = tree.root.findByType(CheckoutBackdrop).find(node => typeof node.props.onPress === 'function');
  act(() => { backdrop.props.onPress(); });
  expect(dismiss).toHaveBeenCalled();
  act(() => { backdrop.props.onPress(); });
  expect(back.mock.calls[0][1]({ type: 'hardwareBackPress', timeStamp: Date.now() })).toBe(true);
  expect(close).not.toHaveBeenCalled();
  expect(store.getState().extraCharge).toBe(2500);

  const buttons = tree.root.findAllByType(TouchableOpacity);
  const x = buttons.find(button => button.props.accessibilityLabel === 'ပိတ်မယ်');
  const cancel = buttons.find(button => button.findAllByType(Text).some(text => text.props.children === 'မလုပ်တော့ပါ'));
  act(() => { x!.props.onPress(); });
  expect(close).toHaveBeenCalledTimes(1);
  act(() => { cancel!.props.onPress(); });
  expect(close).toHaveBeenCalledTimes(2);
  expect(submit).not.toHaveBeenCalled();
  act(() => tree.unmount());
  expect(remove).toHaveBeenCalled();
});
