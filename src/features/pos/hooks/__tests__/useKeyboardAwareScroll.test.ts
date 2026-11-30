import { computeScrollAdjustment } from '../useKeyboardAwareScroll';

describe('computeScrollAdjustment', () => {
  it('returns null when the input is already inside the visible scroll bounds', () => {
    expect(
      computeScrollAdjustment({
        scrollTop: 100,
        scrollHeight: 300,
        inputTop: 150,
        inputHeight: 48,
        currentOffset: 40,
      }),
    ).toBeNull();
  });

  it('scrolls down when the input bottom extends past the visible bottom margin', () => {
    expect(
      computeScrollAdjustment({
        scrollTop: 100,
        scrollHeight: 250,
        inputTop: 310,
        inputHeight: 50,
        currentOffset: 20,
        margin: 16,
      }),
    ).toBe(46);
  });

  it('scrolls up when the input top extends above the visible top margin', () => {
    expect(
      computeScrollAdjustment({
        scrollTop: 100,
        scrollHeight: 250,
        inputTop: 90,
        inputHeight: 44,
        currentOffset: 80,
        margin: 16,
      }),
    ).toBe(54);
  });

  it('clamps upward scroll at zero', () => {
    expect(
      computeScrollAdjustment({
        scrollTop: 100,
        scrollHeight: 250,
        inputTop: 60,
        inputHeight: 44,
        currentOffset: 10,
        margin: 16,
      }),
    ).toBe(0);
  });
});
