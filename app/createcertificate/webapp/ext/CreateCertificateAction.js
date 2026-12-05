/**
 * Toolbar action "Create Certificate" of the PO item list (spec 4.1).
 *
 * 1. Opens the Create Certificate dialog for the selected PO line:
 *    PO / item / material / description read-only, supplier batch (max 15),
 *    manufacturing and expiry date, and a checkbox to confirm the revision.
 *    Create stays disabled until the input is valid. The server checks the
 *    same rules again (and the duplicate rule).
 * 2. Runs the bound action POItems/createCertificate through FE
 *    (editFlow.invokeAction: busy indicator and server messages by FE).
 * 3. Navigates to the Result Recording page of the new certificate in app 2
 *    (outbound CertificateDisplay = intent Certificate-display, parameter ID).
 *
 * Why a dialog of our own instead of FE's standard action dialog
 * (UI.DataFieldForAction + UI.ParameterDefaultValue): FE renders a Boolean
 * parameter as a Yes/No dropdown, not as the checkbox the spec asks for, and
 * it does not hand the action result (the new ID) to any extension hook.
 *
 * "this" in onCreate is the ExtensionAPI of the List Report.
 */
sap.ui.define(
  [
    "sap/ui/core/Fragment",
    "sap/ui/model/json/JSONModel",
    "sap/base/strings/formatMessage",
    "sap/m/MessageToast"
  ],
  function (Fragment, JSONModel, formatMessage, MessageToast) {
    "use strict";

    const ACTION = "VendorService.createCertificate";
    const BATCH_MAX = 15;

    const today = () => new Date().toISOString().slice(0, 10);

    // Same rules as the server (srv/vendor-service.js, createCertificate).
    // Returns { field: message } for the fields that are not valid yet.
    function validate(d, text) {
      const errors = {};
      const batch = (d.supplierBatch || "").trim();
      if (!batch) errors.supplierBatch = text("ccErrBatchRequired");
      else if (batch.length > BATCH_MAX) errors.supplierBatch = text("ccErrBatchLength", [BATCH_MAX]);
      if (!d.mfgDate) errors.mfgDate = text("ccErrRequired");
      else if (d.mfgDate > today()) errors.mfgDate = text("ccErrMfgFuture");
      if (!d.expiryDate) errors.expiryDate = text("ccErrRequired");
      else if (d.mfgDate && d.expiryDate <= d.mfgDate) errors.expiryDate = text("ccErrExpiry");
      if (d.revisionConfirmed !== true) errors.revisionConfirmed = text("ccErrRevision");
      return errors;
    }

    // Inside a launchpad (sandbox or Work Zone) we navigate by intent. Opened
    // stand-alone (index.html under cds watch) there is no launchpad: open app 2
    // directly - only meant for local development.
    const inLaunchpad = () => !!sap.ui.require("sap/ushell/Container");

    return {
      onCreate: async function (_pageContext, selectedContexts) {
        const poItem = selectedContexts && selectedContexts[0];
        if (!poItem) return;

        const api = this; // ExtensionAPI
        const bundle = api.getModel("i18n").getResourceBundle();
        const text = (key, args) => bundle.getText(key, args);
        const line = await poItem.requestObject();

        const model = new JSONModel({
          purchaseOrder: line.purchaseOrder,
          poItem: line.poItem,
          material: line.material,
          materialDescription: line.materialDescription,
          materialRevision: line.materialRevision,
          supplierBatch: "",
          mfgDate: null,
          expiryDate: null,
          revisionConfirmed: false,
          today: new Date(),
          touched: {}, // show a field's error only after the user changed it
          errors: {},
          valid: false
        });

        const refresh = () => {
          const d = model.getData();
          const all = validate(d, text);
          const shown = {};
          Object.keys(all).forEach(k => { if (d.touched[k]) shown[k] = all[k]; });
          model.setProperty("/errors", shown);
          model.setProperty("/valid", Object.keys(all).length === 0);
        };

        let dialog;
        const handler = {
          formatMessage: (pattern, ...args) => (pattern ? formatMessage(pattern, args) : ""),

          onChange: function (event) {
            const id = event.getSource().getId().split("--").pop().replace(/^cc/, "");
            const field = id.charAt(0).toLowerCase() + id.slice(1);
            model.setProperty(`/touched/${field}`, true);
            if (field === "mfgDate") model.setProperty("/touched/expiryDate", !!model.getProperty("/expiryDate"));
            refresh();
          },

          onCancel: () => dialog.close(),
          onAfterClose: () => dialog.destroy(),

          onCreate: async function () {
            // Show every open error, then stop if anything is wrong
            ["supplierBatch", "mfgDate", "expiryDate", "revisionConfirmed"].forEach(f =>
              model.setProperty(`/touched/${f}`, true)
            );
            refresh();
            if (!model.getProperty("/valid")) return;

            const d = model.getData();
            const parameterValues = [
              { name: "purchaseOrder", value: d.purchaseOrder },
              { name: "poItem", value: d.poItem },
              { name: "material", value: d.material },
              { name: "materialDescription", value: d.materialDescription },
              { name: "supplierBatch", value: d.supplierBatch.trim() },
              { name: "mfgDate", value: d.mfgDate },
              { name: "expiryDate", value: d.expiryDate },
              { name: "materialRevision", value: d.materialRevision },
              { name: "revisionConfirmed", value: true }
            ];

            let result;
            dialog.setBusy(true);
            try {
              result = await api.editFlow.invokeAction(ACTION, {
                contexts: poItem,
                model: poItem.getModel(),
                label: text("createCertificate"),
                parameterValues,
                skipParameterDialog: true
              });
            } catch (e) {
              // FE already showed the server message (e.g. "Certificate already exists").
              // Keep the dialog open so the vendor can correct the input.
              return;
            } finally {
              dialog.setBusy(false);
            }

            // The action returns the ID of the new certificate (Edm.Guid)
            const id = result && result.getObject() && result.getObject().value;
            dialog.close();
            if (!id) return;
            MessageToast.show(text("created"));

            if (inLaunchpad()) {
              // outbound "CertificateDisplay" in manifest.json = intent Certificate-display
              api.intentBasedNavigation.navigateOutbound("CertificateDisplay", { ID: id });
            } else {
              window.location.href = new URL(
                `../../certificatelist/webapp/index.html#/Certificates(${id})`,
                window.location.href
              ).href;
            }
          }
        };

        dialog = await Fragment.load({
          name: "vqmpoc.createcertificate.ext.CreateCertificateDialog",
          controller: handler
        });
        dialog.setModel(model, "cc");
        dialog.setModel(api.getModel("i18n"), "i18n");
        refresh();
        dialog.open();
      }
    };
  }
);
