import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { fromWebVoucher } from '../../features/pos/lib/receipt';
import ReceiptPrintTemplate from '../ReceiptPrintTemplate';

describe.each([58, 80] as const)('thermal footer on %i mm paper', paperWidth => {
  it.each([true, false])('shows the two signatures only on regular orders (regular = %s)', isRegularOrder => {
    const receipt = fromWebVoucher({
      invoiceNumber: 'TEST', date: '2026-12-24', items: [], subtotal: 22000, total: 22000,
      cashierName: 'tester', receiptOrderSequence: 5, isRegularOrder,
      deli: { category: 'cashdown', batchNo: 2, number: 'D251226 - 005' },
    });
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<ReceiptPrintTemplate receipt={receipt} paperWidth={paperWidth} />);
    });
    const lines = tree.root.findAllByType(Text).map(node => React.Children.toArray(node.props.children).join(''));
    if (isRegularOrder) {
      expect(lines.slice(-5)).toEqual([
        'D251226 - 005',
        'Cashdown | အကြိမ် 2',
        'ဘောက်ချာဖွင့်ပေးသူ: tester',
        'ပစ္စည်းထည့်သူ လက်မှတ်',
        'Voucherထုတ်သူ လက်မှတ်',
      ]);
    } else {
      expect(lines.at(-1)).toBe('ထုတ်ပေးသူ: tester');
      expect(lines.join('')).not.toContain('လက်မှတ်');
    }
    act(() => tree.unmount());
  });
});
