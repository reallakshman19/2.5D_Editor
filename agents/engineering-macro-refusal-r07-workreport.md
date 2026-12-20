# R07-A · Engineering macro refusal

A protected branch previously returned a diagnostic with no changed records. The publisher still created an empty model patch and the macro adapter said the operation was applied. Now an empty MOVE_BRANCH result publishes diagnostics only. Local, sync, and worker callers return the actual publication outcome; a refused macro line reports ENGINEERING_EDIT_REFUSED. The script stops on that line, without reading or executing later lines. A valid edit with advisories remains valid.

10 local cases passed including the existing G02 worker cases. In installed Windows Chrome 159 on the actual 8-inch source copy, a typed protected-branch refusal was the only reported line; model and history identity were unchanged. The three ordinary moves, occurrence-level MTO and exact Undo matched the direct edit path. The benchmark and browser outputs are private, not included here.

This draft does not make a multi-line script atomic: a successful line can still precede a failing one. It does not add engineering dimension or weight authoring. The next R07 stage must prepare changes away from live state and publish under source revision/owner custody in one undoable transaction, with no intermediate state exposed to save or recovery.
