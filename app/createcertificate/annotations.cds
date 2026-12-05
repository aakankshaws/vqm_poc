using VendorService as service from '../../srv/vendor-service';

// ---------------------------------------------------------------------------
// Create Certificate (app 1, tile 1) - section 4.1 of the build guide
// ---------------------------------------------------------------------------

annotate service.POItems with {
  purchaseOrder       @title: 'Purchase Order';
  poItem              @title: 'Item';
  supplier            @title: 'Supplier';
  supplierName        @title: 'Supplier Name';
  material            @title: 'Material';
  materialDescription @title: 'Material Description';
  materialRevision    @title: 'Revision';
  plant               @title: 'Plant';
  city                @title: 'City';
  poDate              @title: 'PO Date';
};

annotate service.POItems with @(
  // Read-only list built in vendor-service.js: no create/edit/delete, no free-text search
  Capabilities: {
    InsertRestrictions.Insertable: false,
    UpdateRestrictions.Updatable : false,
    DeleteRestrictions.Deletable : false,
    SearchRestrictions.Searchable: false
  },

  UI: {
    HeaderInfo: {
      TypeName      : 'PO Item',
      TypeNamePlural: 'PO Items',
      Title         : { Value: purchaseOrder },
      Description   : { Value: materialDescription }
    },

    // Filter bar. The server needs at least one of purchase order, material
    // or PO date (spec 4.1) and answers with a clear message otherwise.
    SelectionFields: [
      purchaseOrder,
      material,
      supplier,
      poDate
    ],

    // Table columns. Importance High: on small screens they move into the row.
    LineItem: [
      { Value: purchaseOrder,       ![@UI.Importance]: #High },
      { Value: poItem,              ![@UI.Importance]: #High },
      { Value: supplier,            ![@UI.Importance]: #High },
      { Value: supplierName,        ![@UI.Importance]: #High },
      { Value: material,            ![@UI.Importance]: #High },
      { Value: materialDescription, ![@UI.Importance]: #High },
      { Value: plant,               ![@UI.Importance]: #High },
      { Value: city,                ![@UI.Importance]: #High },
      { Value: materialRevision,    ![@UI.Importance]: #High },
      { Value: poDate,              ![@UI.Importance]: #High }
    ]
  }
);

// Labels of the action and its parameters. The dialog itself is
// webapp/ext/CreateCertificateDialog.fragment.xml (FE's standard action dialog
// shows a Boolean as a Yes/No dropdown; the spec asks for a checkbox).
annotate service.POItems actions {
  createCertificate @Common.Label: 'Create Certificate' (
    purchaseOrder       @title: 'Purchase Order',
    poItem              @title: 'Item',
    material            @title: 'Material',
    materialDescription @title: 'Material Description',
    supplierBatch       @title: 'Supplier Batch',
    mfgDate             @title: 'Manufacturing Date',
    expiryDate          @title: 'Expiry Date',
    materialRevision    @title: 'Material Revision',
    revisionConfirmed   @title: 'Confirm Material Revision'
  )
};
