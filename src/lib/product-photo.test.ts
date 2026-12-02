import { describe, expect, it } from "vitest";
import { isbnCoverUrl } from "./product-photo";

describe("ISBN photo lookup", () => {
  it("uses a validated ISBN-13", () => {
    expect(isbnCoverUrl("978-0-306-40615-7")).toBe("https://covers.openlibrary.org/b/isbn/9780306406157-L.jpg?default=false");
  });
  it("uses a validated ISBN-10", () => {
    expect(isbnCoverUrl("0-306-40615-2")).toContain("/0306406152-L.jpg");
  });
  it.each(["9780306406158", "0306406153", "ABC123", "https://example.com/image.jpg", "1234567890123", ""])("rejects invalid identifier %s", value => {
    expect(isbnCoverUrl(value)).toBeUndefined();
  });
});
