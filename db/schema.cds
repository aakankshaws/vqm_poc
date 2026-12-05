using { cuid, managed } from '@sap/cds/common';

namespace vqc;

@assert.unique: {
  matRevBatch: [ material, materialRevision, supplierBatch ]
}
entity Certificates : cuid, managed {
  // From the selected PO line
  purchaseOrder       : String(10);
  poItem              : String(5);

  material            : String(40);
  materialDescription : String(80);
  materialRevision    : String(2);          // must be confirmed in the dialog

  plant               : String(4);
  city                : String(40);

  supplier            : String(10);         // used for the security filter
  supplierName        : String(80);
  supplierBatch       : String(15) @mandatory;  // part of the unique key

  mfgDate             : Date;
  expiryDate          : Date;

  inspectionLot       : String(12);         // link to S/4
  status              : String(20) enum {
    Created;
    InProgress;
    Completed;
  } default 'Created';
  revisionConfirmed   : Boolean default false;

  // Audit of the signature
  signedBy            : String;
  signedAt            : Timestamp;

  // Signed PDF
  @Core.MediaType: 'application/pdf'
  pdf                 : LargeBinary;

  results             : Composition of many CertificateResults
                          on results.certificate = $self;

  // Display text of the status (no extra column, joined on read)
  statusInfo          : Association to CertificateStatus
                          on statusInfo.code = status;
}

// Code list for the status: texts for the UI and the value help of the filter
entity CertificateStatus {
  key code : String(20);
      name : String(40);
}

entity CertificateResults : cuid {
  certificate    : Association to Certificates;   // back-link
  operation      : String(8);
  characteristic : String(8);
  featureName    : String(80);
  type           : String(12) enum {
    Qualitative;
    Quantitative;
  };
  lowerLimit     : Decimal(17, 6);
  upperLimit     : Decimal(17, 6);
  uom            : String(3);
  actualResult   : String;
  valuation      : String(4) enum {              // null = not yet valuated
    Pass;
    Fail;
  };
  additionalInfo : String(255);
}
