/**
 * The Result Recording page valuates live in the browser with a copy of
 * srv/lib/valuation.js (app/certificatelist/webapp/ext/resultrecording/valuation.js).
 * This test makes sure the copy gives the same answers as the server.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const server = require('../srv/lib/valuation');

// Load the UI5 module with a tiny stand-in for sap.ui.define
function loadClientCopy() {
  const file = path.join(__dirname, '../app/certificatelist/webapp/ext/resultrecording/valuation.js');
  let exported;
  const sandbox = { sap: { ui: { define: (deps, factory) => { exported = factory(); } } } };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  return exported;
}

const client = loadClientCopy();

describe('client copy of the valuation = server valuation', () => {
  test('exports the same functions', () => {
    expect(Object.keys(client).sort()).toEqual(Object.keys(server).sort());
  });

  const limits = [
    [0.0285, 0.0305],
    [49.9, 50.1],
    [58, 62],
    [null, 10],
    [1.5, null],
    ['0.0285', '0.0305'],
    [null, null]
  ];
  const entries = [
    0.02904, 0.0285, 0.0305, 0.03054, 0.03055, 0.02845, 0.02844, 0.0284,
    49.85, 49.84, 50.149, 50.15, 57.5, 57.4, 62.4, 62.5, 1.45, 1.449, 10.4, 10.5, -0.5, 0, 1e-7, 123456.789
  ];

  test.each(limits)('valuate with limits %p - %p', (lower, upper) => {
    for (const v of entries) {
      expect([v, client.valuate(v, lower, upper)]).toEqual([v, server.valuate(v, lower, upper)]);
    }
  });

  test('parseEntry', () => {
    for (const t of ['0.02904', '0,02904', ' 12 ', '', null, undefined, 'abc', '1e5', '.5', '-3', '+2,']) {
      expect([t, client.parseEntry(t)]).toEqual([t, server.parseEntry(t)]);
    }
  });

  test('formatValue', () => {
    expect(client.formatValue(0.029, 4)).toBe(server.formatValue(0.029, 4));
  });
});
