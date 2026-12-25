import RNFS from 'react-native-fs';
import { cacheReportPdf, pruneReportPdfCache, validateDeliExcel, validateReportPdf } from '../reportPdfExport';

jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));
jest.mock('react-native-fs', () => ({
  CachesDirectoryPath: '/cache',
  mkdir: jest.fn(),
  readDir: jest.fn(),
  unlink: jest.fn(),
  writeFile: jest.fn(),
}));

const requestId = '38579749-334c-4337-900d-008077480eca';
const filename = 'report-overall-2026-11-30.pdf';
const base64 = 'JVBERi0xLjQK'; // %PDF-1.4 followed by a newline
const request = { requestId, filename, base64 };
const directory = `/cache/report-pdf/${requestId}`;

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(RNFS.mkdir).mockResolvedValue(undefined);
  jest.mocked(RNFS.unlink).mockResolvedValue(undefined);
  jest.mocked(RNFS.writeFile).mockResolvedValue(undefined);
});

describe('validateReportPdf', () => {
  it.each([filename, 'report-statistics-all.pdf', 'report-statistics-2026-12-23.pdf'])(
    'accepts the web report %s',
    (name) => {
      expect(validateReportPdf({ ...request, filename: name })).toEqual({ status: 'valid', filename: name, base64 });
    },
  );

  it.each([
    { requestId: '../../../../outside-cache' },
    { filename: 'report-../other.pdf' },
    { filename: 'report-overall-2026-11-30.png' },
    { base64: 'QUJDREVGR0g=' },
    { base64: 'JVBERi0x.Lj=' },
  ])('rejects invalid bridge fields %j', (fields) => {
    expect(validateReportPdf({ ...request, ...fields })).toEqual({ status: 'error' });
  });

  it('checks the decoded file size even when two sizes have the same encoded length', () => {
    const encodedLength = Math.ceil(10 * 1024 * 1024 / 3) * 4;
    const data = base64.padEnd(encodedLength - 2, 'A');
    expect(validateReportPdf({ ...request, base64: `${data}==` }).status).toBe('valid');
    expect(validateReportPdf({ ...request, base64: `${data}A=` }).status).toBe('too_large');
  });
});

describe('report PDF cache', () => {
  it('writes the bytes into a separate cache directory for each export', async () => {
    await expect(cacheReportPdf(requestId, filename, base64)).resolves.toEqual({
      requestId, filename, path: `${directory}/${filename}`,
    });
    expect(RNFS.mkdir).toHaveBeenCalledWith(directory);
    expect(RNFS.writeFile).toHaveBeenCalledWith(`${directory}/${filename}`, base64, 'base64');
  });

  it('removes the cache directory if the file write fails', async () => {
    jest.mocked(RNFS.writeFile).mockRejectedValueOnce(new Error('disk full'));
    await expect(cacheReportPdf(requestId, filename, base64)).rejects.toThrow('disk full');
    expect(RNFS.unlink).toHaveBeenCalledWith(directory);
  });

  it('prunes expired exports and leaves recent ones available for sharing', async () => {
    const entry = (name: string, mtime: Date): Awaited<ReturnType<typeof RNFS.readDir>>[number] => ({
      name, mtime, path: `/cache/report-pdf/${name}`, size: 0, ctime: mtime,
      isFile: () => false, isDirectory: () => true,
    });
    jest.mocked(RNFS.readDir).mockResolvedValueOnce([
      entry(requestId, new Date(Date.now() - 25 * 60 * 60 * 1000)),
      entry('48379749-334c-4337-900d-008077480eca', new Date()),
    ]);
    await pruneReportPdfCache();
    expect(RNFS.unlink).toHaveBeenCalledTimes(1);
    expect(RNFS.unlink).toHaveBeenCalledWith(directory);
  });
});

it('accepts only scoped Deli workbook names and never mixes up the PDF and Excel paths', () => {
  const file = { requestId, filename: 'KhitSilk-Deli-cashdown-1-20261225-151230.xlsx', base64: 'UEsDBAoAAAAA' };
  expect(validateDeliExcel(file).status).toBe('valid');
  expect(validateReportPdf(file).status).toBe('error');
  expect(validateDeliExcel({ ...file, base64 }).status).toBe('error');
  expect(validateDeliExcel({ ...file, filename: '../' + file.filename }).status).toBe('error');
  expect(validateDeliExcel({ ...file, requestId: '../' }).status).toBe('error');
});
