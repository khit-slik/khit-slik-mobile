import React, { useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Freight, FreightStatus } from '../../../../services/freight';
import { colors } from '../../theme';

const options = [
  { status: null, label: 'မရွေးထား' },
  { status: 'collect', label: 'ကုန်ကြွေး' },
  { status: 'prepaid', label: 'ရှင်းပြီး' },
] as const;

interface Props {
  form: Required<Freight> & {
    setFreightStatus: (status: FreightStatus) => void;
    setFreightAmount: (amount: number) => void;
  };
  onFieldFocus: (input: TextInput | null) => void;
  onFieldBlur: (input: TextInput | null) => void;
}

export default function FreightField({ form, onFieldFocus, onFieldBlur }: Props) {
  const [open, setOpen] = useState(false);
  const input = useRef<TextInput>(null);
  const selected = options.find(({ status }) => form.freightStatus === status);
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="combobox"
        accessibilityLabel="တန်ဆာခ"
        accessibilityState={{ expanded: open }}
        accessibilityValue={{ text: selected?.label }}
        onPress={() => { Keyboard.dismiss(); setOpen(!open); }}
        style={styles.field}
      >
        <Text style={styles.text}>{selected?.label}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </Pressable>
      {open && options.map(({ status, label }) => (
        <Pressable
          key={label}
          accessibilityRole="radio"
          accessibilityState={{ checked: status === form.freightStatus }}
          style={[styles.field, status === form.freightStatus && styles.selected]}
          onPress={() => { form.setFreightStatus(status); setOpen(false); }}
        >
          <Text style={styles.text}>{label}</Text>
          {status === form.freightStatus && <Ionicons name="checkmark" color={colors.primary} size={18} />}
        </Pressable>
      ))}
      {form.freightStatus === 'prepaid' && (
        <View style={styles.field}>
          <TextInput
            ref={input}
            accessibilityLabel="တန်ဆာခ ပမာဏ"
            style={[styles.text, styles.input]}
            keyboardType="number-pad"
            placeholder="0"
            placeholderTextColor={colors.textFaint}
            value={form.freightAmount ? String(form.freightAmount) : ''}
            onChangeText={(text) => { if (/^\d*$/.test(text)) form.setFreightAmount(Number(text)); }}
            onFocus={() => onFieldFocus(input.current)}
            onBlur={() => onFieldBlur(input.current)}
          />
          <Text style={styles.text}>ကျပ်</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  field: {
    minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, borderWidth: 1, borderRadius: 14, borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  text: { color: colors.text, fontSize: 15, fontWeight: '700' },
  input: { flex: 1, paddingVertical: 13 },
});
