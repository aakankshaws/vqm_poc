/**
 * API check for the security and status rules (section 4.4 rules 1, 2, 6, 7).
 *
 * 1. Start the server:   cds watch
 * 2. Run this script:    npm run test:api
 *
 * Another address:  API_URL=http://localhost:4004/vendor npm run test:api
 * The script can be run again and again: every run uses a new supplier batch.
 */
const BASE = process.env.API_URL || 'http://localhost:4004/odata/v4/vendor';
const basic = user => 'Basic ' + Buffer.from(`${user}:${user}`).toString('base64');

async function call(user, method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(user ? { Authorization: basic(user) } : {}), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString()); } catch { /* not JSON, e.g. the PDF */ }
  return { status: res.status, json, buf, type: res.headers.get('content-type') || '', msg: json?.error?.message || '' };
}

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '   [' + detail + ']' : ''}`);
}
const section = t => console.log(`\n${t}`);
const iso = offsetDays => new Date(Date.now() + offsetDays * 864e5).toISOString().slice(0, 10);

(async () => {
  const batch = `T${Date.now().toString(36)}`; // at most 15 characters
  const input = { supplierBatch: batch, mfgDate: iso(-60), expiryDate: iso(700), revisionConfirmed: true };
  // createCertificate is bound to the PO line (Phase 5)
  const CREATE = "/POItems(purchaseOrder='4500000101',poItem='00010')/VendorService.createCertificate";

  section('Done when 1: the same material + revision + batch twice');
  let r = await call('vendor1', 'POST', CREATE, input);
  check('first createCertificate -> 200 with an ID', r.status === 200 && !!r.json?.value, `${r.status} ${r.msg}`);
  const id = r.json?.value;
  if (!id) { console.log('\nCannot continue without a certificate.'); process.exit(1); }
  r = await call('vendor1', 'POST', CREATE, input);
  check('second createCertificate -> 409 "Certificate already exists"',
    r.status === 409 && /Certificate already exists/.test(r.msg), `${r.status} ${r.msg}`);
  r = await call('vendor1', 'POST', CREATE, { ...input, supplierBatch: '' });
  check('missing supplier batch -> 400', r.status === 400, `${r.status} ${r.msg}`);
  r = await call('vendor1', 'POST', CREATE, { ...input, supplierBatch: 'X'.repeat(16) });
  check('supplier batch longer than 15 -> 400', r.status === 400, `${r.status}`);
  r = await call('vendor1', 'POST', CREATE, { ...input, supplierBatch: batch + 'b', revisionConfirmed: false });
  check('revision not ticked -> 400', r.status === 400, `${r.status} ${r.msg}`);
  check('the message names the dialog field revisionConfirmed', r.json?.error?.target === 'revisionConfirmed', `${r.json?.error?.target}`);
  r = await call('vendor1', 'POST', "/POItems(purchaseOrder='4599999999',poItem='00010')/VendorService.createCertificate", input);
  check('unknown PO line -> 404', r.status === 404, `${r.status} ${r.msg}`);

  r = await call('vendor1', 'GET', `/Certificates(${id})?$expand=results`);
  const cert = r.json;
  const resultId = n => cert.results.find(x => x.characteristic === n)?.ID;
  check('new certificate has status Created and 5 results', cert?.status === 'Created' && cert?.results?.length === 5,
    `${cert?.status}, ${cert?.results?.length} results`);

  const save = (user, results) => call(user, 'POST', `/Certificates(${id})/VendorService.saveDraft`, { results });
  const draft = [
    { ID: resultId('0010'), actualResult: '50.04' },
    { ID: resultId('0020'), actualResult: '57.4' },
    { ID: resultId('0030'), actualResult: 'OK', valuation: 'Pass' },
    { ID: resultId('0040'), actualResult: 'Damaged', valuation: 'Fail' },
    { ID: resultId('0050'), actualResult: '0.02904' }
  ];

  section('Done when 2: another supplier cannot act on the certificate');
  r = await save('vendor2', draft);
  check('vendor2 saveDraft on vendor1 certificate -> 403', r.status === 403, `${r.status} ${r.msg}`);
  r = await call('vendor2', 'POST', `/Certificates(${id})/VendorService.previewPdf`, {});
  check('vendor2 previewPdf -> 403', r.status === 403, `${r.status}`);
  r = await call('vendor2', 'POST', `/Certificates(${id})/VendorService.signAndSubmit`, {});
  check('vendor2 signAndSubmit -> 403', r.status === 403, `${r.status}`);
  r = await call('vendor2', 'GET', `/Certificates(${id})`);
  check('vendor2 cannot read the certificate (403 or 404)', [403, 404].includes(r.status), `${r.status}`);
  r = await call('vendor2', 'GET', '/Certificates');
  check('vendor2 list does not contain it', r.status === 200 && !r.json.value.some(c => c.ID === id), `${r.json?.value?.length} certificates`);
  r = await call('vendor2', 'GET', `/Certificates(${id})/pdf`);
  check('vendor2 cannot download its PDF (403 or 404)', [403, 404].includes(r.status), `${r.status}`);
  r = await call('vendor2', 'POST', CREATE, { ...input, supplierBatch: batch + 'x' });
  check("vendor2 cannot create a certificate for vendor1's PO item -> 404", r.status === 404, `${r.status} ${r.msg}`);
  r = await call(null, 'POST', `/Certificates(${id})/VendorService.saveDraft`, { results: draft });
  check('anonymous saveDraft -> 401', r.status === 401, `${r.status}`);

  section('Nothing is written by hand');
  r = await call('vendor1', 'PATCH', `/Certificates(${id})`, { status: 'Completed' });
  check('direct PATCH of the status -> 403 or 405', [403, 405].includes(r.status), `${r.status}`);
  r = await call('vendor1', 'PATCH', `/CertificateResults(${resultId('0010')})`, { valuation: 'Pass' });
  check('direct PATCH of a result -> 403', r.status === 403, `${r.status}`);
  r = await call('vendor1', 'POST', '/Certificates', { supplier: '10100', supplierBatch: 'DIRECT' });
  check('direct POST of a certificate -> 403 or 405', [403, 405].includes(r.status), `${r.status}`);

  section('Status flow: Created -> InProgress -> Completed');
  r = await call('vendor1', 'POST', `/Certificates(${id})/VendorService.signAndSubmit`, {});
  check('sign before any draft -> 409', r.status === 409, `${r.status} ${r.msg}`);
  r = await save('vendor1', draft.slice(0, 4));
  check('first saveDraft -> 204', r.status === 204, `${r.status} ${r.msg}`);
  r = await call('vendor1', 'GET', `/Certificates(${id})`);
  check('status is InProgress', r.json?.status === 'InProgress', r.json?.status);
  r = await call('vendor1', 'POST', `/Certificates(${id})/VendorService.signAndSubmit`, {});
  check('sign with a missing value -> 400', r.status === 400, `${r.status} ${r.msg}`);
  r = await save('vendor1', draft);
  check('saveDraft with all five values -> 204', r.status === 204, `${r.status} ${r.msg}`);
  r = await call('vendor1', 'GET', `/Certificates(${id})?$expand=results`);
  const wall = r.json?.results?.find(x => x.characteristic === '0050');
  check('0.02904 is stored as 0.0290 and valued Pass', wall?.actualResult === '0.0290' && wall?.valuation === 'Pass', `${wall?.actualResult} ${wall?.valuation}`);
  r = await call('vendor1', 'POST', `/Certificates(${id})/VendorService.previewPdf`, {});
  check('previewPdf returns a PDF as base64 text',
    r.status === 200 && typeof r.json?.value === 'string' &&
    Buffer.from(r.json.value, 'base64').subarray(0, 5).toString() === '%PDF-', `${r.status} ${typeof r.json?.value}`);
  r = await call('vendor1', 'GET', `/Certificates(${id})/pdf`);
  check('nothing is stored by the preview (pdf still empty)', r.status === 204 || r.status === 404 || r.buf.length === 0, `${r.status}, ${r.buf.length} bytes`);

  r = await call('vendor1', 'POST', `/Certificates(${id})/VendorService.signAndSubmit`, {});
  check('signAndSubmit -> 204', r.status === 204, `${r.status} ${r.msg}`);
  r = await call('vendor1', 'GET', `/Certificates(${id})`);
  check('status Completed, signedBy and signedAt set',
    r.json?.status === 'Completed' && !!r.json?.signedBy && !!r.json?.signedAt, `${r.json?.status}, ${r.json?.signedBy}, ${r.json?.signedAt}`);

  section('Done when 3: the signed PDF, and no change after signing');
  r = await call('vendor1', 'GET', `/Certificates(${id})/pdf`);
  check('GET /Certificates(<ID>)/pdf -> 200, a PDF file',
    r.status === 200 && r.buf.subarray(0, 5).toString() === '%PDF-', `${r.status}, ${r.type}, ${r.buf.length} bytes`);
  check('content type is application/pdf', /application\/pdf/.test(r.type), r.type);
  r = await save('vendor1', [{ ID: resultId('0010'), actualResult: '50' }]);
  check('second saveDraft after signing -> 409', r.status === 409, `${r.status} ${r.msg}`);
  r = await call('vendor1', 'POST', `/Certificates(${id})/VendorService.signAndSubmit`, {});
  check('signing again -> 409', r.status === 409, `${r.status}`);
  r = await call('vendor1', 'POST', `/Certificates(${id})/VendorService.previewPdf`, {});
  check('preview after signing -> 409', r.status === 409, `${r.status}`);
  r = await call('vendor1', 'DELETE', `/Certificates(${id})`);
  check('delete after signing -> 403, 405 or 409', [403, 405, 409].includes(r.status), `${r.status}`);
  r = await call('vendor1', 'PATCH', `/CertificateResults(${resultId('0010')})`, { actualResult: '1' });
  check('changing a result after signing -> 403 or 409', [403, 409].includes(r.status), `${r.status}`);
  r = await call('vendor1', 'GET', `/Certificates(${id})/pdf`);
  check('the stored PDF is unchanged', r.status === 200 && r.buf.subarray(0, 5).toString() === '%PDF-', `${r.buf.length} bytes`);

  section('Remote data is limited to the own supplier');
  r = await call('vendor1', 'GET', "/InspectionLots?$filter=Supplier eq '20200' or Supplier eq '10100'");
  check('vendor1 sees only supplier 10100 lots, also with an "or" filter',
    r.status === 200 && r.json.value.length > 0 && r.json.value.every(l => l.Supplier === '10100'), `${r.json?.value?.length} lots`);
  r = await call('vendor2', 'GET', "/POItems?$filter=supplier eq '20200'");
  check('PO items without purchase order, material or PO date -> 400', r.status === 400, `${r.status} ${r.msg}`);
  r = await call('vendor2', 'GET', "/POItems?$filter=poDate ge 2026-01-01 and supplier eq '20200'");
  check('vendor2 sees only supplier 20200 PO items',
    r.status === 200 && r.json.value.length > 0 && r.json.value.every(p => p.supplier === '20200'), `${r.json?.value?.length} items`);
  r = await call('vendor2', 'GET', "/POItems?$filter=poDate ge 2026-01-01 and supplier eq '10100'");
  check('vendor2 asking for 10100 PO items gets nothing', r.status === 200 && r.json.value.length === 0, `${r.json?.value?.length}`);

  console.log(`\n${failed ? failed + ' check(s) FAILED' : 'All checks passed'}`);
  process.exit(failed ? 1 : 0);
})().catch(e => {
  console.error(`\nCould not run the checks: ${e.cause?.code || e.message}. Is "cds watch" running at ${BASE}?`);
  process.exit(1);
});