import { expect, it } from "vitest";
import { canRecordStoreReviewPurchase } from "../lib/store-review.server";

const tester = "81ad5fdd-8025-46e7-9c79-1814bb02e775";
const staging = "https://review.supabase.co";
const production = "https://c--5dff586d-35b4-45df-97ae-ecafc1197eac-prod.lovable.cloud";
const config = {
  STORE_REVIEW_SUPABASE_URL: staging,
  SUPABASE_URL: staging,
  STORE_REVIEW_USER_IDS: tester,
};

it("grants review access only to listed accounts on the configured review database", () => {
  expect(canRecordStoreReviewPurchase(tester, config)).toBe(true);
  expect(canRecordStoreReviewPurchase("other", config)).toBe(false);
  expect(canRecordStoreReviewPurchase(tester, {})).toBe(false);
  expect(canRecordStoreReviewPurchase(tester, { ...config, SUPABASE_URL: production })).toBe(false);
  expect(
    canRecordStoreReviewPurchase(tester, {
      ...config,
      SUPABASE_URL: production,
      STORE_REVIEW_SUPABASE_URL: production,
    }),
  ).toBe(false);
  expect(
    canRecordStoreReviewPurchase(tester, { ...config, SUPABASE_URL: staging + "/elsewhere" }),
  ).toBe(false);
});

it("never treats the Paris migration target as an App Review database", () => {
  const paris = "https://cohfcprkwiszcenxzalg.supabase.co";
  expect(
    canRecordStoreReviewPurchase(tester, {
      ...config,
      SUPABASE_URL: paris,
      STORE_REVIEW_SUPABASE_URL: paris,
    }),
  ).toBe(false);
});
