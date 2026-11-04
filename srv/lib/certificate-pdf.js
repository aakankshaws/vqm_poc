'use strict';

const path = require('path');
const pdfmake = require('pdfmake');

// pdfmake ships Roboto; resolve it relative to the installed package
const fontDir = path.join(path.dirname(require.resolve('pdfmake/package.json')), 'fonts', 'Roboto');
pdfmake.setFonts({
  Roboto: {
    normal: path.join(fontDir, 'Roboto-Regular.ttf'),
    bold: path.join(fontDir, 'Roboto-Medium.ttf'),
    italics: path.join(fontDir, 'Roboto-Italic.ttf'),
    bolditalics: path.join(fontDir, 'Roboto-MediumItalic.ttf')
  }
});

// The PDF has no images or external files: allow only the font files, nothing from the web
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy(file => path.resolve(file).startsWith(fontDir));

const dash = '\u2013';
const text = v => (v === null || v === undefined || v === '' ? dash : String(v));

// "2026-11-04T14:32:10.000Z" -> "2026-11-04 14:32:10 UTC"
function formatDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return text(value);
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

// 49.9 -> "49.9", null -> "-"
const limit = v => (v === null || v === undefined || v === '' ? null : String(Number(v)));

function limitsText(r) {
  if (r.type !== 'Quantitative') return dash;
  const lower = limit(r.lowerLimit);
  const upper = limit(r.upperLimit);
  if (lower === null && upper === null) return dash;
  const range = lower !== null && upper !== null ? `${lower} ${dash} ${upper}` : lower !== null ? `\u2265 ${lower}` : `\u2264 ${upper}`;
  return r.uom ? `${range} ${r.uom}` : range;
}

function resultText(r) {
  if (r.actualResult === null || r.actualResult === undefined || r.actualResult === '') return dash;
  return r.type === 'Quantitative' && r.uom ? `${r.actualResult} ${r.uom}` : String(r.actualResult);
}

function valuationCell(r) {
  if (r.valuation === 'Pass') return { text: 'Pass', bold: true, color: '#1b7a34' };
  if (r.valuation === 'Fail') return { text: 'Fail', bold: true, color: '#b3261e' };
  return { text: dash };
}

/**
 * Builds the pdfmake document definition (separate from rendering so it can be tested).
 * @param {object} cert       the certificate
 * @param {object[]} results  its results
 * @param {{ signedBy?: string, signedAt?: string|Date }} [signature]
 *        with a signature the PDF gets the line "Signed by <name> on <date time>";
 *        without one it is marked as a preview.
 */
function certificateDefinition(cert, results, signature) {
  const label = t => ({ text: t, bold: true, color: '#444444' });
  const header = [
    [label('Material'), text([cert.material, cert.materialDescription].filter(Boolean).join(' \u2013 ')), label('Revision'), text(cert.materialRevision)],
    [label('Plant'), text([cert.plant, cert.city].filter(Boolean).join(' \u2013 ')), label('Purchase order / item'), `${text(cert.purchaseOrder)} / ${text(cert.poItem)}`],
    [label('Supplier'), text([cert.supplier, cert.supplierName].filter(Boolean).join(' \u2013 ')), label('Supplier batch'), text(cert.supplierBatch)],
    [label('Manufacturing date'), text(cert.mfgDate), label('Expiry date'), text(cert.expiryDate)],
    [label('Inspection lot'), text(cert.inspectionLot), label('Certificate ID'), { text: text(cert.ID), fontSize: 7 }]
  ];

  const head = ['Char.', 'Characteristic', 'Limits', 'Result', 'Valuation', 'Remarks'].map(t => ({
    text: t, bold: true, fillColor: '#eeeeee'
  }));
  const body = results.map(r => [
    text(r.characteristic),
    text(r.featureName),
    limitsText(r),
    resultText(r),
    valuationCell(r),
    text(r.additionalInfo)
  ]);

  const content = [
    { text: 'Quality Certificate', style: 'title' },
    { table: { widths: [95, '*', 95, '*'], body: header }, layout: 'lightHorizontalLines', margin: [0, 0, 0, 18] },
    { text: 'Results', style: 'subtitle' },
    {
      table: { headerRows: 1, widths: [34, '*', 80, 62, 46, '*'], body: [head, ...body] },
      layout: 'lightHorizontalLines'
    }
  ];

  if (signature) {
    content.push({
      text: `Signed by ${text(signature.signedBy)} on ${formatDateTime(signature.signedAt)}`,
      style: 'signature'
    });
  } else {
    content.push({
      text: 'PREVIEW \u2013 not signed. Nothing has been stored.',
      style: 'signature',
      color: '#b3261e'
    });
  }

  return {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 50],
    defaultStyle: { font: 'Roboto', fontSize: 10 },
    styles: {
      title: { fontSize: 20, bold: true, margin: [0, 0, 0, 14] },
      subtitle: { fontSize: 13, bold: true, margin: [0, 0, 0, 6] },
      signature: { fontSize: 11, bold: true, margin: [0, 28, 0, 0] }
    },
    content
  };
}

/** Renders the certificate as a PDF buffer. */
async function buildCertificatePdf(cert, results, signature) {
  return pdfmake.createPdf(certificateDefinition(cert, results, signature)).getBuffer();
}

module.exports = { buildCertificatePdf, certificateDefinition, formatDateTime };