const cds = require('@sap/cds');
const { parseEntry, valuate, formatValue } = require('./lib/valuation');
const { buildCertificatePdf } = require('./lib/certificate-pdf');

const log = cds.log('vendor');

// POItems field name -> remote A_InspectionLot property name.
// Fields without an entry here (supplierName, city) cannot be filtered.
const POITEM_TO_LOT = {
  purchaseOrder: 'PurchasingDocument',
  poItem: 'PurchasingDocumentItem',
  material: 'Material',
  materialDescription: 'InspectionLotText',
  materialRevision: 'MaterialRevisionLevel',
  plant: 'Plant',
  supplier: 'Supplier',
  poDate: 'InspLotCreatedOnLocalDate'
};
const LOT_COLUMNS = [...Object.values(POITEM_TO_LOT), 'InspectionLot'];

// Spec 4.1: at least one of these filters is mandatory for the PO item list
const REQUIRED_POITEM_FILTERS = ['purchaseOrder', 'material', 'poDate'];

// All field names a CQN expression refers to
function refsOf(x, out = new Set()) {
  if (Array.isArray(x)) x.forEach(e => refsOf(e, out));
  else if (x && typeof x === 'object') {
    if (x.ref) out.add(x.ref.at(-1));
    Object.values(x).forEach(v => refsOf(v, out));
  }
  return out;
}

// Rewrite the field names in a CQN where-clause so it can run against the lots
function mapWhere(x) {
  if (Array.isArray(x)) return x.map(mapWhere);
  if (x && typeof x === 'object') {
    if (x.ref) return { ...x, ref: x.ref.map(r => POITEM_TO_LOT[r] || r) };
    const out = {};
    for (const [k, v] of Object.entries(x)) out[k] = mapWhere(v);
    return out;
  }
  return x;
}

// One inspection lot -> the PO line it belongs to. Used for the PO item list,
// the pre-filled dialog and the new certificate, so all three show the same data.
// POC placeholders: the lot API has no supplier name or city (stretch goal 3:
// read them from the business partner and plant APIs).
function poLineOf(lot) {
  return {
    purchaseOrder: lot.PurchasingDocument,
    poItem: lot.PurchasingDocumentItem,
    supplier: lot.Supplier,
    supplierName: `Supplier ${lot.Supplier}`,
    material: lot.Material,
    materialDescription: lot.InspectionLotText,
    materialRevision: lot.MaterialRevisionLevel || '00',
    plant: lot.Plant,
    city: null,
    poDate: lot.InspLotCreatedOnLocalDate
  };
}

// Newest first, so that the newest lot of a PO line wins
const newestFirst = (a, b) =>
  String(b.InspLotCreatedOnLocalDate).localeCompare(String(a.InspLotCreatedOnLocalDate));

// The user's suppliers (user attribute "supplier" can be one value or a list)
function suppliersOf(req) {
  return [].concat(req.user?.attr?.supplier ?? []).map(String).filter(Boolean);
}

// Same, but rejects a user who has no supplier at all
function userSuppliers(req) {
  const suppliers = suppliersOf(req);
  if (!suppliers.length) req.reject(403, 'No supplier is assigned to your user.');
  return suppliers;
}

// ID of the entity addressed by the request (create payload or key in the URL)
function keyOf(req) {
  const p = req.params?.at(-1);
  return req.data?.ID ?? (p && typeof p === 'object' ? p.ID : p);
}

// ----------------------------------------------------------------------
// S/4 touch points. When the real APIs come, only these functions change.
// ----------------------------------------------------------------------

// Finds the inspection lot of a PO item, limited to the user's suppliers.
// POC: only finds an existing lot (the newest one if there are several).
// Later: create the lot in S/4 here when none exists.
async function findOrCreateLot(s4, { purchaseOrder, poItem, suppliers }) {
  const { A_InspectionLot } = s4.entities;
  const lots = await s4.run(
    SELECT.from(A_InspectionLot)
      .columns(...LOT_COLUMNS)
      .where({
        PurchasingDocument: purchaseOrder,
        PurchasingDocumentItem: poItem,
        Supplier: { in: suppliers }
      })
  );
  if (!lots.length) return null;

  const lot = lots.sort(newestFirst)[0];
  return { inspectionLot: lot.InspectionLot, ...poLineOf(lot) };
}

