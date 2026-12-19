# Keep the shell-surface root when remapping an outlet's host station

An authored OLET attachment has two distinct locations. Its `anchor`
fraction locates the station along the host **centreline**. Its
`lastPoint` is the last known physical root on the shell surface and is
used for unresolved geometry. Resizing a straight host while holding
the attachment station changes the fraction, not the root. If a generic
span operation cannot reattach the outlet, it must still retain that
physical fallback, without inventing a centreline root.

A local fitting fit now also checks the proposed hosted saddle after
remapping. A still-valid centreline station does not prove there is
enough pipe for the saddle footprint. If the fitting fit cannot preserve
the authored saddle or would move its root/face, both preview and apply
refuse; no partial catalogue-only change is committed for this case.
Ordinary support offset behavior and existing keep-port placement
semantics are unchanged.

The 8×4 tee benchmark uses the pinned 356 mm run span, 156 mm branch
takeout and an explicitly selected mating pipe OD; the source tee OD is
retained as provenance rather than silently overwritten. The previous
preview reported valid visible saddles but moved both stored fallback
roots 109.55 mm into the NPS 8 pipe axis. The regression verifies both
resolved and fallback geometry, native save/reopen, and project history.
It also tests an outlet whose axis station remains on a shortened pipe
but whose saddle footprint is clipped.

This is geometry and persistence validation, not selection of a pressure
class, material or fabrication approval.
