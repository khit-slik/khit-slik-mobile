import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';

const MAX_PNG_BYTES = 10 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_PNG_BYTES / 3) * 4;
const REQUEST_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const FILENAME = /^Receipt-[^\\/:*?"<>|\x00-\x1f]+\.png$/;
let sequence = 0;

export class ReceiptGalleryPermissionError extends Error {}

export const validateWebReceiptPng = ({ requestId, filename, base64 }: {
  requestId?: unknown;
  filename?: unknown;
  base64?: unknown;
}) => {
  if (typeof requestId !== 'string' || !REQUEST_ID.test(requestId) ||
    typeof filename !== 'string' || filename.length > 150 || !FILENAME.test(filename) ||
    typeof base64 !== 'string' || base64.length > MAX_BASE64_LENGTH ||
    base64.length % 4 !== 0 || !base64.startsWith('iVBORw0KGgoAAAANSUhEUg') ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  if (base64.length / 4 * 3 - padding > MAX_PNG_BYTES) return null;
  return { filename, base64 };
};

export const saveReceiptPng = async (base64: string, filename: string) => {
  if (Platform.OS === 'ios' || (Platform.OS === 'android' && Platform.Version < 30)) {
    const { granted } = await requestPermissionsAsync(true, []);
    if (!granted) throw new ReceiptGalleryPermissionError('ဘောင်ချာပုံ သိမ်းရန် Photos / Gallery ခွင့်ပြုချက် လိုပါတယ်။');
  }

  const directory = `${RNFS.TemporaryDirectoryPath}/receipt-${Date.now()}-${++sequence}`;
  const path = `${directory}/${filename}`;
  await RNFS.mkdir(directory);
  try {
    await RNFS.writeFile(path, base64, 'base64');
    await Asset.create(`file://${path}`);
  } finally {
    // The Photos/Gallery copy is independent of the temporary file.
    await RNFS.unlink(directory).catch(() => {});
  }
};
