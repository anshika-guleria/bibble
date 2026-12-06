# Review content revisions

Review cards capture the title, description, notes and resource labels/URLs when the session begins. A SHA-256 content revision excludes layout, progress and resource IDs. Edits to learning content make the node due again; the next accepted grade restarts its learning interval while retaining historical grades.

Reveal and grade read the current account's local map namespace and deletion tombstones. An edited, deleted, incomplete or account-switched card cannot receive a new grade. Refresh captures the latest eligible card and returns to its prompt; Skip advances without adding review credit. The displayed answer never silently changes. A failed save can be retried with the same submission key; a recorded grade is returned without advancing its schedule again.

Existing unversioned records keep their schedule and history. Their next accepted grade binds the current revision without claiming old grades reviewed that content. Cloned maps have new IDs and fresh schedules. A restored map with the same IDs and exact content retains its prior schedule; changed restored content is due again. Guest and signed-in namespaces remain separate, including an open session during an account switch.

This is local browser persistence, with synchronous checks and writes in one JavaScript turn. It does not add a server transaction or promise atomic coordination between separate browser tabs. No external service, paid API or key is required.

Validation: `npm test` (239 tests), `npm run lint`, `npx tsc --noEmit`, and `npm run build`. Component tests exercise edits before reveal and after reveal, refresh/skip, and retry after a save that committed then threw. Pure tests cover Unicode revisions, legacy records, cloning, deletion and account isolation.
