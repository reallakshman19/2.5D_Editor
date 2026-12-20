# R08 · Protect pending engineering recovery

The shared close/reload guard previously checked only the native CAD dirty flag. Engineering showed that recovery was pending but did not block accidental reload during that window. The same guard now protects an authored engineering model or history change not present in the last affirmed recovery or the opened source. A preview or selection change is not an authored edit. An exact recovery acknowledgement clears the warning. The browser's native prompt does not promise recovery after crash or a user choosing to leave. A download started is not treated as a confirmed durable recovery.

Actual installed Windows Chrome 159, original project opened locally:

- Close after preview: recovered revision 1 with no unpublished edit.
- Close after Apply with persistence deliberately held before its lease: unsaved local node at Z=3125 mm, previously acknowledged revision 1 stayed at Z=3000 mm. Fresh tab reopened only the acknowledged state.
- After allowing a write: a fresh tab reopened revision 2 at Z=3125 mm; recovered Undo returned exactly to Z=3000 mm and Redo restored Z=3125 mm.
- Cancelled an in-flight export client without a result. Previous 23,944-byte successful material export remained unchanged in the controlled harness. No receiver or overwrite semantics changed.
- Actual native Chrome reload prompt fired for an applied edit while writes were deliberately held. Dismissing kept the edit on screen. No prompt was requested for Preview; acknowledgement cleared the guard.

52 existing recovery/lease/transport baseline checks passed, plus two targeted new guard tests. HTML binding and production model ownership were checked. Raw evidence / private original files were not committed. No merge or Pages rollout.
