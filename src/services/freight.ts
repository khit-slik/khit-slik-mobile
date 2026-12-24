export type FreightStatus = 'collect' | 'prepaid' | null;

export interface Freight {
  freightStatus?: FreightStatus;
  freightAmount?: number;
}

export const readFreight = ({ freightStatus, freightAmount }: Freight): Required<Freight> => ({
  freightStatus: freightStatus ?? null,
  freightAmount: freightStatus === 'prepaid' ? freightAmount ?? 0 : 0,
});

export function freightLabel(order: Freight): string {
  if (order.freightStatus === 'collect') return 'ကုန်ကြွေး';
  if (order.freightStatus !== 'prepaid') return '';
  const amount = readFreight(order).freightAmount;
  return 'ရှင်းပြီး ' + (amount ? '+' : '') + amount.toLocaleString('en-US') + ' ကျပ်';
}

// A missing status identifies receipts saved before freight was available.
export function focShipping(receipt: Freight & { isFoc?: boolean; deliveryFee?: number }) {
  if (!receipt.isFoc || receipt.freightStatus === undefined) return 0;
  return (receipt.deliveryFee || 0) + readFreight(receipt).freightAmount;
}
