# Engineering catalogue integration candidate

This draft combines the reviewed heads below on main b562b1dbbf28df1c4acaf9c88e5716ad6b49280d. Do not merge the separate PRs or deploy this candidate as part of testing.

| PR | Exact source head | Change retained |
|---|---|---|
| #88 | 2a037cff192ff4d19f058a5a4ce38a94926d1df7 | Opt-in centre-fixed reducer fit |
| #89 | aaae561f34f235931347cff694d8fba2f35f1971 | Physical olet root, fallback and saddle checks |
| #90 | 8f5b358173a6235880ea8e6c3cfeda29f4a55a6c | Typed BW macro and facing rules |
| #91 | c4fc6c1138448af79d1b8ef55cb39bc823006d88 | Six read-only NPS 8 gate layout references |
| #92 | 01365d56f7e4be62412e39665799f26ab28e4540 | MTO function/host dimensions and schedule summary |

- [x] Preserve #90 → #91 ancestry. Reconcile the catalogue import conflict by keeping both BW and reducer mode imports; their feature paths remain distinct.
- [x] Reconcile the runtime workflow by preserving every source test gate. Both changes to fitting replacement apply at distinct lines.
- [x] Generate exact pinned catalogue, including Layout Only sidecar. 75 local Node tests passed on the combined source.
- [x] Staged Linux Chromium on the real 8-inch fixture: reducer UI 152 mm, tee worker path 356 × 156 mm under explicit host OD, both saddles and fallback roots protected, four stations and seven restraints unchanged, six BW references and 300/419 mm read-only previews, byte-identical MTO across preview, two exact undos/redos and fresh native reopen.
- [ ] Installed Windows Chrome replay and hosted checks. Report them separately from the staged Chromium run.

Project models, screenshots and generated catalogue files are excluded from this branch. Catalogue approvals and solver/engineering defaults are not changed.
