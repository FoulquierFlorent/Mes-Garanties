-- Synthetic data only. Executed inside the same rollback-only transaction.
CREATE FUNCTION mg_doc_lab.assert_ok(condition boolean, label text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF condition IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %', label; END IF;
  RAISE NOTICE 'OK: %', label;
END $$;
CREATE FUNCTION mg_doc_lab.assert_denied(command text, expected_state text, label text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE actual_state text;
BEGIN
  BEGIN
    EXECUTE command;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS actual_state = RETURNED_SQLSTATE;
    IF actual_state <> expected_state THEN
      RAISE EXCEPTION 'Assertion failed: %, expected %, got %', label, expected_state, actual_state;
    END IF;
    RAISE NOTICE 'OK: %', label;
    RETURN;
  END;
  RAISE EXCEPTION 'Assertion failed: % (command succeeded)', label;
END $$;
REVOKE EXECUTE ON FUNCTION mg_doc_lab.assert_ok(boolean,text), mg_doc_lab.assert_denied(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mg_doc_lab.assert_ok(boolean,text), mg_doc_lab.assert_denied(text,text,text) TO mg_doc_lab_client;

INSERT INTO mg_doc_lab.households VALUES ('00000000-0000-4000-8000-000000000010'), ('00000000-0000-4000-8000-000000000020');
INSERT INTO mg_doc_lab.members VALUES ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','owner'),('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000002','member'),('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000003','reader'),('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000005','admin'),('00000000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000004','owner');
INSERT INTO mg_doc_lab.items(id,owner_id,household_id,name) VALUES
('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','Objet foyer 1'),('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','Objet foyer 2'),('00000000-0000-4000-8000-000000000103','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000010','Objet du membre'),('00000000-0000-4000-8000-000000000104','00000000-0000-4000-8000-000000000001',NULL,'Objet personnel'),('00000000-0000-4000-8000-000000000105','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000020','Autre foyer');
INSERT INTO mg_doc_lab.documents(id,owner_id,household_id,original_name,byte_size,sha256) VALUES
('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000001',NULL,'personnel.pdf',10,repeat('a',64)),('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','facture.pdf',20,repeat('b',64)),('00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000010','membre.pdf',30,repeat('c',64)),('00000000-0000-4000-8000-000000000204','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000020','autre-foyer.pdf',20,repeat('b',64)),('00000000-0000-4000-8000-000000000205','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','non-classe.pdf',40,repeat('d',64)),('00000000-0000-4000-8000-000000000206','00000000-0000-4000-8000-000000000002',NULL,'personnel-membre.pdf',50,repeat('e',64));
SET LOCAL ROLE mg_doc_lab_client;
SET LOCAL mg_doc_lab.actor = '';
SELECT mg_doc_lab.assert_ok((SELECT count(*) = 0 FROM mg_doc_lab.library), '01 unauthenticated identity sees no documents');
SELECT mg_doc_lab.assert_ok((SELECT count(*) = 0 FROM mg_doc_lab.active_items), '02 unauthenticated identity sees no items');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000001';
SELECT mg_doc_lab.assert_ok((SELECT count(*) = 4 FROM mg_doc_lab.library), '03 owner sees own personal and household documents only');
SELECT mg_doc_lab.assert_ok((SELECT count(*) = 1 FROM mg_doc_lab.library WHERE id='00000000-0000-4000-8000-000000000205'), '04 unclassified document is independently visible');
SELECT mg_doc_lab.assert_ok((SELECT count(*) = 0 FROM mg_doc_lab.library WHERE id IN ('00000000-0000-4000-8000-000000000204','00000000-0000-4000-8000-000000000206')), '05 foreign household and another personal document stay private');
SELECT mg_doc_lab.assert_ok((SELECT count(*) = 1 FROM mg_doc_lab.library WHERE sha256=repeat('b',64)), '06 identical hash in another household is not discoverable');
SELECT mg_doc_lab.assert_ok((SELECT storage_key='documents/'||id::text FROM mg_doc_lab.library WHERE id='00000000-0000-4000-8000-000000000202'), '07 storage locator is opaque');
INSERT INTO mg_doc_lab.links VALUES ('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000101','h:00000000-0000-4000-8000-000000000010'),('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000102','h:00000000-0000-4000-8000-000000000010'),('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000104','p:00000000-0000-4000-8000-000000000001');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=2 FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000202'), '08 one invoice links to two items');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.library WHERE id='00000000-0000-4000-8000-000000000202'), '09 multi-link does not duplicate document record');
SELECT mg_doc_lab.assert_denied($cmd$INSERT INTO mg_doc_lab.links VALUES ('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000101','h:00000000-0000-4000-8000-000000000010')$cmd$, '42501', '10 private document cannot be linked into household');
SELECT mg_doc_lab.assert_denied($cmd$INSERT INTO mg_doc_lab.links VALUES ('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000105','h:00000000-0000-4000-8000-000000000010')$cmd$, '42501', '11 cross-household link refused');
SELECT mg_doc_lab.assert_denied($cmd$INSERT INTO mg_doc_lab.links VALUES ('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000101','h:00000000-0000-4000-8000-000000000010')$cmd$, '23505', '12 duplicate link rejected');
SELECT mg_doc_lab.assert_denied($cmd$UPDATE mg_doc_lab.documents SET owner_id='00000000-0000-4000-8000-000000000002' WHERE id='00000000-0000-4000-8000-000000000202'$cmd$, '42501', '13 document owner immutable to client');
SELECT mg_doc_lab.assert_denied($cmd$UPDATE mg_doc_lab.documents SET household_id='00000000-0000-4000-8000-000000000020' WHERE id='00000000-0000-4000-8000-000000000202'$cmd$, '42501', '14 document household immutable to client');
SELECT mg_doc_lab.assert_denied($cmd$UPDATE mg_doc_lab.documents SET sha256=repeat('f',64) WHERE id='00000000-0000-4000-8000-000000000202'$cmd$, '42501', '15 verified hash immutable to client');
SELECT mg_doc_lab.assert_denied($cmd$UPDATE mg_doc_lab.documents SET byte_size=1 WHERE id='00000000-0000-4000-8000-000000000202'$cmd$, '42501', '16 verified size immutable to client');
SELECT mg_doc_lab.assert_denied($cmd$INSERT INTO mg_doc_lab.documents(id,owner_id,original_name,byte_size,sha256) VALUES ('00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000001','forged.pdf',1,repeat('f',64))$cmd$, '42501', '17 client cannot invent verified upload');
SELECT mg_doc_lab.assert_denied($cmd$DELETE FROM mg_doc_lab.documents WHERE id='00000000-0000-4000-8000-000000000202'$cmd$, '42501', '18 no hard purge via client');
SELECT mg_doc_lab.assert_denied($cmd$DELETE FROM mg_doc_lab.items WHERE id='00000000-0000-4000-8000-000000000101'$cmd$, '42501', '19 no hard item deletion via client');
SELECT mg_doc_lab.assert_denied($cmd$UPDATE mg_doc_lab.members SET role='reader' WHERE user_id='00000000-0000-4000-8000-000000000001'$cmd$, '42501', '20 client cannot change membership roles');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000002';
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM mg_doc_lab.library WHERE id='00000000-0000-4000-8000-000000000201'), '21 member cannot read private document of owner');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=4 FROM mg_doc_lab.library), '22 member sees household documents and own personal one');
WITH changed AS (UPDATE mg_doc_lab.documents SET trashed_at=now() WHERE id='00000000-0000-4000-8000-000000000202' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 0 FROM changed), '23 member cannot trash a shared invoice owned by another member');
WITH changed AS (UPDATE mg_doc_lab.documents SET trashed_at=now() WHERE id='00000000-0000-4000-8000-000000000203' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 1 FROM changed), '24 member can trash own shared invoice');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.document_trash WHERE id='00000000-0000-4000-8000-000000000203'), '25 member can see own invoice in trash');
WITH changed AS (UPDATE mg_doc_lab.documents SET trashed_at=NULL WHERE id='00000000-0000-4000-8000-000000000203' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 1 FROM changed), '26 member can restore own invoice');
INSERT INTO mg_doc_lab.links VALUES ('00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000103','h:00000000-0000-4000-8000-000000000010');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000203'), '27 member can link own document and own object');
SELECT mg_doc_lab.assert_denied($cmd$INSERT INTO mg_doc_lab.links VALUES ('00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000101','h:00000000-0000-4000-8000-000000000010')$cmd$, '42501', '28 member cannot alter link to object not managed by member');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000003';
SELECT mg_doc_lab.assert_ok((SELECT count(*)=3 FROM mg_doc_lab.library), '29 reader sees active shared documents only');
WITH changed AS (UPDATE mg_doc_lab.documents SET trashed_at=now() WHERE id='00000000-0000-4000-8000-000000000202' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 0 FROM changed), '30 reader cannot trash shared invoice');
WITH changed AS (UPDATE mg_doc_lab.items SET trashed_at=now() WHERE id='00000000-0000-4000-8000-000000000101' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 0 FROM changed), '31 reader cannot trash shared item');
SELECT mg_doc_lab.assert_denied($cmd$INSERT INTO mg_doc_lab.links VALUES ('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000103','h:00000000-0000-4000-8000-000000000010')$cmd$, '42501', '32 reader cannot add link');
WITH removed AS (DELETE FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000202' RETURNING document_id) SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM removed),'33 reader cannot remove links');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000005';
WITH changed AS (UPDATE mg_doc_lab.items SET trashed_at='2000-01-01'::timestamptz WHERE id='00000000-0000-4000-8000-000000000101' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 1 FROM changed), '34 administrator may trash a shared item');
SELECT mg_doc_lab.assert_ok((SELECT trashed_at >= transaction_timestamp() FROM mg_doc_lab.item_trash WHERE id='00000000-0000-4000-8000-000000000101'), '35 server normalizes supplied trash timestamp');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.library WHERE id='00000000-0000-4000-8000-000000000202'), '36 invoice survives logical item deletion');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000202'), '37 link to trashed item hidden but other link active');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000003';
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM mg_doc_lab.item_trash), '38 reader cannot see trash');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000005';
WITH changed AS (UPDATE mg_doc_lab.items SET trashed_at=NULL WHERE id='00000000-0000-4000-8000-000000000101' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 1 FROM changed), '39 administrator restores item');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=2 FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000202'), '40 restored item recovers existing link');
WITH changed AS (UPDATE mg_doc_lab.documents SET trashed_at='2000-01-01'::timestamptz WHERE id='00000000-0000-4000-8000-000000000202' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 1 FROM changed), '41 administrator can trash shared invoice');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM mg_doc_lab.library WHERE id='00000000-0000-4000-8000-000000000202'), '42 trashed invoice hidden from active library');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=2 FROM mg_doc_lab.active_items WHERE id IN ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000102')), '43 invoice trash does not delete either linked item');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000202'), '44 links hidden while invoice in trash');
SELECT mg_doc_lab.assert_denied($cmd$INSERT INTO mg_doc_lab.links VALUES ('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000103','h:00000000-0000-4000-8000-000000000010')$cmd$, '42501', '45 cannot create link for trashed invoice');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000003';
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM mg_doc_lab.documents WHERE id='00000000-0000-4000-8000-000000000202'), '46 reader cannot see trashed shared invoice even through base table');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000005';
WITH changed AS (UPDATE mg_doc_lab.documents SET trashed_at=NULL WHERE id='00000000-0000-4000-8000-000000000202' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 1 FROM changed), '47 administrator restores shared invoice');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=2 FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000202'), '48 restoration recovers both existing links');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000004';
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.library WHERE id='00000000-0000-4000-8000-000000000204'), '49 other household sees its own invoice');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM mg_doc_lab.links), '50 other household cannot enumerate foreign links');
WITH changed AS (UPDATE mg_doc_lab.documents SET trashed_at=now() WHERE id='00000000-0000-4000-8000-000000000202' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 0 FROM changed), '51 other household cannot modify foreign document');
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000001';
DELETE FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000202' AND item_id='00000000-0000-4000-8000-000000000101';
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000202'), '52 unlink removes only selected link');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.library WHERE id='00000000-0000-4000-8000-000000000202'), '53 unlink does not remove original document');
RESET ROLE;
SELECT mg_doc_lab.assert_denied($cmd$INSERT INTO mg_doc_lab.links VALUES ('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000101','h:00000000-0000-4000-8000-000000000010')$cmd$, '23503', '54 foreign key scope guard protects even privileged importer');
SELECT mg_doc_lab.assert_denied($cmd$DELETE FROM mg_doc_lab.documents WHERE id='00000000-0000-4000-8000-000000000202'$cmd$, '23503', '55 linked document hard deletion blocked by referential integrity');
DELETE FROM mg_doc_lab.items WHERE id='00000000-0000-4000-8000-000000000102';
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM mg_doc_lab.links WHERE document_id='00000000-0000-4000-8000-000000000202'), '56 privileged item deletion removes only related links');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.documents WHERE id='00000000-0000-4000-8000-000000000202'), '57 document survives deletion of last linked item');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=6 FROM mg_doc_lab.documents), '58 all original document metadata preserved');
DELETE FROM mg_doc_lab.members WHERE household_id='00000000-0000-4000-8000-000000000010' AND user_id='00000000-0000-4000-8000-000000000002';
SET LOCAL ROLE mg_doc_lab_client;
SET LOCAL mg_doc_lab.actor = '00000000-0000-4000-8000-000000000002';
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM mg_doc_lab.library WHERE household_id='00000000-0000-4000-8000-000000000010'), '59 removed member loses access including previously owned shared invoice');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=1 FROM mg_doc_lab.library WHERE id='00000000-0000-4000-8000-000000000206'), '60 former member retains own personal invoice');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM mg_doc_lab.links), '61 removed member loses shared links');
WITH changed AS (UPDATE mg_doc_lab.documents SET trashed_at=now() WHERE id='00000000-0000-4000-8000-000000000203' RETURNING id) SELECT mg_doc_lab.assert_ok((SELECT count(*) = 0 FROM changed), '62 removed member cannot mutate old household invoice');
RESET ROLE;
SELECT mg_doc_lab.assert_ok((SELECT count(*)=6 FROM mg_doc_lab.documents), '63 no original metadata lost during all scenarios');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=0 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mg_doc_lab' AND p.prosecdef), '64 no security-definer bypass functions');
SELECT mg_doc_lab.assert_ok((SELECT count(*)=5 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mg_doc_lab' AND c.relkind='r' AND c.relrowsecurity), '65 all five lab tables protected by RLS');

\echo 65 document-library SQL assertions passed (synthetic metadata only)
