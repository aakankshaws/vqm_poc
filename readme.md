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
