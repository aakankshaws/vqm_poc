const { buildCertificatePdf, certificateDefinition, formatDateTime } = require('../srv/lib/certificate-pdf');

const cert = {
  ID: '11111111-2222-3333-4444-555555555555',
  material: 'RM-STEEL-001', materialDescription: 'Incoming steel rod', materialRevision: '00',
  plant: '1010', purchaseOrder: '4500000101', poItem: '00010',
  supplier: '10100', supplierName: 'Supplier 10100', supplierBatch: 'SB-A-0001',
  mfgDate: '2026-09-01', expiryDate: '2028-09-01', inspectionLot: '10000000001'
};
const results = [
  { characteristic: '0010', featureName: 'Length', type: 'Quantitative', lowerLimit: 49.9, upperLimit: 50.1, uom: 'MM', actualResult: '50.0', valuation: 'Pass' },
  { characteristic: '0030', featureName: 'Surface appearance', type: 'Qualitative', actualResult: 'OK', valuation: 'Pass' }
];
const allText = def => JSON.stringify(def.content);

test('formatDateTime writes UTC date and time', () => {
  expect(formatDateTime('2026-11-04T14:32:10.000Z')).toBe('2026-11-04 14:32:10 UTC');
  expect(formatDateTime(new Date('2026-01-02T03:04:05Z'))).toBe('2026-01-02 03:04:05 UTC');
});

test('signed definition has the line "Signed by <supplier name> on <date time>"', () => {
  const def = certificateDefinition(cert, results, { signedBy: 'Supplier 10100', signedAt: '2026-11-04T14:32:10Z' });
  expect(allText(def)).toContain('Signed by Supplier 10100 on 2026-11-04 14:32:10 UTC');
  expect(allText(def)).not.toContain('PREVIEW');
});

test('preview definition is marked as not signed', () => {
  const def = certificateDefinition(cert, results);
  expect(allText(def)).toContain('PREVIEW');
  expect(allText(def)).not.toContain('Signed by');
});

test('header and results table contain the certificate data', () => {
  const t = allText(certificateDefinition(cert, results));
  ['RM-STEEL-001', 'SB-A-0001', '4500000101 / 00010', '2028-09-01', 'Length', '49.9 \u2013 50.1 MM', 'Surface appearance', 'Pass']
    .forEach(x => expect(t).toContain(x));
});

test('renders a real PDF', async () => {
  const buffer = await buildCertificatePdf(cert, results, { signedBy: 'Supplier 10100', signedAt: new Date() });
  expect(Buffer.isBuffer(buffer)).toBe(true);
  expect(buffer.slice(0, 5).toString()).toBe('%PDF-');
  expect(buffer.length).toBeGreaterThan(1000);
});