# Document library v2 — disposable relational prototype

**Do not install this SQL on any application database.** It is an experiment outside all migration directories, using a fresh PostgreSQL 17 service in the public repository's isolated CI. It uses synthetic metadata only. The test role and session setting simulate an actor for SQL-policy tests; they are not authentication and must never be copied into production. Everything executes inside one rollback-only transaction.

## Implemented and exercised

- Documents are independent of items; no document must have a link to exist.
- Multiple links point to one document. Composite foreign keys enforce the same personal or household scope even for a privileged importer.
- Row-level policies and column grants govern visibility, logical trash/restore and link management. Owner/admin manage shared entries; a regular member manages their own entries; reader can view active shared entries only. Personal entries are visible/manageable only by their owner.
- No direct document creation, reassignment, hard purge or membership change by the client. A normal user cannot permanently delete an item or document.
- Trash changes only the relevant row's state, with a server-generated timestamp; links remain and are visible again on restore. Removing a link or privileged removal of an item does not delete the document metadata.
- Duplicate links rejected; duplicate hash lookup scoped by visibility. No automatic deduplication. No public grants or security-definer functions in the prototype.

## Explicit limits — not ready for deployment

There are no file bytes in the lab. The prototype does not implement upload verification, Supabase Storage bucket/policies, transactionally safe upload/purge concurrency, actual Supabase authentication, physical deletion or an operational retention period. It does not import or repair historical orphaned files. The app still uses the legacy storage layout. A production candidate requires adapted policies using real auth.uid(), actual household schema and roles, a safe verified upload protocol, storage byte access tests, reconciliation, concurrency tests and a separate migration review. The SQL must not be copied as-is to production.

The existing 0025–0031 release migrations and build 8 remain independent. No new migration in Drizzle. No paid runner, secret, real account or data in this experiment.

CI: `.github/workflows/document-library-lab.yml`. Expected 65 assertions plus verification that the schema and test role are absent after rollback.
