import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '../features/pos/theme';
import { printerService } from '../services/printerService';
import { samePrinter, usePrinterStore } from '../store/printerStore';
import { toast } from '../store/toastStore';

const reconnect = async () => {
  const { savedPrinter, connectingPrinter, loss } = usePrinterStore.getState();
  if (loss !== 'lost' || !savedPrinter || connectingPrinter) return;
  try {
    if (await printerService.connect(savedPrinter)) {
      toast.success('ပရင်တာ ပြန်ချိတ်ပြီးပါပြီ');
      return;
    }
  } catch {
    // The same warning stays actionable after a failed retry.
  }
  const state = usePrinterStore.getState();
  if (state.loss === 'lost' && samePrinter(state.savedPrinter?.address, savedPrinter.address)) {
    toast.error('ပြန်ချိတ်လို့ မရပါ။ Bluetooth နဲ့ ပရင်တာ ဖွင့်ထားမထား စစ်ပါ။');
  }
};

export default function PrinterLossBanner() {
  const insets = useSafeAreaInsets();
  const printer = usePrinterStore((state) => state.loss === 'lost' ? state.savedPrinter : null);
  const connecting = usePrinterStore((state) => state.connectingPrinter);
  const dismiss = usePrinterStore((state) => state.dismissLoss);
  if (!printer) return null;

  const retrying = samePrinter(connecting?.address, printer.address);
  return (
    <View
      accessibilityLiveRegion="assertive"
      style={[styles.banner, {
        paddingTop: insets.top + 8,
        paddingLeft: insets.left + 12,
        paddingRight: insets.right + 8,
      }]}
    >
      <View style={styles.details}>
        <Ionicons name="bluetooth" color={colors.surface} size={22} />
        <View style={styles.copy}>
          <Text style={styles.title}>ပရင်တာ ချိတ်ဆက်မှု ပြတ်သွားပါပြီ</Text>
          <Text style={styles.name} numberOfLines={1}>{printer.name || printer.address}</Text>
        </View>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="ပြန်ချိတ်မယ်"
        accessibilityState={{ busy: retrying, disabled: !!connecting }}
        disabled={!!connecting}
        style={styles.retry}
        onPress={reconnect}
      >
        {retrying ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.action}>ပြန်ချိတ်မယ်</Text>}
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="သတိပေးချက် ပိတ်မယ်" onPress={dismiss} style={styles.close}>
        <Text style={styles.cross}>✕</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.danger,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    rowGap: 4,
  },
  details: { flexDirection: 'row', alignItems: 'center', flexGrow: 1, flexBasis: 195, gap: 6, paddingRight: 6 },
  copy: { flex: 1 },
  title: { fontSize: 14, color: colors.surface, fontWeight: '700' },
  name: { fontSize: 13, color: colors.surface, marginTop: 2 },
  retry: {
    borderColor: colors.surface, borderWidth: 1, borderRadius: 22, paddingHorizontal: 10,
    minWidth: 88, minHeight: 44, alignItems: 'center', justifyContent: 'center',
  },
  action: { fontSize: 13, fontWeight: '700', color: colors.surface },
  close: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cross: { fontSize: 19, color: colors.surface },
});
