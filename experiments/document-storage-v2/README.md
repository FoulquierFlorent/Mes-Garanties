# Independent private document storage — local laboratory only

This experiment derives the relational model from the previously tested PostgreSQL prototype, substituting **actual Supabase Auth** (auth.uid()) and private Storage for simulated actors. It executes against a new local stack on a public-repository standard Linux runner, not any hosted project. No source production files, real accounts, project keys or migrations are used.

The test produces synthetic valid PDFs with pdf-lib, uses five temporary user logins, and checks downloads through their real local JWTs. It tests original byte equality and SHA-256, multiple links, trash/restore, household isolation, reader restrictions, direct client storage write/delete attempts, membership removal, and an interrupted upload fixture where bytes remain inaccessible until the trusted test importer verifies and registers them.

Important: the trusted importer is a **fixture**, not a production upload endpoint. This does not yet solve concurrency with simultaneous uploads and purge, auth-session revocation beyond household membership, permanent erasure, quotas, storage migration of real documents, or the UI. A document in the trash has no ordinary byte download until restoration. Private bucket SELECT also potentially allows creation of short-lived signed URLs; the lab uses authenticated downloads only and does not claim that previously issued signed links or exported copies can be revoked. Before production, restrict/test signed-link creation and caching, and integrate real household roles and storage policies. The local lab must not be copied as-is to production.

The existing Drizzle journal and seven pending release migrations are unchanged. The separate lab schema is only installed as a seed in an ephemeral project and the stack is destroyed after the test. This is not a new numbered migration.

## Concurrency regression and server-only reservation

The unrestricted concurrent Storage upload test failed at the assumption that exactly one HTTP response succeeds (run 49150890132). The laboratory now serializes access with a unique database reservation before upload and tests concurrent idempotent publication, incorrect tokens, client RPC denial and private pending bytes. Only the trusted server fixture can claim and publish; it must authenticate the requester and verify bytes independently in any future production endpoint. An uncertain or interrupted upload is not automatically taken over or deleted. Recovery, fencing of timed-out writers, permanent erasure, integration with the existing schema, and signed-link expiration remain separate work. The previous failure and any new CI outcome must be retained, not counted as passed until the rerun completes.

## Interrupted import recovery (laboratory)

The previous run 49151555101 stopped before executing tests because the SQL seed had malformed dollar quoting. Correct the seed and verify the literal delimiters. New scenarios simulate absent bytes, interruption after upload, retry of a successful publication, and household membership revoked before publication. Recovery only reads and verifies the already stored original with the original reservation; it never reuploads, takes over a reservation, or deletes uncertain bytes. The privileged fixture is not a public endpoint, and the expired-worker fencing, durable server credentials and reconciliation process are not implemented. Results require successful CI; no remote database migration.

## Candidate trash UI gateway

The loopback-only gateway exercises the same list/restore contract as the candidate React panel with real local JWTs. Its conditional UPDATE uses exact database trash timestamps and existing RLS; it has no service key. Tests cover partial listings, old confirmations, concurrent restoration, household removal and byte integrity. This is not a production endpoint; direct manager updates remain possible in the lab and cross-request listings are not a transactional snapshot. No hosted database changes.
