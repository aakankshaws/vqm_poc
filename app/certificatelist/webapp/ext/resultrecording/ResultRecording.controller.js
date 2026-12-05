sap.ui.define(
  [
    "sap/fe/core/PageController",
    "sap/ui/model/json/JSONModel",
    "sap/ui/core/Fragment",
    "sap/ui/core/format/DateFormat",
    "sap/base/i18n/ResourceBundle",
    "sap/base/strings/formatMessage",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "./valuation"
  ],
  function (PageController, JSONModel, Fragment, DateFormat, ResourceBundle, formatMessage, MessageBox, MessageToast, valuation) {
    "use strict";

    // Texts for formatters and messages (formatters run before the i18n model reaches the view)
    const bundle = ResourceBundle.create({ bundleName: "vqmpoc.certificatelist.i18n.i18n" });
    const t = (key, args) => bundle.getText(key, args);

    const NS = "VendorService."; // namespace of the bound actions
    const CERT_COLUMNS = [
      "ID", "inspectionLot", "status", "createdAt", "purchaseOrder", "poItem",
      "material", "materialDescription", "materialRevision", "plant", "city",
      "supplier", "supplierName", "supplierBatch", "mfgDate", "expiryDate",
      "signedBy", "signedAt"
    ];
    const RESULT_COLUMNS = [
      "ID", "operation", "characteristic", "featureName", "type",
      "lowerLimit", "upperLimit", "uom", "actualResult", "valuation", "additionalInfo"
    ];

    const dateFormat = DateFormat.getDateInstance({ style: "medium" });
    const dateTimeFormat = DateFormat.getDateTimeInstance({ style: "medium" });

    // OData returns Edm.Binary as base64 (or base64url)
    function base64ToBlob(b64, type) {
      let s = String(b64).replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      const bin = atob(s);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type });
    }

    // invoke() is the name since UI5 1.123, execute() before
    const run = op => (op.invoke ? op.invoke() : op.execute());

    // Message of a failed OData request
    const errorText = err => (err && (err.error?.message || err.message)) || String(err);

    return PageController.extend("vqmpoc.certificatelist.ext.resultrecording.ResultRecording", {
      // ------------------------------------------------------------------
      // Formatters (referenced as .fmt.xxx in the view)
      // ------------------------------------------------------------------
      fmt: {
        statusText: s => ({ Created: "Created", InProgress: "In Progress", Completed: "Completed" })[s] || s || "",
        // Same colours as the list: Created neutral, In Progress orange, Completed green
        statusState: s => ({ InProgress: "Warning", Completed: "Success" })[s] || "None",
        valuationText: v => (v === "Pass" ? t("rrPass") : v === "Fail" ? t("rrFail") : t("rrNotValuated")),
        valuationIcon: v =>
          v === "Pass" ? "sap-icon://sys-enter-2" : v === "Fail" ? "sap-icon://error" : "sap-icon://question-mark",
        valuationState: v => (v === "Pass" ? "Success" : v === "Fail" ? "Error" : "None"),
        // Decimal limits may come as "49.900000": show 49.9
        limit: v => (v === null || v === undefined || v === "" ? "" : String(Number(v))),
        date: v => (v ? dateFormat.format(new Date(`${v}T00:00:00`)) : ""),
        dateTime: v => (v ? dateTimeFormat.format(new Date(v)) : ""),
        signedText: (name, at) => (at ? t("rrSignedText", [name || "", dateTimeFormat.format(new Date(at))]) : ""),
        format: (pattern, ...args) => (pattern ? formatMessage(pattern, args) : "")
      },

      // ------------------------------------------------------------------
      // Lifecycle
      // ------------------------------------------------------------------
      onInit: function () {
        PageController.prototype.onInit.apply(this, arguments);
        this._rr = new JSONModel({ busy: false, editable: false, dirty: false, cert: {}, results: [], preview: {} });
        this.getView().setModel(this._rr, "rr");

        // Fiori elements sets the binding context /Certificates(<ID>) when the route matches.
        // Load the certificate each time it points to another one.
        this.getView().attachModelContextChange(this._onContextChange, this);
      },

      onExit: function () {
        this._certBinding?.destroy();
        this._revokePreviewUrl();
      },

      _onContextChange: function () {
        const ctx = this.getView().getBindingContext();
        const path = ctx && ctx.getPath();
        if (path && path !== this._path) {
          this._path = path;
          this._load();
        }
      },

      // ------------------------------------------------------------------
      // Load (always from the server: it is the source of truth)
      // ------------------------------------------------------------------
      _load: async function () {
        const model = this.getView().getModel();
        this._certBinding?.destroy();
        this._certBinding = model.bindContext(this._path, null, {
          $select: CERT_COLUMNS.join(","),
          $expand: {
            results: {
              $select: RESULT_COLUMNS.join(","),
              $orderby: "operation,characteristic"
            }
          }
        });

        this._rr.setProperty("/busy", true);
        try {
          // copy: the object of the OData cache must not be changed
          const data = JSON.parse(JSON.stringify(await this._certBinding.requestObject()));
          const results = (data.results || []).map(r => ({
            ...r,
            actualResult: r.actualResult ?? "",
            additionalInfo: r.additionalInfo ?? "",
            valueState: "None"
          }));
          delete data.results;
          this._rr.setData({
            busy: false,
            editable: data.status !== "Completed",
            dirty: false,
            cert: data,
            results,
            preview: {}
          });
        } catch (err) {
          this._rr.setProperty("/busy", false);
          MessageBox.error(errorText(err));
        }
      },

      // Refresh everything that shows this certificate (also the list behind this page)
      _reload: async function () {
        try {
          this.getView().getModel().refresh();
        } catch (e) {
          /* a binding with pending changes cannot be refreshed - nothing to do */
        }
        await this._load();
      },

      // ------------------------------------------------------------------
      // Live valuation (same rounding rule as the server, see ./valuation.js)
      // ------------------------------------------------------------------
      onQuantitativeChange: function (event) {
        const ctx = event.getSource().getBindingContext("rr");
        const row = ctx.getObject();
        const text = event.getParameter("value");
        const value = valuation.parseEntry(text);

        row.actualResult = text;
        if (Number.isNaN(value)) {
          row.valueState = "Error";
          row.valuation = null;
        } else {
          row.valueState = "None";
          row.valuation = value === null ? null : valuation.valuate(value, row.lowerLimit, row.upperLimit).valuation;
        }
        this._rr.setProperty(ctx.getPath(), row);
        this._rr.setProperty("/dirty", true);
      },

      onQualitativeChange: function (event) {
        const ctx = event.getSource().getBindingContext("rr");
        const key = event.getParameter("selectedItem")?.getKey() || "";
        this._rr.setProperty(`${ctx.getPath()}/actualResult`, key);
        this._rr.setProperty(`${ctx.getPath()}/valuation`, key || null);
        this._rr.setProperty("/dirty", true);
      },

      onInfoChange: function () {
        this._rr.setProperty("/dirty", true);
      },

      _hasInvalidInput: function () {
        return this._rr.getProperty("/results").some(r => r.valueState === "Error");
      },

      // ------------------------------------------------------------------
      // Bound actions
      // ------------------------------------------------------------------
      _invoke: async function (name, params) {
        const op = this.getView()
          .getModel()
          .bindContext(`${NS}${name}(...)`, this._certBinding.getBoundContext());
        Object.entries(params || {}).forEach(([k, v]) => op.setParameter(k, v));
        try {
          await run(op);
          return op.getBoundContext().getObject();
        } finally {
          setTimeout(() => op.destroy(), 0);
        }
      },

      _saveDraft: async function () {
        const results = this._rr.getProperty("/results").map(r => ({
          ID: r.ID,
          actualResult: String(r.actualResult ?? "").trim() || null,
          // quantitative: the server computes the valuation itself
          valuation: r.type === "Quantitative" ? null : r.valuation || null,
          additionalInfo: String(r.additionalInfo ?? "").trim() || null
        }));
        await this._invoke("saveDraft", { results });
        MessageToast.show(t("rrSaved"));
        await this._reload(); // show what the server stored (rounded values, its valuation)
      },

      // ------------------------------------------------------------------
      // Footer: Save as Draft / Cancel / Proceed
      // ------------------------------------------------------------------
      onSaveDraft: async function () {
        if (this._hasInvalidInput()) return MessageBox.error(t("rrFixInputs"));
        this._rr.setProperty("/busy", true);
        try {
          await this._saveDraft();
        } catch (err) {
          MessageBox.error(errorText(err));
        } finally {
          this._rr.setProperty("/busy", false);
        }
      },

      onCancel: function () {
        const leave = () => {
          this._rr.setProperty("/dirty", false);
          this._path = null; // load again when the vendor comes back
          this.routing.navigateToRoute("CertificatesList");
        };
        if (!this._rr.getProperty("/dirty")) return leave();
        MessageBox.warning(t("rrDiscardChanges"), {
          actions: [t("rrDiscard"), MessageBox.Action.CANCEL],
          emphasizedAction: t("rrDiscard"),
          onClose: action => action === t("rrDiscard") && leave()
        });
      },

      onProceed: async function () {
        if (this._hasInvalidInput()) return MessageBox.error(t("rrFixInputs"));

        // The preview is built from the saved values. Unsaved changes: save first, if the vendor agrees.
        if (this._rr.getProperty("/dirty")) {
          const save = t("rrSaveAndProceed");
          const answer = await new Promise(resolve =>
            MessageBox.confirm(t("rrSaveFirst"), {
              actions: [save, MessageBox.Action.CANCEL],
              emphasizedAction: save,
              onClose: resolve
            })
          );
          if (answer !== save) return;
          this._rr.setProperty("/busy", true);
          try {
            await this._saveDraft();
          } catch (err) {
            this._rr.setProperty("/busy", false);
            return MessageBox.error(errorText(err));
          }
        } else if (this._rr.getProperty("/cert/status") === "Created") {
          return MessageBox.information(t("rrNotSavedYet"));
        }

        this._rr.setProperty("/busy", true);
        try {
          const { value } = await this._invoke("previewPdf"); // stores nothing (rule 4.4 no. 8)
          this._revokePreviewUrl();
          this._previewUrl = URL.createObjectURL(base64ToBlob(value, "application/pdf"));

          const results = this._rr.getProperty("/results");
          const open = results.filter(r => !r.actualResult || !r.valuation).length;
          this._rr.setProperty("/preview", {
            html: `<iframe src="${this._previewUrl}" title="${t("rrPreviewTitle")}" style="width:100%;height:65vh;border:0"></iframe>`,
            incompleteText: open ? t("rrIncomplete", [open, results.length]) : ""
          });
          (await this._getPreviewDialog()).open();
        } catch (err) {
          MessageBox.error(errorText(err));
        } finally {
          this._rr.setProperty("/busy", false);
        }
      },

      // ------------------------------------------------------------------
      // Preview dialog: Acknowledge / Close
      // ------------------------------------------------------------------
      _getPreviewDialog: async function () {
        if (!this._previewDialog) {
          this._previewDialog = await Fragment.load({
            id: this.getView().getId(),
            name: "vqmpoc.certificatelist.ext.resultrecording.PdfPreviewDialog",
            controller: this
          });
          this.getView().addDependent(this._previewDialog);
        }
        return this._previewDialog;
      },

      onAcknowledge: async function () {
        const dialog = await this._getPreviewDialog();
        dialog.setBusy(true);
        try {
          await this._invoke("signAndSubmit");
          dialog.close();
          MessageToast.show(t("rrSignedOk"));
          await this._reload(); // now Completed: read-only, Download PDF
        } catch (err) {
          MessageBox.error(errorText(err));
        } finally {
          dialog.setBusy(false);
        }
      },

      onClosePreview: function () {
        this._previewDialog?.close();
      },

      onPreviewAfterClose: function () {
        this._rr.setProperty("/preview", {});
        this._revokePreviewUrl();
      },

      _revokePreviewUrl: function () {
        if (this._previewUrl) URL.revokeObjectURL(this._previewUrl);
        this._previewUrl = null;
      },

      // ------------------------------------------------------------------
      // Completed: Download PDF  (GET /Certificates(<ID>)/pdf)
      // ------------------------------------------------------------------
      onDownloadPdf: async function () {
        const cert = this._rr.getProperty("/cert");
        const url = `${this.getView().getModel().getServiceUrl()}Certificates(${cert.ID})/pdf`;
        this._rr.setProperty("/busy", true);
        try {
          const res = await fetch(url, { credentials: "same-origin" });
          if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
          const blobUrl = URL.createObjectURL(await res.blob());
          const a = document.createElement("a");
          a.href = blobUrl;
          a.download = `Certificate_${cert.inspectionLot}_${cert.supplierBatch}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        } catch (err) {
          MessageBox.error(errorText(err));
        } finally {
          this._rr.setProperty("/busy", false);
        }
      }
    });
  }
);
