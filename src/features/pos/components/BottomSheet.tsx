import React, { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import Toast from '../../../components/Toast';
import { colors } from '../theme';

interface Props {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  // Extra actions shown next to the close button
  headerRight?: React.ReactNode;
  // Share of the screen the sheet may take
  maxHeight?: `${number}%`;
}

const COMPACT_AVAILABLE_HEIGHT = 260;

export default function BottomSheet({
  visible,
  title,
  onClose,
  children,
  footer,
  headerRight,
  maxHeight = '85%',
}: Props) {
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const wasVisibleRef = useRef(visible);

  useEffect(() => {
    if (wasVisibleRef.current && !visible) {
      Keyboard.dismiss();
    }
    wasVisibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    if (!visible) return;

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible]);

  const handleClose = () => {
    Keyboard.dismiss();
    setKeyboardHeight(0);
    onClose();
  };

  const handleBackdropLayout = (event: LayoutChangeEvent) => {
    setContainerHeight(event.nativeEvent.layout.height);
  };

  const activeKeyboardHeight = visible ? keyboardHeight : 0;
  const keyboardVisible = activeKeyboardHeight > 0;
  const topInset = insets.top + 8;
  const availableHeight =
    containerHeight > 0 ? Math.max(containerHeight - activeKeyboardHeight - topInset, 0) : 0;
  const compact = keyboardVisible && availableHeight > 0 && availableHeight < COMPACT_AVAILABLE_HEIGHT;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose} statusBarTranslucent>
      <KeyboardAvoidingView
        style={[styles.backdrop, { paddingTop: topInset }]}
        behavior="padding"
        enabled={visible}
        onLayout={handleBackdropLayout}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />
        <View
          style={[
            styles.sheet,
            {
              maxHeight: keyboardVisible ? '100%' : maxHeight,
              // Account for bottom safe area once: when the keyboard is open,
              // KeyboardAvoidingView's bottom padding already clears the bottom inset.
              paddingBottom: keyboardVisible ? (compact ? 8 : 12) : insets.bottom + 12,
            },
          ]}
        >
          <View style={[styles.handle, compact && styles.handleCompact]} />
          <View style={[styles.header, compact && styles.headerCompact]}>
            <Text style={styles.title}>{title}</Text>
            {headerRight}
            <TouchableOpacity onPress={handleClose} style={styles.closeButton} hitSlop={10}>
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <View style={styles.body}>{children}</View>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
        {/* Modals cover the root toast on Android, so the sheet shows its own */}
        <Toast />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 8,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.borderSoft,
    marginBottom: 8,
  },
  handleCompact: {
    marginBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  headerCompact: {
    paddingBottom: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    flex: 1,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  closeText: {
    fontSize: 14,
    color: colors.textMuted,
    fontWeight: '700',
  },
  body: {
    flexShrink: 1,
  },
  footer: {
    flexShrink: 0,
  },
});
