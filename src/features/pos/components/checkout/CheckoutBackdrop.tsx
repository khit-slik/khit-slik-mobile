import React, { useCallback } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';

export default function CheckoutBackdrop() {
  // Keep checkout open on Android Back, including a second press after the keyboard hides.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        Keyboard.dismiss();
        return true;
      });
      return () => subscription.remove();
    }, []),
  );

  return <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={Keyboard.dismiss} />;
}
