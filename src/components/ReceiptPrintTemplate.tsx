import { focShipping, freightLabel } from '../services/freight';
import { isOutsideYangon } from '../services/deliveryRegion';
import React, { useMemo } from 'react';
import { StyleSheet, Text, TextProps, View } from 'react-native';

import { PAYMENT_METHODS } from '../features/pos/lib/paymentMethods';
import {
  THERMAL_SHOP_CONTACT_LINES,
  THERMAL_SHOP_TAGLINE,
  THERMAL_SHOP_TITLE,
  THERMAL_TRANSFER_ACCOUNTS,
  THERMAL_TRANSFER_KPAY_ENTRIES,
  THERMAL_TRANSFER_TITLE,
  THERMAL_TRANSFER_WARNING,
} from '../features/pos/lib/thermalReceiptNotice';
import { RECEIPT_FONT } from '../fonts';
import { formatDeliCaption, formatReceiptSequence, type ReceiptData } from '../services/receiptCaptureService';

// Section order and proportions follow the web app's thermal voucher (VoucherContent.tsx); labels are Burmese.
// Thermal printers print thin strokes faintly, hence black text at 700-900 weight and no grey.
// Sizes are in receipt pixels: the picture is 384 (58mm) or 576 (80mm) wide.

const MAX_PRINTED_ITEMS = 200;

interface Props {
  receipt: ReceiptData;
  paperWidth: 58 | 80;
}

const amount = (value?: number) => Number(value ?? 0).toLocaleString('en-US');

// Description / Price / Qty / Total widths, as on the web's 72mm and 58mm layouts
const COLUMNS = {
  80: [45, 18, 12, 25],
  58: [42, 20, 14, 24],
} as const;

// Every line uses the Walone font at exact pixel sizes regardless of device font-scale settings
function T({ style, ...props }: TextProps) {
  return <Text allowFontScaling={false} {...props} style={[styles.font, style]} />;
}