// Reads the characteristics of a lot and returns them in the shape of CertificateResults
async function readCharacteristics(s4, inspectionLot) {
  const { A_InspectionCharacteristic } = s4.entities;
  const rows = await s4.run(
    SELECT.from(A_InspectionCharacteristic)
      .columns(
        'InspPlanOperationInternalID',
        'InspectionCharacteristic',
        'InspectionSpecificationText',
        'InspSpecIsQuantitative',
        'InspectionSpecificationUnit',
        'InspSpecLowerLimit',
        'InspSpecUpperLimit'
      )
      .where({ InspectionLot: inspectionLot })
  );
  rows.sort((a, b) =>
    (a.InspPlanOperationInternalID + a.InspectionCharacteristic).localeCompare(
      b.InspPlanOperationInternalID + b.InspectionCharacteristic
    )
  );
  return rows.map(c => {
    const quantitative = !!c.InspSpecIsQuantitative;
    return {
      operation: c.InspPlanOperationInternalID,
      characteristic: c.InspectionCharacteristic,
      featureName: c.InspectionSpecificationText,
      type: quantitative ? 'Quantitative' : 'Qualitative',
      lowerLimit: quantitative ? (c.InspSpecLowerLimit ?? null) : null,
      upperLimit: quantitative ? (c.InspSpecUpperLimit ?? null) : null,
      uom: c.InspectionSpecificationUnit || null
    };
  });
}

// Writes the results of a signed certificate to the inspection lot in S/4.
// POC: only logs.
async function writeResultsToS4(cert, results) {
  log.info(`[S/4 stub] write ${results.length} results to inspection lot ${cert.inspectionLot}`);
}

// Attaches the signed PDF to the inspection lot in S/4.
// POC: only logs.
async function attachPdfToLot(cert, pdf) {
  log.info(`[S/4 stub] attach PDF (${pdf.length} bytes) to inspection lot ${cert.inspectionLot}`);
}

