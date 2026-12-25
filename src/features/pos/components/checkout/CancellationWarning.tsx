import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { fetchCancellationCount, fetchCancelledOrders } from '../../../../services/pos/posApi';
import type { CancelledOrdersResponse } from '../../../../services/pos/types';
import { colors, formatMMK, toBurmeseNumber } from '../../theme';
import BottomSheet from '../BottomSheet';

export function useCancellationCount(id: string, fallback?: number) {
  const [record, setRecord] = useState<{ id: string; count?: number; failed?: boolean }>();
  const [version, setVersion] = useState(0);
  const retry = useCallback(() => setVersion(v => v + 1), []);
  const update = useCallback((count: number) => setRecord({ id, count }), [id]);
  useEffect(() => {
    if (!id) return;
    let current = true;
    fetchCancellationCount(id).catch(() => undefined).then(count => {
      if (!current) return;
      if (count != null) update(count);
      else setRecord(prev => ({ id, failed: true, count: prev?.id === id ? prev.count : undefined }));
    });
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') retry(); });
    return () => { current = false; subscription.remove(); };
  }, [id, version, retry, update]);
  const count = id ? (record?.id === id ? record.count : undefined) ?? fallback : undefined;
  return { count, warn: (count ?? 0) >= 2, failed: record?.id === id && record?.failed, retry, update };
}

const steps: Record<string, string> = {
  transfer_pending: 'ငွေလွှဲရန်', finance_pending: 'Finance စစ်ရန်', finance_adjustment: 'ငွေစာရင်းညှိရန်',
  packing: 'ထုပ်ရန်', finance_approved: 'ပို့ရန်', delivered: 'ပို့ပြီး',
};

function History({ customerId, update }: { customerId: string; update: (count: number) => void }) {
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<CancelledOrdersResponse | null>();
  useEffect(() => {
    let current = true;
    fetchCancelledOrders(customerId, page).then(data => {
      if (!current) return;
      if (!data.success || !data.cancelledTotals || !data.pagination) throw new Error('Missing cancellation history');
      update(data.cancelledTotals.orderCount);
      setResult(data);
    }).catch(() => { if (current) setResult(null); });
    return () => { current = false; };
  }, [customerId, page, update, version]);

  if (result === undefined) return <ActivityIndicator color={colors.primary} style={styles.row} />;
  if (!result) return <TouchableOpacity onPress={() => { setResult(undefined); setVersion(v => v + 1); }} style={styles.row}>
    <Text style={styles.retry}>စာရင်း ရယူမရပါ။ ထပ်စစ်မယ်</Text>
  </TouchableOpacity>;
  const totals = result.cancelledTotals;
  return <ScrollView key={page}>
    <Text style={styles.summary}>{totals.orderCount} စောင် · {totals.itemQuantity} ခု · {formatMMK(totals.totalAmount)}</Text>
    {!result.data.length && <Text style={styles.row}>ပယ်ဖျက်အော်ဒါ မရှိပါ</Text>}
    {result.data.map(order => {
      const info = order.cancellation;
      const by = typeof info?.by === 'object' ? info.by?.name : undefined;
      const at = info?.at ? new Date(info.at) : null;
      const date = at && !Number.isNaN(at.getTime()) ? at.toLocaleString('en-GB', { timeZone: 'Asia/Yangon' }) : info?.at;
      return <View key={order._id} style={styles.row}>
        <Text style={styles.title}>{order.orderNumber} · {formatMMK(order.finalAmount ?? 0)}</Text>
        <Text>{date ?? 'ရက်စွဲမသိ'} · {by ?? '—'}</Text>
        <Text>{steps[order.workflowStatus ?? ''] ?? order.workflowStatus} {order.deli?.number} · {order.paymentMethod} · {order.soldBy?.name ?? '—'}</Text>
        {order.ordersProducts.map((line, i) => <Text key={i}>
          {typeof line.inventoryId === 'object' ? line.inventoryId?.productName ?? '—' : '—'} × {line.quantity}
        </Text>)}
        <Text>လက်ခံငွေ {info?.confirmedAmount == null ? '—' : formatMMK(info.confirmedAmount)}</Text>
        <Text style={styles.reason}>ပယ်ဖျက်ရသည့် အကြောင်းရင်း · {info?.reason ?? '—'}</Text>
      </View>;
    })}
    {result.pagination.totalPages > 1 && <View style={styles.paging}>
      <TouchableOpacity disabled={page <= 1} onPress={() => { setResult(undefined); setPage(page - 1); }}><Text>ရှေ့သို့</Text></TouchableOpacity>
      <Text>{page} / {result.pagination.totalPages}</Text>
      <TouchableOpacity disabled={page >= result.pagination.totalPages} onPress={() => { setResult(undefined); setPage(page + 1); }}><Text>နောက်သို့</Text></TouchableOpacity>
    </View>}
  </ScrollView>;
}

type Props = {
  customerId: string; status: ReturnType<typeof useCancellationCount>;
  visible: boolean; onOpen: () => void; onClose: () => void;
};

export function CancellationWarning({ customerId, status, visible, onOpen, onClose }: Props) {
  return <>
    {status.failed && <TouchableOpacity onPress={status.retry}>
      <Text style={styles.retry}>ပယ်ဖျက်စာရင်း မစစ်နိုင်ပါ။ ထပ်စစ်မယ်</Text>
    </TouchableOpacity>}
    {status.warn && <TouchableOpacity style={styles.warning} onPress={onOpen} accessibilityRole="button">
      <Ionicons name="warning-outline" size={18} color={colors.danger} />
      <Text style={styles.label}>အော်ဒါ {toBurmeseNumber(status.count ?? 0)} ကြိမ် ပယ်ဖျက်ထားဖူးပါတယ် · ကြည့်မယ်</Text>
    </TouchableOpacity>}
    {visible && <BottomSheet visible title="ပယ်ဖျက်အော်ဒါများ" onClose={onClose}>
      <History customerId={customerId} update={status.update} />
    </BottomSheet>}
  </>;
}

const styles = StyleSheet.create({
  warning: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.dangerSoft, borderRadius: 12, padding: 12, marginTop: 8 },
  label: { flex: 1, color: colors.danger, fontWeight: '700' },
  retry: { color: colors.warning, paddingVertical: 8 },
  summary: { backgroundColor: colors.primarySoft, color: colors.primary, padding: 16, fontWeight: '700' },
  row: { padding: 16, gap: 5, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  title: { fontWeight: '700', color: colors.text },
  reason: { color: colors.danger },
  paging: { padding: 16, flexDirection: 'row', justifyContent: 'space-between' },
});
