# Getting Started

Welcome to your new CAP project.

It contains these folders and files, following our recommended project layout:
This project was created with the command 
mkdir vqm-poc
cd vqm-poc
cds init
npm i
npm init -y | to create package.json

File or Folder | Purpose
---------|----------
`app/` | content for UI frontends goes here
`db/` | your domain models and data go here
`srv/` | your service models and code go here
`readme.md` | this getting started guide

## Next Steps

- Open a new terminal and run `cds watch`
- (in VS Code simply choose _**Terminal** > Run Task > cds watch_)
- Start with your domain model, in a CDS file in `db/`

## Learn More
inspection lot - request to inspect like a inspection file. 
inspection plan - template that defines how a material should be inspected
characteristic - A single property being checked
Learn more at <https://cap.cloud.sap>.

## Phase 4 - App 2: Certificate List + Result Recording

Run `npm run watch-certificatelist` (or `cds watch` and open
<http://localhost:4004/certificatelist/webapp/index.html>). Log in as `vendor1` / `vendor1`.

File | What it does
---------|----------
`app/services.cds` | Loads the annotations of every UI app
`app/certificatelist/annotations.cds` | List Report: filter bar, columns, header info, status colours, no Create/Delete
`app/certificatelist/webapp/manifest.json` | List Report on `Certificates`; the row opens the custom page `ResultRecording` (FPM)
`.../ext/resultrecording/ResultRecording.view.xml` | Result Recording: header, characteristics table, Save as Draft / Cancel / Proceed, Download PDF
`.../ext/resultrecording/ResultRecording.controller.js` | Loads the certificate, live valuation, calls `saveDraft`, `previewPdf`, `signAndSubmit`
`.../ext/resultrecording/PdfPreviewDialog.fragment.xml` | Proceed: PDF preview in an iframe (blob URL), Acknowledge / Close
`.../ext/resultrecording/valuation.js` | Client copy of `srv/lib/valuation.js`; `test/valuation-client.test.js` keeps both in sync
`db/data/vqc-CertificateStatus.csv` | Status texts for the list and the Status filter

Notes
- Status colour: `statusCriticality` is calculated in `srv/vendor-service.cds` (0 Created, 2 In Progress, 3 Completed).
- Proceed shows the **saved** values. With unsaved changes the page asks to save the draft first.
- Acknowledge is enabled only when every characteristic has a result; the server checks this again.
- `index.html` loads SAPUI5 1.136 (LTS) from ui5.sap.com.
- Phase 7: change the `mainService` URI in `manifest.json` to the relative `odata/v4/vendor/` for the managed approuter.

## Phase 5 - App 1: Create Certificate

Run `npm run watch-createcertificate` (or open
<http://localhost:4004/createcertificate/webapp/index.html>). Log in as `vendor1` / `vendor1`,
filter by purchase order (e.g. `4500000101`), material or PO date, choose **Go**, select a line,
then **Create Certificate**.

File | What it does
---------|----------
`app/createcertificate/annotations.cds` | List Report on `POItems`: filter bar, columns, action labels
`app/createcertificate/webapp/manifest.json` | List Report (single selection, no initial load), toolbar action, inbound `Certificate-create`, outbound `CertificateDisplay`
`.../ext/CreateCertificateAction.js` | Opens the dialog, runs `createCertificate` via `editFlow.invokeAction`, navigates to app 2
`.../ext/CreateCertificateDialog.fragment.xml` | The dialog: PO / item / material read-only, batch (max 15), dates, revision checkbox
`app/certificatelist/webapp/manifest.json` | Inbound `Certificate-display` (parameter `ID`): FE opens Result Recording of that certificate

Notes
- `createCertificate` is now bound to the PO line:
  `POST /POItems(purchaseOrder='…',poItem='…')/VendorService.createCertificate`.
  The PO line comes from the URL; material data comes from the inspection lot, never from the client.
- POItems needs a purchase order, material or PO date filter (spec 4.1); otherwise 400.
- Validation errors name their field (`target`), e.g. `revisionConfirmed`.
- The toolbar button is a manifest action with a dialog of its own instead of `UI.DataFieldForAction`:
  FE's standard dialog shows a Boolean as a Yes/No dropdown (the spec wants a checkbox), and FE gives
  no extension hook the action result, so the new certificate ID would be unknown.
- In a launchpad the app navigates by intent (`Certificate-display?ID=…`). Opened stand-alone it opens
  `certificatelist/webapp/index.html#/Certificates(<ID>)` directly (local development only).
- Mock lots now carry `MaterialRevisionLevel`; the certificate takes its revision from the lot.
- PO date, supplier name and city are POC placeholders (lot date, "Supplier <ID>", empty) until the
  purchase order / business partner APIs are added (stretch goals 2 and 3).

## Phase 6 - Local launchpad

Run `npm run watch-launchpad` (or open <http://localhost:4004/flpSandbox.html>) and log in as
`vendor1` / `vendor1`. The home page has the two tiles **Create Certificate** and **Certificate List**.

The whole flow of section 1 works by clicking only: Create Certificate tile, filter, select a PO line,
dialog, Result Recording of the new certificate (cross-app navigation `Certificate-display?ID=…`),
Save as Draft, Proceed, Acknowledge, Download PDF; the SAP logo goes home; the Certificate List tile
shows the certificates and continues drafts.

- `app/flpSandbox.html` is a hand-written sandbox (no extra npm package). It registers both intents;
  their titles and icons are only used locally. In Work Zone the tiles come from each app's
  `crossNavigation.inbounds` in `manifest.json`.
- Search in the shell header is switched off (the apps do not provide search).
