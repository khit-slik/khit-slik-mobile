import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ActivityIndicator,
  TouchableOpacity,
  BackHandler,
  Platform,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import type { WebViewMessageEvent, WebViewNavigation } from 'react-native-webview/lib/WebViewTypes';
import { router, useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import ReportPdfExportSheet from './ReportPdfExportSheet';
import { printerService } from '../services/printerService';
import { ReceiptGalleryPermissionError, saveReceiptPng, validateWebReceiptPng } from '../services/saveReceiptPng';
import {
  cacheReportPdf, clearReportPdf, pruneReportPdfCache, supportsReportPdfExport, validateReportPdf,
  supportsDeliExcel, validateDeliExcel, type ReportPdfFile,
} from '../services/reportPdfExport';
import { webBridge } from '../services/webBridge';
import { usePrinterStore } from '../store/printerStore';
import { useAuthStore } from '../store/authStore';
import { useShopStore } from '../store/shopStore';
import { dialog } from '../store/dialogStore';
import { toast } from '../store/toastStore';
import { useSplashStore } from '../store/splashStore';
import { printWebVoucher } from '../features/pos/printWebVoucher';
import { NATIVE_POS_ENABLED, WEB_APP_URL } from '../config';

const webAppOrigin = new URL(WEB_APP_URL).origin;

// Dev builds only: forwards the web app's console.error (with any axios request details) to the
// Metro terminal, so a failed API call inside the WebView shows its URL and status there.
const DEV_LOG_JAVASCRIPT = `
  (function() {
    function describe(a) {
      try {
        if (a && a.isAxiosError) {
          var c = a.config || {};
          return 'AxiosError ' + (c.method || '').toUpperCase() + ' ' + (c.baseURL || '') + (c.url || '') +
            ' -> ' + (a.response ? a.response.status + ' ' + JSON.stringify(a.response.data) : (a.code || '') + ' ' + a.message);
        }
        if (a instanceof Error) return a.name + ': ' + a.message;
        return typeof a === 'string' ? a : JSON.stringify(a);
      } catch (e) { return String(a); }
    }
    function post(level, args) {
      try {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'DEV_LOG', level: level, href: location.href,
          args: Array.prototype.map.call(args, describe),
        }));
      } catch (e) {}
    }
    var origError = console.error;
    console.error = function() { post('error', arguments); return origError.apply(console, arguments); };
    window.addEventListener('error', function(e) { post('error', ['Uncaught ' + e.message]); });
    window.addEventListener('load', function() { post('info', ['page loaded']); });
  })();
  true;
`;

const INJECTED_JAVASCRIPT = `
  window.isCommercialMobileApp = true;
  (function() {
    if (window.location.origin === ${JSON.stringify(webAppOrigin)}) {
      window.khitSlikReceiptImageDownload = 1;
      window.khitSlikDeliReceipt = 1;
    }
    if (${supportsReportPdfExport} && window.location.origin === ${JSON.stringify(webAppOrigin)}) {
      window.khitSlikReportPdfExport = 1;
      if (${supportsDeliExcel}) window.khitSlikDeliExcelExport = 1;
    }

    function syncAuthToken() {
      try {
        var token = localStorage.getItem('authToken');
        if (token && window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'AUTH_TOKEN_SYNC',
            token: token
          }));
        }
      } catch (e) {}
    }

    // Cashier name and receipt branding slot, for receipts printed by the native POS
    function syncWebPrefs() {
      try {
        if (!window.ReactNativeWebView) return;
        var admin = JSON.parse(localStorage.getItem('adminData') || '{}') || {};
        var slot = parseInt(localStorage.getItem('voucherReceiptLogoSlot') || '1', 10);
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'WEB_PREFS_SYNC',
          cashierName: admin.name || admin.username || null,
          receiptSlot: isNaN(slot) ? 1 : slot
        }));
      } catch (e) {}
    }

    // 1. Initial check on page load
    syncAuthToken();
    syncWebPrefs();

    // 2. Intercept localStorage.setItem when login happens
    var origSetItem = localStorage.setItem;
    localStorage.setItem = function(k, v) {
      origSetItem.apply(this, arguments);
      if (k === 'authToken') {
        syncAuthToken();
      }
      if (k === 'adminData' || k === 'voucherReceiptLogoSlot') {
        syncWebPrefs();
      }
    };

    // 3. Intercept localStorage.removeItem when logout happens
    var origRemoveItem = localStorage.removeItem;
    localStorage.removeItem = function(k) {
      origRemoveItem.apply(this, arguments);
      if (k === 'authToken' && window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'AUTH_LOGOUT'
        }));
      }
    };

    // 4. Hand the new-sale route (/pos), the order edit routes and the pre-order new/edit pages to the
    // native screens
    if (${NATIVE_POS_ENABLED} && !window.__commercialPosHooked) {
      window.__commercialPosHooked = true;
      var lastPath = null;
      // /pos/edit/:id and /pos/credit-edit/:id (the order details' Edit button), and the older
      // /orders/edit/:id and /credit-orders/edit/:id
      var EDIT_ROUTE = /^\\/(?:pos\\/(?:credit-)?edit|orders\\/edit|credit-orders\\/edit)\\/([^\\/]+)$/;
      // The pre-order list's new and edit pages go to the native pre-order screens
      var PRE_ORDER_EDIT_ROUTE = /^\\/pre-orders\\/([^\\/]+)\\/edit$/;

      function nativeScreenFor(path) {
        var editMatch = path.match(EDIT_ROUTE);
        if (editMatch) return { type: 'OPEN_NATIVE_ORDER_EDIT', orderId: decodeURIComponent(editMatch[1]) };
        if (path === '/pos') return { type: 'OPEN_NATIVE_POS' };
        var preOrderEditMatch = path.match(PRE_ORDER_EDIT_ROUTE);
        if (preOrderEditMatch) {
          return { type: 'OPEN_NATIVE_PRE_ORDER_EDIT', preOrderId: decodeURIComponent(preOrderEditMatch[1]) };
        }
        if (path === '/pre-orders/new') return { type: 'OPEN_NATIVE_PRE_ORDER' };
        return null;
      }

      function checkRoute(pushed) {
        var path = location.pathname.replace(/\\/+$/, '') || '/';
        var nativeScreen = nativeScreenFor(path);
        if (nativeScreen && window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify(nativeScreen));
          // Leave the web POS so it isn't sitting underneath when the native screen closes.
          // Only a pushed /pos entry can be undone with back(); otherwise overwrite it.
          if (pushed && lastPath) {
            history.back();
          } else {
            history.replaceState(null, '', lastPath || '/');
            window.dispatchEvent(new PopStateEvent('popstate'));
          }
          return;
        }
        lastPath = path;
      }

      // react-router navigates with pushState/replaceState, which fire no event of their own
      ['pushState', 'replaceState'].forEach(function(name) {
        var orig = history[name];
        history[name] = function() {
          var result = orig.apply(this, arguments);
          setTimeout(function() { checkRoute(name === 'pushState'); }, 0);
          return result;
        };
      });
      window.addEventListener('popstate', function() {
        setTimeout(function() { checkRoute(false); }, 0);
      });
      checkRoute(false);
    }
  })();
  true;
`;

export default function WebShell() {
  const webViewRef = useRef<any>(null);
  const isFocusedRef = useRef(false);
  // One web voucher print at a time, so a double tap doesn't print twice
  const printingVoucherRef = useRef(false);
  const savingReceiptImageRef = useRef(false);
  const [cancellationOpen, setCancellationOpen] = useState(false);
  const [purchaseDialogOpen, setPurchaseDialogOpen] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [hasError, setHasError] = useState(false);
  const reportPdfRequest = useRef<string | null>(null);
  const [reportPdf, setReportPdf] = useState<ReportPdfFile | null>(null);

  useEffect(() => {
    if (supportsReportPdfExport) void pruneReportPdfCache();
    return () => { reportPdfRequest.current = null; };
  }, []);

  // Let native screens navigate the web app
  useEffect(() => {
    const getWebView = () => webViewRef.current;
    webBridge.attach(getWebView);
    return () => webBridge.detach(getWebView);
  }, []);

  // Android hardware back handler; only while this screen is on top, so native screens get their own back
  useFocusEffect(
    useCallback(() => {
      isFocusedRef.current = true;
      if (Platform.OS !== 'android') {
        return () => {
          isFocusedRef.current = false;
        };
      }

      const onBackPress = () => {
        if (cancellationOpen && webViewRef.current) {
          webViewRef.current.injectJavaScript("window.dispatchEvent(new Event('cancellation-back')); true;");
          return true;
        }
        if (purchaseDialogOpen && webViewRef.current) {
          webViewRef.current.injectJavaScript("window.dispatchEvent(new Event('purchase-back')); true;");
          return true;
        }
        if (canGoBack && webViewRef.current) {
          webViewRef.current.goBack();
          return true;
        }
        return false;
      };

      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        onBackPress,
      );

      return () => {
        isFocusedRef.current = false;
        subscription.remove();
      };
    }, [canGoBack, purchaseDialogOpen, cancellationOpen]),
  );

  const handleNavigationStateChange = useCallback(
    (navState: WebViewNavigation) => {
      setCanGoBack(navState.canGoBack);
    },
    [],
  );

  const handleRetry = useCallback(() => {
    setHasError(false);
    webViewRef.current?.reload();
  }, []);

  // External links → system browser
  const handleShouldStartLoad = useCallback((event: { url: string; isTopFrame?: boolean }) => {
    const { url } = event;
    // Embedded frames (the how-to YouTube player) load in place; iOS asks about them too
    if (event.isTopFrame === false) {
      return true;
    }
    if (url.startsWith(WEB_APP_URL) || url.startsWith('about:')) {
      return true;
    }
    Linking.openURL(url).catch(() => {});
    return false;
  }, []);

  // WebView message bridge: Handle print requests and settings modal triggers
  const handleWebViewMessage = useCallback(async (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (!message || !message.type) return;

      switch (message.type) {
        case 'CANCELLATION_DIALOG':
          if (webAppOrigin && new URL(event.nativeEvent.url).origin === webAppOrigin &&
            typeof message.open === 'boolean') setCancellationOpen(message.open);
          break;

        case 'PURCHASE_DIALOG':
          if (webAppOrigin && new URL(event.nativeEvent.url).origin === webAppOrigin &&
            typeof message.open === 'boolean') setPurchaseDialogOpen(message.open);
          break;

        case 'SAVE_RECEIPT_IMAGE': {
          if (!isFocusedRef.current || new URL(event.nativeEvent.url).origin !== webAppOrigin ||
            typeof message.requestId !== 'string' || message.requestId.length !== 36) break;

          const { requestId } = message;
          const respond = (status: 'saved' | 'permission' | 'error') => {
            webViewRef.current?.injectJavaScript(`
              if (window.location.origin === ${JSON.stringify(webAppOrigin)}) {
                window.dispatchEvent(new CustomEvent('khit-slik:receipt-image-result', {
                  detail: ${JSON.stringify({ requestId, status })}
                }));
              }
              true;
            `);
          };
          const image = validateWebReceiptPng(message);
          if (!image || savingReceiptImageRef.current) {
            respond('error');
            break;
          }

          savingReceiptImageRef.current = true;
          try {
            await saveReceiptPng(image.base64, image.filename);
            respond('saved');
          } catch (error) {
            respond(error instanceof ReceiptGalleryPermissionError ? 'permission' : 'error');
          } finally {
            savingReceiptImageRef.current = false;
          }
          break;
        }

        case 'EXPORT_DELI_XLSX':
        case 'EXPORT_REPORT_PDF': {
          const excel = message.type === 'EXPORT_DELI_XLSX';
          if (excel && !supportsDeliExcel) break;
          if (!supportsReportPdfExport || !isFocusedRef.current ||
            !webAppOrigin || new URL(event.nativeEvent.url).origin !== webAppOrigin) break;

          const { requestId } = message;
          if (typeof requestId !== 'string' || requestId.length !== 36) break;
          const respond = (status: 'ready' | 'error' | 'busy' | 'too_large') => {
            webViewRef.current?.injectJavaScript(`
              if (window.location.origin === ${JSON.stringify(webAppOrigin)}) {
                window.dispatchEvent(new CustomEvent('khit-slik:report-pdf-result', {
                  detail: ${JSON.stringify({ requestId, status })}
                }));
              }
              true;
            `);
          };
          if (reportPdfRequest.current) {
            respond('busy');
            break;
          }
          const validated = excel ? validateDeliExcel(message) : validateReportPdf(message);
          if (validated.status !== 'valid') {
            respond(validated.status);
            break;
          }

          reportPdfRequest.current = requestId;
          try {
            const file = await cacheReportPdf(requestId, validated.filename, validated.base64);
            if (reportPdfRequest.current !== requestId) {
              await clearReportPdf(requestId);
              break;
            }
            setReportPdf(file);
            respond('ready');
          } catch {
            if (reportPdfRequest.current === requestId) {
              reportPdfRequest.current = null;
              respond('error');
            }
          }
          break;
        }

        case 'PRINT_RECEIPT': {
          const receiptData = message.data;
          try {
            await printerService.printReceipt(receiptData);
            webViewRef.current?.postMessage(
              JSON.stringify({
                type: 'PRINT_RESULT',
                success: true,
                invoiceNo: receiptData?.invoiceNo,
              })
            );
          } catch (printErr: any) {
            dialog.alert(
              'ပုံနှိပ်၍ မရပါ (Print Error)',
              printErr?.message || 'ပရင်တာချိတ်ဆက်မှုကို စစ်ဆေးပါ။'
            );
            webViewRef.current?.postMessage(
              JSON.stringify({
                type: 'PRINT_RESULT',
                success: false,
                error: printErr?.message || 'Print failed',
                invoiceNo: receiptData?.invoiceNo,
              })
            );
          }
          break;
        }

        // Order details' Print button: the web page can't print inside the WebView, so the app prints
        // the voucher on its Bluetooth printer, laid out like a native POS receipt
        case 'PRINT_VOUCHER': {
          if (!message.voucher || printingVoucherRef.current) break;
          printingVoucherRef.current = true;
          toast.info('ဘောင်ချာ ပုံနှိပ်နေပါသည်...');
          try {
            await printWebVoucher(message.voucher, {
              paymentType: message.paymentType,
              paymentMethod: message.paymentMethod,
            });
            toast.success('ပုံနှိပ်ပြီးပါပြီ');
          } catch (printErr: any) {
            if (!usePrinterStore.getState().connectedPrinter) {
              dialog.confirm({
                title: 'ပရင်တာ မချိတ်ရသေးပါ',
                message: 'ဘောင်ချာ ထုတ်ရန် Bluetooth ပရင်တာကို အရင်ချိတ်ပါ။',
                confirmText: 'ပရင်တာ ချိတ်မယ်',
                onConfirm: () => router.push('/printer'),
              });
            } else {
              dialog.alert('ပုံနှိပ်၍ မရပါ (Print Error)', printErr?.message || 'ပရင်တာချိတ်ဆက်မှုကို စစ်ဆေးပါ။');
            }
          } finally {
            printingVoucherRef.current = false;
          }
          break;
        }

        case 'OPEN_NATIVE_POS': {
          // Ignore repeats while the native POS is already open
          if (isFocusedRef.current) {
            router.push('/pos');
          }
          break;
        }

        case 'OPEN_NATIVE_ORDER_EDIT': {
          // Ignore repeats while a native screen is already open
          if (isFocusedRef.current && typeof message.orderId === 'string' && message.orderId) {
            router.push({ pathname: '/order-edit/[id]', params: { id: message.orderId } });
          }
          break;
        }

        case 'OPEN_NATIVE_PRE_ORDER': {
          if (isFocusedRef.current) router.push('/pre-order');
          break;
        }

        case 'OPEN_NATIVE_PRE_ORDER_EDIT': {
          if (isFocusedRef.current && typeof message.preOrderId === 'string' && message.preOrderId) {
            router.push({ pathname: '/pre-order-edit/[id]', params: { id: message.preOrderId } });
          }
          break;
        }

        case 'OPEN_PRINTER_SETTINGS': {
          if (isFocusedRef.current) router.push('/printer');
          break;
        }

        // The web header's bell opens the app's notifications screen
        case 'OPEN_NOTIFICATIONS': {
          if (isFocusedRef.current) router.push('/notifications');
          break;
        }

        case 'GET_PRINTER_STATUS': {
          const state = usePrinterStore.getState();
          webViewRef.current?.postMessage(
            JSON.stringify({
              type: 'PRINTER_STATUS',
              connected: !!state.connectedPrinter,
              printer: state.connectedPrinter,
              paperWidth: state.paperWidth,
            })
          );
          break;
        }

        case 'AUTH_TOKEN_SYNC': {
          if (message.token) {
            useAuthStore.getState().setToken(message.token);
          }
          break;
        }

        case 'AUTH_LOGOUT': {
          useAuthStore.getState().logout();
          break;
        }

        case 'WEB_PREFS_SYNC': {
          useAuthStore.getState().setUserName(message.cashierName || null);
          if (typeof message.receiptSlot === 'number') {
            useShopStore.getState().setReceiptSlot(message.receiptSlot);
          }
          break;
        }

        case 'DEV_LOG': {
          if (__DEV__) console.log(`[WebView ${message.level}] ${message.href}\n  ${(message.args || []).join(' ')}`);
          break;
        }

        default:
          break;
      }
    } catch {
      // Ignore non-JSON messages
    }
  }, []);

  // Initial full-screen spinner
  const renderLoading = () => (
    <View style={styles.loadingContainer}>
      <ActivityIndicator size="large" color="#1e1b4b" />
    </View>
  );

  if (hasError) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.errorContainer}>
          <Ionicons name="cloud-offline-outline" size={56} color="#64748b" style={styles.errorIcon} />
          <Text style={styles.errorTitle}>ချိတ်ဆက်မှု မအောင်မြင်ပါ</Text>
          <Text style={styles.errorMessage}>
            အင်တာနက် ချိတ်ဆက်မှုကို စစ်ဆေးပြီး ထပ်မံကြိုးစားပါ။
          </Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={handleRetry}
            activeOpacity={0.8}
          >
            <Text style={styles.retryButtonText}>ပြန်လည်ကြိုးစားမည် (Retry)</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
      <WebView
        ref={webViewRef}
        source={{ uri: WEB_APP_URL }}
        style={styles.webView}

        // Core JS & Storage
        javaScriptEnabled={true}
        domStorageEnabled={true}
        sharedCookiesEnabled={true}
        thirdPartyCookiesEnabled={true}

        // Injected client flag
        injectedJavaScript={INJECTED_JAVASCRIPT}
        injectedJavaScriptBeforeContentLoaded={__DEV__ ? DEV_LOG_JAVASCRIPT : undefined}

        // Message bridge
        onMessage={handleWebViewMessage}

        // Caching & Performance
        cacheEnabled={true}
        cacheMode="LOAD_DEFAULT"

        // Security & Compatibility
        mixedContentMode="compatibility"
        allowFileAccess={true}
        originWhitelist={['https://*', 'http://*']}
        setSupportMultipleWindows={false}

        // Media: the how-to videos play inline and can go full screen
        allowsFullscreenVideo={true}
        allowsInlineMediaPlayback={true}

        // UX & Navigation
        onLoadStart={() => { setPurchaseDialogOpen(false); setCancellationOpen(false); }}
        pullToRefreshEnabled={!purchaseDialogOpen && !cancellationOpen}
        allowsBackForwardNavigationGestures={!purchaseDialogOpen && !cancellationOpen}
        onNavigationStateChange={handleNavigationStateChange}
        onShouldStartLoadWithRequest={handleShouldStartLoad}

        // The first page is up (or failed): the splash screen can leave
        onLoadEnd={useSplashStore.getState().markWebReady}

        // Error handling
        onError={() => setHasError(true)}
        startInLoadingState={true}
        renderLoading={renderLoading}
      />
      {reportPdf && (
        <ReportPdfExportSheet file={reportPdf} onClose={(retainFile) => {
          setReportPdf(null);
          reportPdfRequest.current = null;
          if (!retainFile) void clearReportPdf(reportPdf.requestId);
        }} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  webView: {
    flex: 1,
  },
  loadingContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    backgroundColor: '#ffffff',
  },
  errorIcon: {
    fontSize: 56,
    marginBottom: 16,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1e293b',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 15,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 28,
  },
  retryButton: {
    backgroundColor: '#1e1b4b',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 999,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  retryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
});
