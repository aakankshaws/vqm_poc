const { decimalPlaces, roundHalfUp, parseEntry, valuate, formatValue } = require('../srv/lib/valuation');

describe('rule 4.4 no. 4: quantitative valuation', () => {
  test('example from the rule: 0.02904 with limits 0.0285-0.0305 -> 0.0290 -> Pass', () => {
    const r = valuate(0.02904, 0.0285, 0.0305);
    expect(r.decimals).toBe(4);
    expect(r.rounded).toBe(0.029);
    expect(formatValue(r.rounded, r.decimals)).toBe('0.0290');
    expect(r.valuation).toBe('Pass');
  });

  test('limits themselves pass', () => {
    expect(valuate(0.0285, 0.0285, 0.0305).valuation).toBe('Pass');
    expect(valuate(0.0305, 0.0285, 0.0305).valuation).toBe('Pass');
  });

  test('rounding decides, not the raw value', () => {
    // 0.03054 is above the upper limit, but rounds to 0.0305
    expect(valuate(0.03054, 0.0285, 0.0305).valuation).toBe('Pass');
    // 0.03055 rounds up to 0.0306
    expect(valuate(0.03055, 0.0285, 0.0305).valuation).toBe('Fail');
    // 0.02845 rounds up to 0.0285 (a binary rounding error would give 0.0284)
    expect(valuate(0.02845, 0.0285, 0.0305).valuation).toBe('Pass');
    expect(valuate(0.02844, 0.0285, 0.0305).valuation).toBe('Fail');
  });

  test('outside the limits -> Fail', () => {
    expect(valuate(0.0284, 0.0285, 0.0305).valuation).toBe('Fail');
    expect(valuate(0.031, 0.0285, 0.0305).valuation).toBe('Fail');
  });

  test('decimals come from the limit with more decimals', () => {
    expect(valuate(10.04, 9.5, 10.25).decimals).toBe(2);
    expect(valuate(10.04, 9.5, 10.25).rounded).toBe(10.04);
  });

  test('integer limits round to whole numbers', () => {
    expect(valuate(57.4, 58, 62).valuation).toBe('Fail'); // -> 57
    expect(valuate(57.6, 58, 62).valuation).toBe('Pass'); // -> 58
  });

  test('negative values and limits', () => {
    expect(valuate(-0.0149, -0.015, -0.01).valuation).toBe('Pass'); // -> -0.015
    expect(valuate(-0.0156, -0.015, -0.01).valuation).toBe('Fail'); // -> -0.016
  });

  test('one-sided limits', () => {
    expect(valuate(100, 50, null).valuation).toBe('Pass');
    expect(valuate(49.4, 50, null).valuation).toBe('Fail'); // -> 49
    expect(valuate(-5, null, 0.5).valuation).toBe('Pass');
    expect(valuate(0.54, null, 0.5).valuation).toBe('Pass'); // -> 0.5
    expect(valuate(0.56, null, 0.5).valuation).toBe('Fail'); // -> 0.6
  });

  test('limits can arrive as strings (e.g. from HANA)', () => {
    expect(valuate(0.02904, '0.028500', '0.030500').valuation).toBe('Pass');
  });

  test('no limits -> nothing to judge', () => {
    expect(valuate(5, null, null)).toEqual({ rounded: 5, decimals: null, valuation: null });
    expect(valuate(5, undefined, '')).toEqual({ rounded: 5, decimals: null, valuation: null });
  });

  test('a non-number is rejected', () => {
    expect(() => valuate('abc', 1, 2)).toThrow(TypeError);
    expect(() => valuate(NaN, 1, 2)).toThrow(TypeError);
  });
});

describe('decimalPlaces', () => {
  test.each([
    [0.0285, 4], [58, 0], [49.9, 1], [10.25, 2], [-0.015, 3], [1.5e-7, 8], [1e21, 0], ['0.028500', 4]
  ])('%p -> %p', (n, expected) => expect(decimalPlaces(n)).toBe(expected));
});

describe('roundHalfUp', () => {
  test.each([
    [0.02904, 4, 0.029], [0.02845, 4, 0.0285], [1.005, 2, 1.01], [2.5, 0, 3],
    [-2.5, 0, -3], [-0.00001, 3, 0], [123.456, 1, 123.5], [5, 3, 5]
  ])('round(%p, %p) = %p', (v, d, expected) => expect(roundHalfUp(v, d)).toBe(expected));
});

describe('parseEntry', () => {
  test.each([
    ['0.02904', 0.02904], ['0,02904', 0.02904], [' 12 ', 12], ['-1.5', -1.5], ['.5', 0.5], ['5.', 5]
  ])('%p -> %p', (text, expected) => expect(parseEntry(text)).toBe(expected));

  test('empty means "no value"', () => {
    expect(parseEntry('')).toBeNull();
    expect(parseEntry('  ')).toBeNull();
    expect(parseEntry(null)).toBeNull();
    expect(parseEntry(undefined)).toBeNull();
  });

  test.each(['abc', '1.2.3', '1,2,3', '1e5', '--1', '12mm', 'OK'])('%p is not a number', text =>
    expect(parseEntry(text)).toBeNaN()
  );
});