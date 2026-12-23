const originalEnv = process.env;
const testWeb = 'http://192.168.1.100:5173';
const testApi = 'http://192.168.1.100:5000/api/v1';

afterEach(() => {
  process.env = originalEnv;
});

function loadConfig(web?: string, api?: string) {
  process.env = { ...originalEnv };
  delete process.env.EXPO_PUBLIC_WEB_APP_URL;
  delete process.env.EXPO_PUBLIC_API_BASE_URL;
  if (web !== undefined) process.env.EXPO_PUBLIC_WEB_APP_URL = web;
  if (api !== undefined) process.env.EXPO_PUBLIC_API_BASE_URL = api;
  let config!: typeof import('../config');
  jest.isolateModules(() => {
    config = jest.requireActual('../config');
  });
  return config;
}

it('keeps the production URLs and saved login when neither URL is overridden', () => {
  expect(loadConfig()).toMatchObject({
    WEB_APP_URL: 'https://khitslik.autoshopmm.com',
    API_BASE_URL: 'https://khit-slik-backend-production.up.railway.app/api/v1',
    AUTH_TOKEN_KEY: 'authToken',
  });
});

it('uses both overrides, normalizes trailing slashes and isolates saved logins per API', () => {
  const config = loadConfig(` ${testWeb}/`, `${testApi}/// `);
  expect(config.WEB_APP_URL).toBe(testWeb);
  expect(config.API_BASE_URL).toBe(testApi);
  expect(config.AUTH_TOKEN_KEY).toMatch(/^authToken\.[\w.-]+$/);
  expect(config.AUTH_TOKEN_KEY).toBe(loadConfig(testWeb, testApi).AUTH_TOKEN_KEY);
  expect(config.AUTH_TOKEN_KEY).not.toBe(loadConfig(testWeb, testApi.replace('5000', '5001')).AUTH_TOKEN_KEY);
});

it('rejects mixing production and testing even when both values are provided', () => {
  const production = loadConfig();
  expect(() => loadConfig(testWeb)).toThrow(/together/);
  expect(() => loadConfig(undefined, testApi)).toThrow(/together/);
  expect(() => loadConfig(testWeb, production.API_BASE_URL)).toThrow(/together/);
  expect(() => loadConfig(production.WEB_APP_URL, testApi)).toThrow(/together/);
  expect(() => loadConfig(production.WEB_APP_URL.replace('https:', 'http:'))).toThrow(/HTTPS/);
});

it.each(['bad-url', 'file:///api', 'https://user:password@host/api', testApi + '?foo=1', testApi + '#fragment'])(
  'rejects invalid API base %s',
  (url) => expect(() => loadConfig(testWeb, url)).toThrow(/EXPO_PUBLIC_API_BASE_URL/),
);
