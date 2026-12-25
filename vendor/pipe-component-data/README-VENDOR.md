# Vendored: pipe-component-data

Snapshot of the PipeComponentData repository
(`PipeComponentData-main.zip` archived in the 3D_Viewer repository at commit `1a33ec0`),
with `fromUxmlXml-plain-attr-header.patch` applied.

- Integrity: `VENDOR-MANIFEST.json` (sha256 per file + treeSha256), verified by
  `tests/pcd-vendor.smoke.mjs` (`npm run test:pcd`).
- **Vendored files are read-only downstream.** Bug fixes go to the upstream repo;
  then re-vendor and refresh the manifest. Never edit `src/**` here.
- Imported via the import-map entry `"pipe-component-data"` in `index.html`, so this
  vendored copy can later be swapped for a pinned CDN/git dependency without changing
  any call sites.
