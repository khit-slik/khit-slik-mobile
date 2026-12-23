import React from 'react';
import { Modal, type ModalProps } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import PrinterLossBanner from './PrinterLossBanner';
import Toast from './Toast';

// Android modals have a separate window. The underlying navigation cannot receive taps.
export default function AppModal({ children, ...props }: ModalProps) {
  return (
    <Modal {...props}>
      <SafeAreaProvider>
        <PrinterLossBanner />
        {children}
        <Toast />
      </SafeAreaProvider>
    </Modal>
  );
}
