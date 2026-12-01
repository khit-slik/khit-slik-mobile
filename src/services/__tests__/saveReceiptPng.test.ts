import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { ReceiptGalleryPermissionError, saveReceiptPng, validateWebReceiptPng } from '../saveReceiptPng';

jest.mock('react-native', () => {
  const actual = jest.requireActual('react-native');
  return Object.defineProperty(Object.create(actual), 'Platform', {
    value: { ...actual.Platform, OS: 'android', Version: 34 },
  });
});
jest.mock('expo-media-library', () => ({
  Asset: { create: jest.fn() },
  requestPermissionsAsync: jest.fn(),
}));
jest.mock('react-native-fs', () => ({
  TemporaryDirectoryPath: '/tmp',
  mkdir: jest.fn().mockResolvedValue(undefined),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
}));

const request = {
  requestId: 'acccda0a-238b-4429-ac2f-e74a048a6fcb',
  filename: 'Receipt-ORDER-003.png',
  base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
};

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(Platform, { OS: 'android', Version: 34 });
});

it('validates receipt images and rejects invalid filenames, IDs, and image data', () => {
  expect(validateWebReceiptPng(request)).toEqual({ filename: request.filename, base64: request.base64 });
  expect(validateWebReceiptPng({ ...request, filename: 'Receipt-../bad.png' })).toBeNull();
  expect(validateWebReceiptPng({ ...request, requestId: 'invalid' })).toBeNull();
  expect(validateWebReceiptPng({ ...request, base64: 'JVBERi0xLjQK' })).toBeNull();
  expect(validateWebReceiptPng({ ...request, base64: request.base64 + 'A'.repeat(14_000_000) })).toBeNull();
});

it('copies the PNG into Gallery and removes the temporary directory', async () => {
  (Asset.create as jest.Mock).mockResolvedValue({});
  await saveReceiptPng(request.base64, request.filename);
  expect(requestPermissionsAsync).not.toHaveBeenCalled();
  const [[directory]] = (RNFS.mkdir as jest.Mock).mock.calls;
  expect(directory).toMatch(/^\/tmp\/receipt-/);
  expect(RNFS.writeFile).toHaveBeenCalledWith(`${directory}/${request.filename}`, request.base64, 'base64');
  expect(Asset.create).toHaveBeenCalledWith(`file://${directory}/${request.filename}`);
  expect(RNFS.unlink).toHaveBeenCalledWith(directory);
});

it('asks for write permission on iOS and reports denial before writing', async () => {
  Object.assign(Platform, { OS: 'ios' });
  (requestPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
  await expect(saveReceiptPng(request.base64, request.filename)).rejects.toBeInstanceOf(ReceiptGalleryPermissionError);
  expect(requestPermissionsAsync).toHaveBeenCalledWith(true, []);
  expect(RNFS.writeFile).not.toHaveBeenCalled();
});

it('cleans up the temporary file when Gallery import fails', async () => {
  (Asset.create as jest.Mock).mockRejectedValue(new Error('Gallery write failed'));
  await expect(saveReceiptPng(request.base64, request.filename)).rejects.toThrow('Gallery write failed');
  const [[directory]] = (RNFS.mkdir as jest.Mock).mock.calls;
  expect(RNFS.unlink).toHaveBeenCalledWith(directory);
});