export default function ReceiptPrintTemplate({ receipt, paperWidth }: Props) {
  const is80mm = paperWidth === 80;
  const [nameCol, priceCol, qtyCol, totalCol] = COLUMNS[paperWidth];

  // Text sizes as multiples of the body size, in the web's ratios (body 12px, total 22px, number 26px)
  const size = useMemo(() => {
    const base = is80mm ? 20 : 16.5;
    const at = (multiple: number, lineHeightRatio = 1.5) => ({
      fontSize: Math.round(base * multiple),
      lineHeight: Math.round(base * multiple * lineHeightRatio),
    });
    return {
      body: at(1),
      small: at(0.85),
      contact: at(0.82, 1.35),
      shopName: at(1.25, 1.3),
      transferTitle: at(0.92, 1.4),
      transferWarning: at(0.78, 1.4),
      transferKpay: at(1.0, 1.35),
      transferBank: at(0.98, 1.35),
      transferNumber: at(1.15, 1.3),
      tableHeader: at(0.92, 1.35),
      totalLabel: at(1.65),
      totalAmount: at(1.8),
      sequence: at(2.2),
    };
  }, [is80mm]);

  const items = receipt.items || [];
  const shipping = focShipping(receipt);
  const deliveryLabel = isOutsideYangon(receipt.deliveryRegion) ? 'ဂိတ်ပို့ခ' : 'ပို့ခ';
  const showPaymentDetails = receipt.showPaymentDetails ?? true;
  const sequenceLabel = formatReceiptSequence(receipt);
  const caption = formatDeliCaption(receipt);

  // Right-aligned label and amount, like the web's summary rows
  const summaryRow = (label: string, value: string, strong = false) => (
    <View style={styles.summaryRow}>
      <T style={[styles.summaryLabel, size.body, strong && styles.strong]}>{label}</T>
      <T style={[styles.summaryValue, size.body, strong && styles.strong]}>{value}</T>
    </View>
  );

  const hasCustomer = !!(receipt.customerName || receipt.customerPhone);
  return (
    <View style={[styles.container, { width: is80mm ? 576 : 384, paddingBottom: is80mm ? 150 : 130 }]}>
      {/* 1. Compact boxed shop header matching the reference receipt */}
      <View style={styles.headerBox}>
        <T style={[styles.shopName, size.shopName]}>{THERMAL_SHOP_TITLE}</T>
        {!!THERMAL_SHOP_TAGLINE && (
          <T style={[styles.shopTagline, size.body]}>{THERMAL_SHOP_TAGLINE}</T>
        )}
        {THERMAL_SHOP_CONTACT_LINES.map((contact) => (
          <T key={contact} style={[styles.contactLine, size.contact]}>
            {contact}
          </T>
        ))}
      </View>

      <View style={styles.dashedLine} />

      {/* Bank transfer notice, above the items because it refers to the numbers below it */}
      <View style={styles.transferBlock}>
        <T style={[styles.transferTitle, size.transferTitle]}>{THERMAL_TRANSFER_TITLE}</T>
        <View style={styles.transferWarning}>
          <T style={[styles.transferWarningText, size.transferWarning]}>{THERMAL_TRANSFER_WARNING}</T>
        </View>
        <View style={styles.transferKpayList}>
          {THERMAL_TRANSFER_KPAY_ENTRIES.map((entry) => (
            <View key={entry.number} style={styles.transferWrapRow}>
              <T style={[styles.transferKpayLine, size.transferKpay]}>
                {entry.label} {entry.number}{' '}
              </T>
              <T style={[styles.transferKpayLine, size.transferKpay]}>{entry.holder}</T>
            </View>
          ))}
        </View>
        {THERMAL_TRANSFER_ACCOUNTS.map((account) => (
          <View key={account.number} style={styles.transferAccount}>
            <View style={styles.transferWrapRow}>
              <T style={[styles.transferBank, size.transferBank]}>{account.bank} </T>
              <T style={[styles.transferBank, size.transferBank]}>({account.holder})</T>
            </View>
            <T style={[styles.transferNumber, size.transferNumber]}>{account.number}</T>
          </View>
        ))}
      </View>

      <View style={styles.dashedLine} />

      {!!receipt.salesChannel && (
        <T style={[styles.strong, size.body]}>Channel: {receipt.salesChannel}</T>
      )}
      {/* 2. Customer */}
      {hasCustomer && (
        <View style={styles.customer}>
          {!!receipt.customerName && <T style={size.body}>ဝယ်သူ: {receipt.customerName}</T>}
          {!!receipt.customerPhone && <T style={size.body}>ဖုန်း: {receipt.customerPhone}</T>}
          {!!receipt.customerAddress && <T style={size.body}>လိပ်စာ: {receipt.customerAddress}</T>}
        </View>
      )}

      {/* 3. Column headers */}
      <View style={[styles.row, styles.thRow]}>
        <T style={[styles.th, size.tableHeader, { flex: nameCol }]} numberOfLines={1}>
          ITEM
        </T>
        <T style={[styles.th, styles.right, size.tableHeader, { flex: priceCol }]} numberOfLines={1}>
          PRICE
        </T>
        <T style={[styles.th, styles.center, size.tableHeader, { flex: qtyCol }]} numberOfLines={1}>
          QTY
        </T>
        <T style={[styles.th, styles.right, size.tableHeader, { flex: totalCol }]} numberOfLines={1}>
          AMOUNT
        </T>
      </View>

      {/* 4. Items (capped so the picture stays within Android's maximum bitmap height) */}
      <View style={styles.items}>
        {items.slice(0, MAX_PRINTED_ITEMS).map((item, idx) => (
          <View key={idx} style={styles.row}>
            <View style={[styles.nameCell, { flex: nameCol }]}>
              <T style={[styles.td, size.body]}>{item.name}</T>
              {!!item.code && <T style={[styles.code, size.small]}>{item.code}</T>}
            </View>
            <T style={[styles.td, styles.right, size.body, { flex: priceCol }]}>{amount(item.price)}</T>
            <T style={[styles.td, styles.center, size.body, { flex: qtyCol }]}>{item.quantity ?? 0}</T>
            <T style={[styles.td, styles.right, styles.strong, size.body, { flex: totalCol }]}>
              {amount(item.subTotal)}
            </T>
          </View>
        ))}
        {items.length > MAX_PRINTED_ITEMS && (
          <T style={size.body}>... ကျန်ပစ္စည်း ({items.length - MAX_PRINTED_ITEMS} မျိုး)</T>
        )}
      </View>

      <View style={styles.dashedLine} />

      {/* 5. Subtotal and adjustments; rows that would be 0 are left out */}
      <View style={styles.summary}>
        {summaryRow('စုစုပေါင်း', amount(receipt.subtotal))}
        {!!receipt.discount && receipt.discount > 0 && summaryRow('လျှော့ဈေး', `-${amount(receipt.discount)}`)}
        {!!receipt.extraCharge && receipt.extraCharge > 0 && summaryRow('အပိုကြေး', `+${amount(receipt.extraCharge)}`)}
        {!!receipt.markup && receipt.markup > 0 && summaryRow('Mark Up', `+${amount(receipt.markup)}`)}
        {!!receipt.serviceCharge &&
          receipt.serviceCharge > 0 &&
          summaryRow('ဝန်ဆောင်ခ', amount(receipt.serviceCharge))}
        {!!receipt.deliveryFee && receipt.deliveryFee > 0 && summaryRow(deliveryLabel, `+${amount(receipt.deliveryFee)}`)}
        {!!receipt.freightStatus && (
          <View style={styles.summaryRow}>
            <T style={[styles.freightLabel, size.body]}>တန်ဆာခ</T>
            <T style={[styles.freightValue, size.body]}>{freightLabel(receipt)}</T>
          </View>
        )}
        {shipping > 0 && summaryRow(`${deliveryLabel}နှင့် တန်ဆာခ စုစုပေါင်း`, amount(shipping), true)}
        {!!receipt.tax && receipt.tax > 0 && summaryRow('အခွန်', amount(receipt.tax))}
      </View>

      <View style={styles.dashedLine} />

      {/* 6. Total, large */}
      <View style={styles.totalRow}>
        <T style={[styles.totalText, size.totalLabel]}>
          {receipt.paymentType === 'အခမဲ့ (FOC)' ? 'ပစ္စည်းတန်ဖိုး' : 'ကျသင့်ငွေ'}
        </T>
        <T style={[styles.totalText, size.totalAmount]}>{amount(receipt.isFoc && receipt.freightStatus !== undefined ? receipt.subtotal : receipt.netTotal)}</T>
      </View>

      {/* 7. Payment (optional via "ငွေပေးချေမှု အသေးစိတ် ပြရန်" toggle) */}
      {showPaymentDetails && (
        <>
          <View style={styles.dashedLine} />

          <View style={styles.summary}>
            {!!receipt.paymentType && summaryRow('ငွေပေးချေမှု', receipt.paymentType)}
            {receipt.paidAmount !== undefined && summaryRow('ပေးငွေ', amount(receipt.paidAmount))}
            {!!receipt.changeAmount &&
              receipt.changeAmount > 0 &&
              summaryRow('ပြန်အမ်းငွေ', amount(receipt.changeAmount))}
            {!!receipt.dueAmount &&
              receipt.dueAmount > 0 &&
              summaryRow(
                receipt.paymentType === PAYMENT_METHODS.COD ? 'COD ကောက်ခံရန်' : 'ကျန်ငွေ (အကြွေး)',
                amount(receipt.dueAmount),
                true,
              )}
          </View>
        </>
      )}

      <View style={styles.dashedLine} />

      {/* 8. Note and receipt details */}
      {!!receipt.note && <T style={[styles.note, size.body]}>မှတ်ချက်: {receipt.note}</T>}
      <View style={styles.spaced}>
        <T style={size.body}>ဘောင်ချာအမှတ်:</T>
        <T style={[styles.strong, size.body]}>{receipt.invoiceNo}</T>
      </View>
      <View style={styles.spaced}>
        <T style={size.body}>{receipt.date}</T>
        <T style={size.body}>ကျေးဇူးတင်ပါသည်</T>
      </View>

      {/* 9. Double line, sequence number and order signatures */}
      <View style={styles.doubleLine}>
        <View style={styles.solidLine} />
        <View style={styles.solidLine} />
      </View>
      {sequenceLabel && <T adjustsFontSizeToFit numberOfLines={1} style={[styles.sequence, size.sequence]}>{sequenceLabel}</T>}
      {caption && <T style={[styles.centerText, size.body]}>{caption}</T>}
      {!!receipt.cashierName && (
        <T style={[styles.centerText, size.body]}>
          {receipt.showOrderSignatures ? 'ဘောက်ချာဖွင့်ပေးသူ' : 'ထုတ်ပေးသူ'}: {receipt.cashierName}
        </T>
      )}
      {receipt.showOrderSignatures && (
        <View style={styles.signatures}>
          <View style={styles.signature}>
            <View style={styles.signatureSpace} />
            <T style={[styles.center, size.small]}>ပစ္စည်းထည့်သူ လက်မှတ်</T>
          </View>
          <View style={styles.signature}>
            <View style={styles.signatureSpace} />
            <T style={[styles.center, size.small]}>Voucherထုတ်သူ လက်မှတ်</T>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  font: {
    fontFamily: RECEIPT_FONT,
    color: '#000000',
    fontWeight: '700',
  },
  container: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 8,
    paddingTop: 10,
  },
  strong: {
    fontWeight: '900',
  },
  right: {
    textAlign: 'right',
  },
  center: {
    textAlign: 'center',
  },

  /* Header */
  headerBox: {
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginBottom: 4,
  },
  shopName: {
    fontWeight: '900',
    textAlign: 'center',
  },
  shopTagline: {
    fontWeight: '900',
    textAlign: 'center',
    marginTop: 2,
  },
  contactLine: {
    textAlign: 'center',
    marginTop: 2,
  },
  centerText: {
    textAlign: 'center',
    paddingHorizontal: 6,
  },

  /* Bank transfer notice */
  transferBlock: {
    borderWidth: 2,
    borderColor: '#000000',
    padding: 8,
    marginVertical: 6,
  },
  transferTitle: {
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 6,
  },
  transferWarning: {
    borderWidth: 2,
    borderColor: '#000000',
    padding: 6,
    marginBottom: 6,
  },
  transferWarningText: {
    fontWeight: '900',
  },
  transferWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  transferKpayList: {
    gap: 6,
    marginBottom: 10,
  },
  transferKpayLine: {
    fontWeight: '900',
  },
  transferAccount: {
    marginTop: 10,
    gap: 2,
  },
  transferBank: {
    fontWeight: '900',
  },
  transferNumber: {
    fontWeight: '900',
    letterSpacing: 0.5,
  },

  /* Dividers */
  dashedLine: {
    borderBottomWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#000000',
    marginVertical: 8,
  },
  doubleLine: {
    gap: 3,
    marginTop: 10,
    marginBottom: 6,
  },
  solidLine: {
    borderBottomWidth: 2,
    borderColor: '#000000',
  },

  /* Customer */
  customer: {
    marginBottom: 6,
  },

  /* Items */
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
  thRow: {
    borderBottomWidth: 1.5,
    borderBottomColor: '#000000',
    paddingBottom: 3,
    marginBottom: 4,
  },
  th: {
    fontWeight: '900',
  },
  items: {
    gap: 4,
  },
  nameCell: {
    flexShrink: 1,
  },
  td: {
    flexShrink: 1,
  },
  code: {
    fontWeight: '600',
  },

  /* Summary and payment rows */
  summary: {
    gap: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
  freightLabel: { flex: 1, textAlign: 'right' },
  freightValue: { maxWidth: '65%', textAlign: 'right' },
  summaryLabel: {
    width: '50%',
    textAlign: 'right',
  },
  summaryValue: {
    width: '32%',
    textAlign: 'right',
  },

  /* Total */
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  totalText: {
    fontWeight: '900',
  },

  /* Footer */
  note: {
    marginBottom: 4,
  },
  spaced: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  sequence: {
    fontWeight: '900',
    textAlign: 'center',
    paddingVertical: 6,
  },
  signatures: {
    flexDirection: 'row',
    gap: 32,
    marginTop: 12,
  },
  signature: {
    flex: 1,
  },
  signatureSpace: {
    // 120 dots leaves approximately 15 mm for handwriting on an 8-dot/mm printer.
    height: 120,
    borderBottomWidth: 2,
    borderBottomColor: '#000000',
    marginBottom: 6,
  },
});
