import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const html = readFileSync("public/native-oauth-callback.html", "utf8");
const script = html.split("<script>")[1]?.split("</script>")[0];
function relay(hash: string, hostname = "mesgaranties.com") {
  if (!script) throw new Error("Missing relay script");
  const events: string[] = [];
  const status = { textContent: "" };
  runInNewContext(script, {
    URLSearchParams,
    document: { getElementById: () => status },
    window: {
      location: { hash, hostname, protocol: "https:", pathname: "/native-oauth-callback.html", replace: (url: string) => events.push(url) },
      history: { replaceState: () => events.push("history-cleared") },
    },
  });
  return { events, status };
}
describe("isolated native OAuth relay", () => {
  it("clears history first and forwards only credentials and state to the fixed app callback", () => {
    const result = relay(`#state=${"a".repeat(64)}&access_token=fixture&refresh_token=fixture&redirect_uri=https://evil.test`);
    expect(result.events[0]).toBe("history-cleared");
    const target = new URL(result.events[1] ?? "");
    expect(target.protocol).toBe("com.mesgaranties.app:");
    expect(target.host).toBe("oauth-callback");
    const params = new URLSearchParams(target.hash.slice(1));
    expect(params.get("state")).toBe("a".repeat(64));
    expect(params.get("refresh_token")).toBe("fixture");
    expect(params.has("redirect_uri")).toBe(false);
  });
  it("rejects invalid states and untrusted hosts without opening the app", () => {
    expect(relay("#state=invalid").events).toEqual(["history-cleared"]);
    expect(relay(`#state=${"a".repeat(64)}`, "evil.test").events).toEqual(["history-cleared"]);
  });
});