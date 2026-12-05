using { API_INSPECTIONLOT_SRV as external } from './external/API_INSPECTIONLOT_SRV';
using {
  vqc.Certificates as DbCertificates,
  vqc.CertificateResults as DbCertificateResults,
  vqc.CertificateStatus as DbCertificateStatus
} from '../db/schema';

@path: 'vendor'
@requires: 'Vendor'
service VendorService {

  // One value per characteristic. For quantitative characteristics the
  // valuation is computed; for qualitative ones it is the vendor's choice.
  type ResultInput {
    ID             : UUID;
    actualResult   : String(255);
    valuation      : String(4);     // Pass / Fail, qualitative only
    additionalInfo : String(255);
  };

  // Remote entities: @restrict ... where is NOT pushed to S/4.
  // The supplier filter is added in vendor-service.js (before READ).

  // Read-only projection on the remote lot; READ is delegated to S/4
  @readonly
  entity InspectionLots as projection on external.A_InspectionLot {
    key InspectionLot,
        Material,
        Batch,
        Plant,
        InspectionLotText,
        InspectionLotType,
        InspectionLotQuantity,
        InspectionLotQuantityUnit,
        InspLotCreatedOnLocalDate,
        Supplier,
        BatchBySupplier,
        PurchasingDocument,
        PurchasingDocumentItem,
        MaterialRevisionLevel
  };

  // Read-only list for tile 1 (one row per PO line).
  // For the POC it is built from InspectionLots in vendor-service.js; it has no
  // table of its own. Later it can come from API_PURCHASEORDER_PROCESS_SRV.
  @readonly
  @cds.persistence.skip
  entity POItems {
    key purchaseOrder       : String(10);
    key poItem              : String(5);
        supplier            : String(10);
        supplierName        : String(80);
        material            : String(40);
        materialDescription : String(80);
        materialRevision    : String(2);
        plant               : String(4);
        city                : String(40);
        poDate              : Date;   // POC: creation date of the inspection lot
  } actions {
    // Validates the input, checks duplicates, finds the inspection lot of this
    // PO line and copies its characteristics into CertificateResults.
    // Status Created. Returns the ID of the new certificate.
    //
    // purchaseOrder ... materialRevision are shown read-only in the dialog
    // (pre-filled from the selected row). The server ignores them: it takes
    // the PO line from the URL and the material data from the lot.
    action createCertificate(
      purchaseOrder       : String(10),
      poItem              : String(5),
      material            : String(40),
      materialDescription : String(80),
      supplierBatch       : String(15),
      mfgDate             : Date,
      expiryDate          : Date,
      materialRevision    : String(2),
      revisionConfirmed   : Boolean
    ) returns UUID;
  };

  // Local entities, no drafts: status is handled by our own logic.
  // $user.supplier is multi-valued: CAP turns it into "supplier in (...)".
  // Vendors only READ these entities directly. Every change goes through an
  // action (createCertificate, saveDraft, signAndSubmit), so valuation, status
  // and the signed PDF cannot be written by hand.
  @restrict: [
    { grant: 'READ', to: 'Vendor', where: 'supplier = $user.supplier' },
    { grant: ['saveDraft', 'previewPdf', 'signAndSubmit'], to: 'Vendor', where: 'supplier = $user.supplier' }
  ]
  entity Certificates as projection on DbCertificates {
    *,
    // Colour of the status in the UI: 0 neutral, 2 orange, 3 green
    case status
      when 'InProgress' then 2
      when 'Completed'  then 3
      else 0
    end as statusCriticality : Integer
  } actions {
    // Saves the values, computes the valuation, status Created -> InProgress.
    // One entry per characteristic (rule 4.4 no. 5).
    action saveDraft(results : many ResultInput);

    // Returns the PDF (header + results) as base64. Stores nothing (rule 4.4 no. 8).
    action previewPdf() returns LargeBinary;

    // Stamps "Signed by <supplier name> on <date time>", stores the PDF in
    // "pdf", sets signedBy / signedAt and status Completed.
    action signAndSubmit();
  };

  @restrict: [
    { grant: 'READ', to: 'Vendor', where: 'certificate.supplier = $user.supplier' }
  ]
  entity CertificateResults as projection on DbCertificateResults;

  // Status texts (Created / In Progress / Completed) for the UI
  @readonly
  entity CertificateStatus as projection on DbCertificateStatus;
}
