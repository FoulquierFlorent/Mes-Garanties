# Mes Garanties — Build 6: validation avant diffusion

This checklist describes the isolated correction branch only. It does not authorize deployment, paid runners, production changes, paid services, or publication.

## Prerequisites
- [ ] Review the complete branch diff and resolve type errors.
- [ ] Run the existing unit and UI test suite using an authorized, non-billable environment.
- [ ] Compile the iOS app, including the PDFKit/Vision bridge, without changing Android signing or its closed test.
- [ ] Verify preproduction worker and Supabase project isolation.
- [ ] Confirm the App Store review demo account exists and can sign in; never put passwords in the repository.
- [ ] Confirm account creation and recovery email delivery in preproduction. Check the redirect allowlist for the recovery route and confirm password recovery event delivery in a browser and on iPhone.
- [ ] Finish Google OAuth: dedicated web client, Supabase callback, test users, provider settings, native callback allowlist.
- [ ] Finish Apple OAuth using dedicated preproduction configuration and verify the actual iPhone callback.
- [ ] Keep staging remote receipt AI disabled until separately approved and configured.

## iPhone smoke tests
- [ ] Install the new TestFlight build and confirm correct build number.
- [ ] Sign in via email, force-close, reopen; verify persistence.
- [ ] Sign out and sign in as another test user; verify the former user's objects, photos, and household never appear.
- [ ] Test password reset with a controlled mailbox, including expired and already-used links.
- [ ] Test Google and Apple sign-in, cancellation, failure, return to app, and session persistence.
- [ ] Verify localized provider buttons and brand artwork; no Lovable sign-in option for customers.

## Object and receipt tests (synthetic data only)
- [ ] Add a manual object and verify automatic category selection.
- [ ] Import a text PDF from iOS Files with and without a MIME type.
- [ ] Import a scanned PDF, a photo, and a screenshot; verify OCR and original attachment.
- [ ] Test missing date, invalid date, ambiguous dates, and promotional text; no fabricated values.
- [ ] Verify reference/model/serial and explicitly stated commercial warranties; no invented durations.
- [ ] Import a receipt with two separately priced products; review/save each and verify individual prices and attached originals.
- [ ] Test ambiguous quantities, discounts, multiple price columns, and missing prices; do not assign invoice total to one product.
- [ ] Simulate a failed receipt upload; retry without creating a duplicate item.
- [ ] Change the category, name, brand, retailer, purchase date, and price after saving; verify documents and repairs are unchanged.
- [ ] Add/remove a photo, verify inventory thumbnail and fallback.
- [ ] Confirm calendar deadlines, alerts, household sharing, and access controls.
- [ ] Test free-plan object limit and paid remote AI access checks.

## Unfinished items / explicit limitations
- Product photograph auto-enrichment needs an authorized product-image catalog with dependable exact-model identification. A public catalog keyed by a validated GTIN/EAN is a candidate, but coverage, license/attribution, and service conditions must be verified before enablement. Do not send invoices, personal data, or serial numbers to the catalog. Keep external illustrations separate from user evidence photos.
- Local multi-item detection covers clear product rows with individual printed prices, not all invoice formats. General multi-item AI and full-batch quantity handling remain to be developed.
- Native PDF OCR, password recovery, account transitions, and storage retry require real device/end-to-end tests.
- Apple/Google provider configuration and payment sandbox are pending. No new credentials, billing changes or store submissions are part of this branch.

## Store release
- [ ] Apple: validate administrative agreements and sandbox subscriptions, then confirm submission authorization.
- [ ] Android: preserve existing Alpha tester list and verify the scheduled upload key activation separately before any AAB upload.
- [ ] Obtain explicit release authorization before any official publication.
