import { useCallback, useEffect, useRef } from 'react';
import {
  Keyboard,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  TextInput,
  View,
} from 'react-native';

export interface ScrollAdjustmentInput {
  scrollTop: number;
  scrollHeight: number;
  inputTop: number;
  inputHeight: number;
  currentOffset: number;
  margin?: number;
}

/**
 * Pure helper that computes the next vertical scroll offset so the focused input
 * stays inside the visible scroll viewport. Returns null when no scroll is needed.
 */
export function computeScrollAdjustment({
  scrollTop,
  scrollHeight,
  inputTop,
  inputHeight,
  currentOffset,
  margin = 16,
}: ScrollAdjustmentInput): number | null {
  if (scrollHeight <= 0 || inputHeight <= 0) return null;

  const visibleTop = scrollTop + margin;
  const visibleBottom = scrollTop + scrollHeight - margin;
  const inputBottom = inputTop + inputHeight;

  if (inputBottom > visibleBottom) {
    const delta = inputBottom - visibleBottom;
    return Math.max(0, currentOffset + delta);
  }

  if (inputTop < visibleTop) {
    const delta = visibleTop - inputTop;
    return Math.max(0, currentOffset - delta);
  }

  return null;
}

type MeasurableNode = Pick<TextInput | View, 'measureInWindow'>;

interface Options {
  enabled?: boolean;
  margin?: number;
}

/**
 * Scrolls the active TextInput into view inside its own ScrollView when focus,
 * keyboard height, layout, or multiline content size changes push it outside
 * the visible scroll bounds.
 */
export function useKeyboardAwareScroll({ enabled = true, margin = 16 }: Options = {}) {
  const scrollViewRef = useRef<ScrollView>(null);
  const scrollOffsetRef = useRef(0);
  const lastViewportHeightRef = useRef(0);
  const activeNodeRef = useRef<MeasurableNode | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const scrollFocusedIntoView = useCallback(
    (animated = true) => {
      if (!enabled) return;
      const scrollNode = scrollViewRef.current;
      const inputNode = activeNodeRef.current;
      if (!scrollNode || !inputNode) return;

      const measurableScroll = scrollNode as unknown as Partial<MeasurableNode>;
      if (typeof measurableScroll.measureInWindow !== 'function') return;

      measurableScroll.measureInWindow((_sx: number, scrollTop: number, _sw: number, scrollHeight: number) => {
        if (!scrollHeight || activeNodeRef.current !== inputNode) return;
        inputNode.measureInWindow((_ix: number, inputTop: number, _iw: number, inputHeight: number) => {
          if (!inputHeight || activeNodeRef.current !== inputNode) return;
          const targetOffset = computeScrollAdjustment({
            scrollTop,
            scrollHeight,
            inputTop,
            inputHeight,
            currentOffset: scrollOffsetRef.current,
            margin,
          });
          if (targetOffset !== null) {
            scrollViewRef.current?.scrollTo({ y: targetOffset, animated });
          }
        });
      });
    },
    [enabled, margin],
  );

  const scheduleScroll = useCallback(
    (delayMs = 60, animated = true) => {
      clearPendingTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        scrollFocusedIntoView(animated);
      }, delayMs);
    },
    [clearPendingTimer, scrollFocusedIntoView],
  );

  useEffect(() => {
    if (!enabled) {
      clearPendingTimer();
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const showSub = Keyboard.addListener(showEvent, () => {
      scheduleScroll(80, true);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      clearPendingTimer();
    });

    return () => {
      showSub.remove();
      hideSub.remove();
      clearPendingTimer();
    };
  }, [enabled, scheduleScroll, clearPendingTimer]);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
  }, []);

  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (lastViewportHeightRef.current > 0 && nextHeight !== lastViewportHeightRef.current && activeNodeRef.current) {
        scheduleScroll(40, true);
      }
      lastViewportHeightRef.current = nextHeight;
    },
    [scheduleScroll],
  );

  const onFieldFocus = useCallback(
    (node: MeasurableNode | null) => {
      activeNodeRef.current = node;
      scheduleScroll(80, true);
    },
    [scheduleScroll],
  );

  const onFieldBlur = useCallback((node: MeasurableNode | null) => {
    if (activeNodeRef.current === node) {
      activeNodeRef.current = null;
    }
  }, []);

  const onFieldContentSizeChange = useCallback(
    (node: MeasurableNode | null) => {
      if (node && activeNodeRef.current === node) {
        scheduleScroll(30, false);
      }
    },
    [scheduleScroll],
  );

  return {
    scrollViewRef,
    scrollViewProps: {
      onScroll,
      onLayout,
      scrollEventThrottle: 16 as const,
    },
    onFieldFocus,
    onFieldBlur,
    onFieldContentSizeChange,
    scrollFocusedIntoView,
  };
}
