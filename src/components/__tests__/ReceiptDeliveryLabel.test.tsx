import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { fromWebVoucher } from '../../features/pos/lib/receipt';
import ReceiptPrintTemplate from '../ReceiptPrintTemplate';

describe.each([58, 80] as const)('thermal delivery label on %i mm paper', paperWidth => {
  it.each([
    ['yangon', 'ပို့ခ'],
    ['mandalay', 'ဂိတ်ပို့ခ'],
    ['shan', 'ဂိတ်ပို့ခ'],
    [null, 'ပို့ခ'],
    [undefined, 'ပို့ခ'],
  ] as const)('uses the order region %s for delivery and FOC shipping', (deliveryRegion, label) => {
    const receipt = fromWebVoucher({
      invoiceNumber: 'TEST', date: '2026-12-25', items: [],
      subtotal: 100000, total: 103000, deliveryFee: 3000, deliveryRegion,
      freightStatus: 'prepaid', freightAmount: 4000,
    }, { paymentType: 'foc' });
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<ReceiptPrintTemplate receipt={receipt} paperWidth={paperWidth} />);
    });
    const lines = tree.root.findAllByType(Text).map(node => node.props.children);
    expect(lines).toContain(label);
    expect(lines).toContain(label + 'နှင့် တန်ဆာခ စုစုပေါင်း');
    expect(lines).toContain('+3,000');
    expect(lines).toContain('7,000');
    act(() => tree.unmount());
  });
});
