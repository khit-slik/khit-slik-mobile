import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_PDF_BYTES / 3) * 4;
const CACHE_DIRECTORY = `${RNFS.CachesDirectoryPath}/report-pdf`;
const CACHE_LIFETIME_MS = 24 * 60 * 60 * 1000;
const REQUEST_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const FILENAME = /^report-[a-z]+-(?:all|[0-9]{4}-[0-9]{2}-[0-9]{2})\.pdf$/;

const DELI_FILENAME = /^KhitSilk-Deli-(cashdown|cod)-[1-9][0-9]*-[0-9]{8}-[0-9]{6}\.xlsx$/;
const nativeExport = Platform.OS === 'android'
  ? requireOptionalNativeModule<{ supportsDeliExcel?: boolean; saveAsync(requestId: string, filename: string): Promise<boolean> }>('ReportPdfExport')
  : null;

export const supportsReportPdfExport = !!nativeExport && !!requireOptionalNativeModule('ExpoSharing');

export const supportsDeliExcel = supportsReportPdfExport && nativeExport?.supportsDeliExcel === true;

export interface ReportPdfFile {
  requestId: string;
  filename: string;
  path: string;
}

type ExportRequest = {
  requestId: string;
  filename?: unknown;
  base64?: unknown;
};

type ValidatedReportPdf = { status: 'valid'; filename: string; base64: string } |
  { status: 'error' | 'too_large' };

export const validateReportPdf = (request: ExportRequest) => validateExport(request, false);
export const validateDeliExcel = (request: ExportRequest) => validateExport(request, true);

const validateExport = ({ requestId, filename, base64 }: ExportRequest, excel: boolean): ValidatedReportPdf => {
  if (typeof requestId !== 'string' || !REQUEST_ID.test(requestId) ||
    typeof filename !== 'string' || filename.length > 60 || !(excel ? DELI_FILENAME : FILENAME).test(filename) ||
    typeof base64 !== 'string') return { status: 'error' };

  if (base64.length > MAX_BASE64_LENGTH) return { status: 'too_large' };
  // Match the requested format's signature (ZIP local header or %PDF-).
  const header = excel ? /^UEsDB[A-P]/ : /^JVBERi[0123]/;
  if (!header.test(base64) || base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return { status: 'error' };

  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  if (base64.length / 4 * 3 - padding > MAX_PDF_BYTES) return { status: 'too_large' };
  return { status: 'valid', filename, base64 };
};

export const clearReportPdf = (requestId: string): Promise<void> =>
  RNFS.unlink(`${CACHE_DIRECTORY}/${requestId}`).catch(() => {});

export const cacheReportPdf = async (
  requestId: string,
  filename: string,
  base64: string,
): Promise<ReportPdfFile> => {
  const directory = `${CACHE_DIRECTORY}/${requestId}`;
  const path = `${directory}/${filename}`;
  await RNFS.mkdir(directory);
  try {
    await RNFS.writeFile(path, base64, 'base64');
    return { requestId, filename, path };
  } catch (error) {
    await clearReportPdf(requestId);
    throw error;
  }
};

export const pruneReportPdfCache = async (): Promise<void> => {
  const entries = await RNFS.readDir(CACHE_DIRECTORY).catch(() => []);
  const cutoff = Date.now() - CACHE_LIFETIME_MS;
  await Promise.all(entries.filter(({ name, mtime }) =>
    REQUEST_ID.test(name) && mtime && mtime.getTime() < cutoff
  ).map(({ name }) => clearReportPdf(name)));
};

export const saveReportPdf = async ({ requestId, filename }: ReportPdfFile): Promise<boolean> => {
  if (!nativeExport) throw new Error('PDF export is unavailable');
  return nativeExport.saveAsync(requestId, filename);
};

export const shareReportPdf = async ({ path }: ReportPdfFile): Promise<void> => {
  const sharing = await import('expo-sharing');
  if (!await sharing.isAvailableAsync()) throw new Error('File sharing is unavailable');
  const excel = path.endsWith('.xlsx');
  await sharing.shareAsync(`file://${path}`, {
    mimeType: excel ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf',
    dialogTitle: excel ? 'Excel မျှဝေမယ်' : 'PDF မျှဝေမယ်',
  });
};
