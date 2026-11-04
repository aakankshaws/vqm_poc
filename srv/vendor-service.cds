using { API_INSPECTIONLOT_SRV as external } from './external/API_INSPECTIONLOT_SRV';
using { vqc.Certificates as DbCertificates, vqc.CertificateResults as DbCertificateResults } from '../db/schema';

@path: '/vendor'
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
        PurchasingDocumentItem
  };

  // Read-only list for tile 1.
  // For the POC, built from InspectionLots (distinct PO / item / material / plant / supplier)
  @readonly
  entity POItems as select from InspectionLots {
    key PurchasingDocument     as purchaseOrder,
    key PurchasingDocumentItem as poItem,
    key Material               as material,
    key Plant                  as plant,
    key Supplier               as supplier
  } group by
    PurchasingDocument,
    PurchasingDocumentItem,
    Material,
    Plant,
    Supplier;

  // Local entities, no drafts: status is handled by our own logic.
  // $user.supplier is multi-valued: CAP turns it into "supplier in (...)"
  @restrict: [
    { grant: '*', to: 'Vendor', where: 'supplier = $user.supplier' }
  ]
  entity Certificates as projection on DbCertificates actions {
    // Saves the values, computes the valuation, status Created -> InProgress.
    // One entry per characteristic (rule 4.4 no. 5).
    action saveDraft(results : many ResultInput);
  };

  @restrict: [
    { grant: '*', to: 'Vendor', where: 'certificate.supplier = $user.supplier' }
  ]
  entity CertificateResults as projection on DbCertificateResults;

  // Validates the input, checks duplicates, finds the inspection lot and copies
  // its characteristics into CertificateResults. Status Created. Returns the ID.
  action createCertificate(
    purchaseOrder     : String(10),
    poItem            : String(5),
    supplierBatch     : String(15),
    mfgDate           : Date,
    expiryDate        : Date,
    revisionConfirmed : Boolean
  ) returns UUID;
}
