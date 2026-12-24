import React from 'react';
import { Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useCartStore } from '../../../../../store/cartStore';
import FreightField from '../FreightField';

jest.mock('@expo/vector-icons/Ionicons', () => 'CheckIcon');

function Checkout() {
  const cart = useCartStore();
  return <FreightField form={cart} onFieldFocus={jest.fn()} onFieldBlur={jest.fn()} />;
}

it('only accepts an amount when prepaid and clears it when the selection changes', () => {
  useCartStore.getState().reset();
  let tree!: ReactTestRenderer;
  act(() => { tree = create(<Checkout />); });
  const press = (label: string) => {
    const button = tree.root.findAll(node => typeof node.props.onPress === 'function').find(node =>
      node.props.accessibilityLabel === label ||
      node.findAllByType(Text).some(text => text.props.children === label));
    if (!button) throw new Error('Missing button ' + label);
    act(() => button.props.onPress());
  };
  expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
  press('တန်ဆာခ');
  press('ရှင်းပြီး');
  const input = tree.root.findByType(TextInput);
  act(() => input.props.onChangeText('4000'));
  act(() => input.props.onChangeText('-4'));
  expect(useCartStore.getState().freightAmount).toBe(4000);
  press('တန်ဆာခ');
  press('ကုန်ကြွေး');
  expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
  expect(useCartStore.getState()).toMatchObject({ freightStatus: 'collect', freightAmount: 0 });
  press('တန်ဆာခ');
  press('မရွေးထား');
  expect(useCartStore.getState().freightStatus).toBeNull();
  act(() => tree.unmount());
});