module.exports = class VendorService extends cds.ApplicationService {
  async init() {
    // Connect to the remote S/4 service (mocked by cds watch until credentials are set)
    const s4 = await cds.connect.to('API_INSPECTIONLOT_SRV');
    const { A_InspectionLot } = s4.entities;
    const { Certificates: DbCertificates, CertificateResults: DbResults } = cds.entities('vqc');

    // ------------------------------------------------------------------
    // Security helpers
    // ------------------------------------------------------------------

    // Reject if the certificate belongs to another supplier,
    // and (for changes) if it is already Completed.
    // Use this at the start of every action on a certificate.
    const checkCertificate = (req, cert, { change = true } = {}) => {
      if (!cert) return; // not found: CAP answers 404 on its own
      if (!suppliersOf(req).includes(String(cert.supplier))) {
        req.reject(403, 'You are not allowed to access certificates of this supplier.');
      }
      if (change && cert.status === 'Completed') {
        req.reject(409, 'A completed certificate cannot be changed.');
      }
    };

    const loadCertificate = id =>
      SELECT.one.from(DbCertificates).columns('ID', 'supplier', 'status').where({ ID: id });


    // Everything of a certificate except the (large) pdf
    const CERT_COLUMNS = Object.values(DbCertificates.elements)
      .filter(e => !e.isAssociation && e.type !== 'cds.LargeBinary')
      .map(e => e.name);
    const loadFullCertificate = id => SELECT.one.from(DbCertificates).columns(...CERT_COLUMNS).where({ ID: id });
    const loadResults = async id => {
      const rows = await SELECT.from(DbResults).where({ certificate_ID: id });
      return rows.sort((a, b) =>
        (a.operation + a.characteristic).localeCompare(b.operation + b.characteristic)
      );
    };

    // For future actions: await this.assertCertificateAccess(req, id)
    this.assertCertificateAccess = async (req, id, opts) =>
      checkCertificate(req, await loadCertificate(id), opts);

    // ------------------------------------------------------------------
    // Remote entities: InspectionLots, POItems
    // ------------------------------------------------------------------

    // POItems: spec 4.1 - at least one of purchase order, material or PO date.
    // A read by key (one PO line) is always fine.
    // Registered BEFORE the supplier filter below, which would otherwise
    // make every request look filtered.
    this.before('READ', 'POItems', req => {
      const sel = req.query.SELECT;
      const keyWhere = Array.isArray(sel.from?.ref) ? sel.from.ref[0]?.where : null;
      if (keyWhere?.length) return;

      const used = refsOf(sel.where);
      const unsupported = [...used].filter(f => !POITEM_TO_LOT[f]);
      if (unsupported.length) {
        return req.reject(400, `Filtering PO items by ${unsupported.join(', ')} is not supported.`);
      }
      if (!REQUIRED_POITEM_FILTERS.some(f => used.has(f))) {
        return req.reject(400, 'Please enter a purchase order, a material or a PO date to load PO items.');
      }
    });

    // THE security line: restrict every remote read to the user's suppliers.
    // @restrict where is not pushed to S/4, so we add "Supplier in (...)" ourselves.
    this.before('READ', ['InspectionLots', 'POItems'], req => {
      const suppliers = userSuppliers(req);
      const field = req.target.name.endsWith('.POItems') ? 'supplier' : 'Supplier';
      const sel = req.query.SELECT;
      const inSuppliers = [{ ref: [field] }, 'in', { list: suppliers.map(val => ({ val })) }];
      // Wrap the user's own filter so that "a or b" cannot escape our condition
      sel.where = sel.where?.length ? [{ xpr: sel.where }, 'and', ...inSuppliers] : inSuppliers;
    });

    // Delegate READ of InspectionLots to S/4
    this.on('READ', 'InspectionLots', req => s4.run(req.query));

    // POItems: distinct PO / item / material / plant / supplier, built from the lots
    this.on('READ', 'POItems', async req => {
      const sel = req.query.SELECT;

      // Filters can come from $filter (incl. the supplier filter) or from a read by key
      const where = [];
      if (sel.where?.length) where.push(...sel.where);
      const keyWhere = Array.isArray(sel.from?.ref) ? sel.from.ref[0]?.where : null;
      if (keyWhere?.length) {
        if (where.length) where.push('and');
        where.push(...keyWhere);
      }

      // Read the lots from S/4 with the translated filter
      const lots = await s4.run(
        SELECT.from(A_InspectionLot).columns(...LOT_COLUMNS).where(mapWhere(where))
      );

      // One row per PO line, from its newest lot (lots without a PO are not PO items)
      const seen = new Map();
      for (const l of lots.sort(newestFirst)) {
        if (!l.PurchasingDocument) continue;
        const key = `${l.PurchasingDocument}|${l.PurchasingDocumentItem}`;
        if (!seen.has(key)) seen.set(key, poLineOf(l));
      }
      const rows = [...seen.values()].sort((a, b) =>
        (a.purchaseOrder + a.poItem).localeCompare(b.purchaseOrder + b.poItem)
      );

      // Honour $top / $skip
      const top = sel.limit?.rows?.val;
      const skip = sel.limit?.offset?.val || 0;
      const page = top != null ? rows.slice(skip, skip + top) : rows.slice(skip);

      // Support $count
      if (sel.count) page.$count = rows.length;
      return page;
    });

    // ------------------------------------------------------------------
    // Local entities: Certificates, CertificateResults
    // (@restrict covers reads; these checks cover writes)
    // ------------------------------------------------------------------

    // Create: the certificate must be for one of the user's suppliers
    this.before('CREATE', 'Certificates', req => {
      if (!suppliersOf(req).includes(String(req.data.supplier))) {
        req.reject(403, 'You can only create certificates for your own supplier.');
      }
    });

    // Update / delete: own supplier only, and never a Completed certificate
    this.before(['UPDATE', 'DELETE'], 'Certificates', async req => {
      checkCertificate(req, await loadCertificate(keyOf(req)));
      // The supplier of a certificate cannot be changed to a foreign one
      if (req.data.supplier !== undefined && !suppliersOf(req).includes(String(req.data.supplier))) {
        req.reject(403, 'You can only use your own supplier.');
      }
    });

    // Results: same rules, checked on the parent certificate
    this.before(['CREATE', 'UPDATE', 'DELETE'], 'CertificateResults', async req => {
      const ids = new Set();
      if (req.data.certificate_ID) ids.add(req.data.certificate_ID);
      if (req.event !== 'CREATE') {
        const row = await SELECT.one.from(DbResults).columns('certificate_ID').where({ ID: keyOf(req) });
        if (row?.certificate_ID) ids.add(row.certificate_ID);
      }
      for (const id of ids) checkCertificate(req, await loadCertificate(id));
    });

    // ------------------------------------------------------------------
    // Action: createCertificate
    // ------------------------------------------------------------------
    // Bound to POItems: the PO line comes from the URL, e.g.
    // POST /POItems(purchaseOrder='4500000101',poItem='00010')/VendorService.createCertificate
    this.on('createCertificate', 'POItems', async req => {
      const suppliers = userSuppliers(req);
      const key = req.params?.at(-1) ?? {};

      // 1. Validate the input
      const purchaseOrder = String(key.purchaseOrder ?? '').trim();
      const poItem = String(key.poItem ?? '').trim();
      const supplierBatch = String(req.data.supplierBatch ?? '').trim();
      const { mfgDate, expiryDate, revisionConfirmed } = req.data;
      const today = new Date().toISOString().slice(0, 10);

      // Each message names its dialog field (target), so the UI can highlight it
      const errors = [];
      const fail = (message, target) => errors.push({ message, target });
      if (!purchaseOrder) fail('Purchase order is required.', 'purchaseOrder');
      else if (purchaseOrder.length > 10) fail('Purchase order can have at most 10 characters.', 'purchaseOrder');
      if (!poItem) fail('PO item is required.', 'poItem');
      else if (poItem.length > 5) fail('PO item can have at most 5 characters.', 'poItem');
      if (!supplierBatch) fail('Supplier batch is required.', 'supplierBatch');
      else if (supplierBatch.length > 15) fail('Supplier batch can have at most 15 characters.', 'supplierBatch');
      if (!mfgDate) fail('Manufacturing date is required.', 'mfgDate');
      else if (mfgDate > today) fail('Manufacturing date cannot be in the future.', 'mfgDate');
      if (!expiryDate) fail('Expiry date is required.', 'expiryDate');
      else if (mfgDate && expiryDate <= mfgDate) fail('Expiry date must be after the manufacturing date.', 'expiryDate');
      if (revisionConfirmed !== true) fail('The material revision must be confirmed.', 'revisionConfirmed');
      if (errors.length === 1) return req.reject({ status: 400, ...errors[0] });
      if (errors.length) {
        for (const e of errors) req.error({ status: 400, ...e });
        return;
      }

      // 2. Find the lot (only lots of the user's suppliers are visible)
      const lot = await findOrCreateLot(s4, { purchaseOrder, poItem, suppliers });
      if (!lot) {
        return req.reject(404, `No inspection lot found for purchase order ${purchaseOrder}, item ${poItem}.`);
      }

      // 3. Duplicate check (across all suppliers, so we read the database directly)
      const duplicate = await SELECT.one.from(DbCertificates).columns('ID').where({
        material: lot.material,
        materialRevision: lot.materialRevision,
        supplierBatch
      });
      if (duplicate) {
        return req.reject(409, 'Certificate already exists');
      }

      // 4. Copy the characteristics of the lot into results
      const characteristics = await readCharacteristics(s4, lot.inspectionLot);
      if (!characteristics.length) {
        return req.reject(422, `Inspection lot ${lot.inspectionLot} has no characteristics to certify.`);
      }

      // 5. Create the certificate with its results, status Created
      const ID = cds.utils.uuid();
      await INSERT.into(DbCertificates).entries({
        ID,
        purchaseOrder,
        poItem,
        material: lot.material,
        materialDescription: lot.materialDescription,
        materialRevision: lot.materialRevision,
        plant: lot.plant,
        city: lot.city,
        supplier: lot.supplier,
        supplierName: lot.supplierName,
        supplierBatch,
        mfgDate,
        expiryDate,
        inspectionLot: lot.inspectionLot,
        status: 'Created',
        revisionConfirmed: true,
        results: characteristics.map(c => ({ ID: cds.utils.uuid(), ...c }))
      });

      return ID;
    });


    // ------------------------------------------------------------------
    // Bound action: Certificates.saveDraft(results)
    // Saves the values, computes the valuation, status Created -> InProgress
    // ------------------------------------------------------------------
    this.on('saveDraft', 'Certificates', async req => {
      userSuppliers(req);
      const id = keyOf(req);
      const cert = await loadCertificate(id);
      if (!cert) return req.reject(404, 'Certificate not found.');
      checkCertificate(req, cert); // own supplier, and not Completed

      const input = req.data.results;
      if (!Array.isArray(input) || !input.length) return req.reject(400, 'No results to save.');

      const rows = await SELECT.from(DbResults).where({ certificate_ID: id });
      const byId = new Map(rows.map(r => [r.ID, r]));
      const seen = new Set();
      const errors = [];
      const updates = [];

      for (const item of input) {
        const row = item.ID && byId.get(item.ID);
        if (!row) {
          errors.push(`Result ${item.ID ?? '(no ID)'} does not belong to this certificate.`);
          continue;
        }
        const label = `${row.characteristic} ${row.featureName ?? ''}`.trim();
        if (seen.has(item.ID)) {
          errors.push(`${label}: only one value per characteristic is allowed.`);
          continue;
        }
        seen.add(item.ID);

        const set = {};
        if (row.type === 'Quantitative') {
          const value = parseEntry(item.actualResult);
          if (Number.isNaN(value)) {
            errors.push(`${label}: "${item.actualResult}" is not a number.`);
            continue;
          }
          if (value === null) {
            set.actualResult = null;
            set.valuation = null;
          } else {
            // Rule 4.4 no. 4: round to the decimals of the limits, then compare
            const { rounded, decimals, valuation } = valuate(value, row.lowerLimit, row.upperLimit);
            set.actualResult = decimals === null ? String(rounded) : formatValue(rounded, decimals);
            set.valuation = valuation;
          }
        } else {
          set.actualResult = String(item.actualResult ?? '').trim() || null;
          if (item.valuation != null && !['Pass', 'Fail'].includes(item.valuation)) {
            errors.push(`${label}: valuation must be Pass or Fail.`);
            continue;
          }
          set.valuation = item.valuation ?? null;
        }

        if (item.additionalInfo !== undefined) {
          const info = String(item.additionalInfo ?? '').trim();
          if (info.length > 255) {
            errors.push(`${label}: additional info can have at most 255 characters.`);
            continue;
          }
          set.additionalInfo = info || null;
        }
        updates.push({ ID: item.ID, set });
      }
      if (errors.length) return req.reject(400, errors.join(' '));

      for (const u of updates) await UPDATE(DbResults).set(u.set).where({ ID: u.ID });
      if (cert.status === 'Created') {
        await UPDATE(DbCertificates).set({ status: 'InProgress' }).where({ ID: id });
      }
    });


    // ------------------------------------------------------------------
    // Bound action: Certificates.previewPdf()  (stores nothing)
    // ------------------------------------------------------------------
    this.on('previewPdf', 'Certificates', async req => {
      userSuppliers(req);
      const cert = await loadFullCertificate(keyOf(req));
      if (!cert) return req.reject(404, 'Certificate not found.');
      checkCertificate(req, cert, { change: false });
      if (cert.status === 'Completed') {
        return req.reject(409, 'This certificate is already signed. Download the signed PDF instead.');
      }
      const pdf = await buildCertificatePdf(cert, await loadResults(cert.ID));
      // LargeBinary in a JSON response: send base64 text. A Buffer would be
      // serialized as {"type":"Buffer","data":[...]}, which the UI cannot read.
      return pdf.toString('base64');
    });

    // ------------------------------------------------------------------
    // Bound action: Certificates.signAndSubmit()
    // ------------------------------------------------------------------
    this.on('signAndSubmit', 'Certificates', async req => {
      userSuppliers(req);
      const id = keyOf(req);
      const cert = await loadFullCertificate(id);
      if (!cert) return req.reject(404, 'Certificate not found.');
      checkCertificate(req, cert); // own supplier, and not Completed

      // Status flow: Created -> InProgress (first draft save) -> Completed
      if (cert.status !== 'InProgress') {
        return req.reject(409, 'Save the results as a draft before signing.');
      }

      // Every characteristic needs a value and a valuation
      const results = await loadResults(id);
      const incomplete = results
        .filter(r => r.actualResult == null || r.valuation == null)
        .map(r => `${r.characteristic} ${r.featureName ?? ''}`.trim());
      if (incomplete.length) {
        return req.reject(400, `Please complete these characteristics before signing: ${incomplete.join(', ')}.`);
      }

      // Same PDF as the preview, plus the signature line
      const signedAt = new Date();
      const pdf = await buildCertificatePdf(cert, results, { signedBy: cert.supplierName, signedAt });

      // S/4 first: if it fails, the certificate stays InProgress and can be signed again
      await writeResultsToS4(cert, results);
      await attachPdfToLot(cert, pdf);

      // Store the PDF and complete the certificate in one statement.
      // The status condition stops two parallel signatures.
      const changed = await UPDATE(DbCertificates)
        .set({ pdf, status: 'Completed', signedBy: req.user.id, signedAt: signedAt.toISOString() })
        .where({ ID: id, status: 'InProgress' });
      if (!changed) return req.reject(409, 'This certificate was changed in the meantime. Please reload it.');
    });

    await super.init();
  }
};