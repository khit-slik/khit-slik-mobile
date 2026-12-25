import React, { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import BottomSheet from '../features/pos/components/BottomSheet';
import { colors } from '../features/pos/theme';
import { saveReportPdf, shareReportPdf, type ReportPdfFile } from '../services/reportPdfExport';
import { toast } from '../store/toastStore';

interface Props {
  file: ReportPdfFile;
  onClose: (retainFile: boolean) => void;
}

export default function ReportPdfExportSheet({ file, onClose }: Props) {
  const format = file.filename.endsWith('.xlsx') ? 'Excel' : 'PDF';
  const running = useRef(false);
  const [action, setAction] = useState<'save' | 'share' | null>(null);
  const [error, setError] = useState('');

  const perform = async (nextAction: 'save' | 'share') => {
    if (running.current) return;
    running.current = true;
    setError('');
    setAction(nextAction);
    try {
      if (nextAction === 'save') {
        if (!await saveReportPdf(file)) return;
        onClose(false);
        toast.success(`${format} သိမ်းပြီးပါပြီ`);
      } else {
        await shareReportPdf(file);
        onClose(true);
      }
    } catch {
      setError(nextAction === 'save'
        ? `${format} ဖိုင် သိမ်းလို့မရပါ။ နေရာတစ်ခု ရွေးပြီး ထပ်စမ်းပါ။`
        : `${format} ဖိုင် မျှဝေလို့မရပါ။ ထပ်စမ်းပါ။`);
    } finally {
      running.current = false;
      setAction(null);
    }
  };

  const dismiss = () => {
    if (!running.current) onClose(false);
  };

  return (
    <BottomSheet visible title={format === "Excel" ? "Deli စာရင်း (Excel)" : "PDF အစီရင်ခံစာ"} onClose={dismiss}>
      <View style={styles.content}>
        <Text style={styles.filename}>{file.filename}</Text>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <View style={styles.actions}>
          <TouchableOpacity accessibilityRole="button" disabled={action !== null}
            onPress={() => void perform('save')} style={[styles.button, styles.primary, action !== null && styles.disabled]}>
            {action === 'save'
              ? <ActivityIndicator size="small" color="#fff" />
              : <Ionicons name="download-outline" size={19} color="#fff" />}
            <Text style={styles.primaryText}>ဖိုင်သိမ်းမယ်</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" disabled={action !== null}
            onPress={() => void perform('share')} style={[styles.button, styles.secondary, action !== null && styles.disabled]}>
            {action === 'share'
              ? <ActivityIndicator size="small" color={colors.primary} />
              : <Ionicons name="share-social-outline" size={19} color={colors.primary} />}
            <Text style={styles.secondaryText}>မျှဝေမယ်</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity accessibilityRole="button" disabled={action !== null} onPress={dismiss}
          style={[styles.button, action !== null && styles.disabled]}>
          <Text style={styles.cancelText}>မလုပ်တော့ပါ</Text>
        </TouchableOpacity>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 16, gap: 12 },
  filename: { color: colors.text, fontSize: 14, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    borderRadius: 24,
  },
  primary: { flexGrow: 1, backgroundColor: colors.primary },
  secondary: { flexGrow: 1, borderWidth: 1, borderColor: colors.primary },
  disabled: { opacity: 0.65 },
  primaryText: { color: '#fff', fontWeight: '700' },
  secondaryText: { color: colors.primary, fontWeight: '700' },
  cancelText: { color: colors.textMuted, fontWeight: '600' },
});
