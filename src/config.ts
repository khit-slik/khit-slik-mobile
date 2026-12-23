const PRODUCTION_WEB = 'https://khitslik.autoshopmm.com';
const PRODUCTION_API = 'https://khit-slik-backend-production.up.railway.app/api/v1';

function baseUrl(value: string, name: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute HTTP or HTTPS URL.`);
  }
  if (!url.hostname || !['https:', 'http:'].includes(url.protocol) || /[?#\s]/.test(value) || url.username || url.password) {
    throw new Error(`${name} must be an HTTP or HTTPS base URL without credentials, query or fragment.`);
  }
  return url;
}

// Expo inlines these literal property accesses when it bundles the app.
const web = baseUrl(process.env.EXPO_PUBLIC_WEB_APP_URL?.trim() || PRODUCTION_WEB, 'EXPO_PUBLIC_WEB_APP_URL');
const api = baseUrl(process.env.EXPO_PUBLIC_API_BASE_URL?.trim() || PRODUCTION_API, 'EXPO_PUBLIC_API_BASE_URL');

// The WebView supplies the login token for native requests. Never mix live and test hosts.
const productionWeb = web.hostname.toLowerCase() === new URL(PRODUCTION_WEB).hostname;
const productionApi = api.hostname.toLowerCase() === new URL(PRODUCTION_API).hostname;
if (productionWeb !== productionApi) {
  throw new Error('Set EXPO_PUBLIC_WEB_APP_URL and EXPO_PUBLIC_API_BASE_URL together for the same environment.');
}
if (productionApi && (web.protocol !== 'https:' || api.protocol !== 'https:')) {
  throw new Error('Production URLs must use HTTPS.');
}

export const WEB_APP_URL = web.href.replace(/\/+$/, '');
export const API_BASE_URL = api.href.replace(/\/+$/, '');

// Keep existing production logins. Encode punctuation for SecureStore's restricted key alphabet.
export const AUTH_TOKEN_KEY = API_BASE_URL === PRODUCTION_API
  ? 'authToken'
  : 'authToken.' + API_BASE_URL.replace(/[^a-zA-Z0-9.-]/g, (c) => '_' + c.charCodeAt(0).toString(16));

export const API_TIMEOUT_MS = 20000;

// Send the web app's /pos (new sale) and order edit routes to the native POS screens.
// On unless EXPO_PUBLIC_NATIVE_POS is "0": `eas update` bundles don't get the build profile's env,
// so an update published without the variable must not switch the native POS off.
export const NATIVE_POS_ENABLED = process.env.EXPO_PUBLIC_NATIVE_POS !== '0';
