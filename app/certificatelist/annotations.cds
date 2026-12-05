using VendorService as service from '../../srv/vendor-service';

// ---------------------------------------------------------------------------
// Certificate List (app 2, tile 2) - section 4.2 of the build guide
// ---------------------------------------------------------------------------

// Labels
annotate service.Certificates with {
  ID                  @UI.Hidden;
  inspectionLot       @title: 'Inspection Lot';
  status              @title: 'Status'
                      @Common.Text: statusInfo.name
                      @Common.TextArrangement: #TextOnly
                      @Common.ValueListWithFixedValues
                      @Common.ValueList: {
                        CollectionPath: 'CertificateStatus',
                        Parameters: [
                          { $Type: 'Common.ValueListParameterInOut', LocalDataProperty: status, ValueListProperty: 'code' },
                          { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'name' }
                        ]
                      };
  statusCriticality   @UI.Hidden;
  material            @title: 'Material';
  materialDescription @title: 'Material Description';
  materialRevision    @title: 'Revision';
  plant               @title: 'Plant';
  city                @title: 'City';
  supplier            @title: 'Supplier';
  supplierName        @title: 'Supplier Name';
  supplierBatch       @title: 'Supplier Batch';
  purchaseOrder       @title: 'Purchase Order';
  poItem              @title: 'Item';
  mfgDate             @title: 'Manufacturing Date';
  expiryDate          @title: 'Expiry Date';
  revisionConfirmed   @title: 'Revision Confirmed';
  signedBy            @title: 'Signed By';
  signedAt            @title: 'Signed On';
  createdAt           @title: 'Created On'
                      @UI.HiddenFilter: false; // managed hides it from filters by default
  pdf                 @title: 'Signed PDF';
};

annotate service.CertificateStatus with {
  code @title: 'Status' @Common.Text: name @Common.TextArrangement: #TextOnly;
  name @title: 'Status';
};

// Vendors never create, edit or delete certificates in the list.
// Creating happens in app 1, changes only through the actions.
annotate service.Certificates with @(
  Capabilities: {
    InsertRestrictions.Insertable: false,
    UpdateRestrictions.Updatable : false,
    DeleteRestrictions.Deletable : false
  },

  UI: {
    HeaderInfo: {
      TypeName      : 'Certificate',
      TypeNamePlural: 'Certificates',
      Title         : { Value: inspectionLot },
      Description   : { Value: materialDescription }
    },

    // Filter bar
    SelectionFields: [
      inspectionLot,
      material,
      plant,
      supplier,
      supplierBatch,
      status,
      createdAt
    ],

    // Table columns. Importance High: on small screens they move into the
    // row ("pop-in") instead of being hidden.
    LineItem: [
      { Value: inspectionLot, ![@UI.Importance]: #High },
      { Value: status, Criticality: statusCriticality, CriticalityRepresentation: #WithoutIcon, ![@UI.Importance]: #High },
      { Value: material, ![@UI.Importance]: #High },
      { Value: materialDescription, ![@UI.Importance]: #High },
      { Value: materialRevision, ![@UI.Importance]: #High },
      { Value: plant, ![@UI.Importance]: #High },
      { Value: supplier, ![@UI.Importance]: #High },
      { Value: supplierBatch, ![@UI.Importance]: #High },
      { Value: createdAt, ![@UI.Importance]: #High }
    ],

    // Newest first
    PresentationVariant: {
      SortOrder     : [ { Property: createdAt, Descending: true } ],
      Visualizations: [ '@UI.LineItem' ]
    }
  }
);
