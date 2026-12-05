/**
 * Client copy of srv/lib/valuation.js (live valuation while the vendor types).
 * The server stays the source of truth: it valuates again on Save as Draft.
 * Keep both files in sync - test/valuation-client.test.js compares them.
 */
sap.ui.define([], function () {
  "use strict";

  /**
   * Valuation of a quantitative characteristic (business rule 4.4 no. 4):
   * round the entered value to the number of decimals shown in the limits,
   * then Pass if lowerLimit <= value <= upperLimit, otherwise Fail.
   *
   * Pure functions only: no database, no CAP, so they are easy to unit-test.
   */

  // Number of decimals of a number as it is written, e.g. 0.0285 -> 4, 58 -> 0
  function decimalPlaces(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return 0;
    const m = /^-?(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/i.exec(String(num));
    if (!m) return 0;
    const fraction = m[2] ? m[2].length : 0;
    const exponent = m[3] ? Number(m[3]) : 0;
    return Math.max(0, fraction - exponent);
  }

  // Round half away from zero, without binary floating point surprises.
  // The decimal point is shifted by writing the number as text (0.02845e4 = 284.5),
  // so 0.02845 -> 0.0285 and 1.005 -> 1.01 (Math.round(x * 10^d) would get these wrong).
  function roundHalfUp(value, decimals) {
    const num = Number(value);
    const sign = num < 0 ? -1 : 1;
    const abs = Math.abs(num);
    const text = String(abs);

    let rounded;
    if (!/e/i.test(text)) {
      rounded = Number(`${Math.round(Number(`${text}e${decimals}`))}e-${decimals}`);
    }
    if (rounded === undefined || !Number.isFinite(rounded)) {
      const factor = 10 ** decimals; // very small or very large numbers
      rounded = Math.round(abs * factor) / factor;
    }
    return rounded === 0 ? 0 : sign * rounded;
  }

  // "0.02904" or "0,02904" -> 0.02904; "" or null -> null; anything else -> NaN
  function parseEntry(text) {
    if (text === null || text === undefined) return null;
    const s = String(text).trim();
    if (s === '') return null;
    if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return NaN;
    return Number(s.replace(',', '.'));
  }

  const hasLimit = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

  /**
   * @param {number} value        the entered value
   * @param {number|string|null} lowerLimit
   * @param {number|string|null} upperLimit
   * @returns {{ rounded: number, decimals: number|null, valuation: 'Pass'|'Fail'|null }}
   *   A missing limit means "no bound on that side". Without any limit nothing
   *   can be judged: valuation is null and the value is not rounded.
   */
  function valuate(value, lowerLimit, upperLimit) {
    const entered = Number(value);
    if (!Number.isFinite(entered)) throw new TypeError(`Not a number: ${value}`);

    const lower = hasLimit(lowerLimit) ? Number(lowerLimit) : null;
    const upper = hasLimit(upperLimit) ? Number(upperLimit) : null;
    if (lower === null && upper === null) {
      return { rounded: entered, decimals: null, valuation: null };
    }

    const decimals = Math.max(
      lower !== null ? decimalPlaces(lower) : 0,
      upper !== null ? decimalPlaces(upper) : 0
    );
    const rounded = roundHalfUp(entered, decimals);
    const pass = (lower === null || rounded >= lower) && (upper === null || rounded <= upper);
    return { rounded, decimals, valuation: pass ? 'Pass' : 'Fail' };
  }

  // 0.029 with 4 decimals -> "0.0290"
  const formatValue = (rounded, decimals) => rounded.toFixed(decimals);

  return { decimalPlaces, roundHalfUp, parseEntry, valuate, formatValue };
});
