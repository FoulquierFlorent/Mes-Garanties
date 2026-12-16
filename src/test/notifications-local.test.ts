import { afterEach, expect, it, vi } from "vitest";
import { Route } from "../routes/api/apple/notifications";
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (definition: any) => definition,
}));
const token = "a".repeat(48);
const encode = (obj: unknown) =>
  "fake." + Buffer.from(JSON.stringify(obj)).toString("base64url") + ".fake";
async function send(secret: string, body: unknown) {
  vi.stubEnv("APPLE_STORE_NOTIFICATION_TOKEN", token);
  vi.stubEnv("APPLE_STORE_ENVIRONMENT", "Production");
  const fetchMock = vi.fn(() => {
    throw Error("network prohibited");
  });
  vi.stubGlobal("fetch", fetchMock);
  const response = await (Route as any).server.handlers.POST({
    request: new Request(
      "https://example.invalid/api/apple/notifications?token=" + secret,
      { method: "POST", body: JSON.stringify(body) },
    ),
  });
  expect(fetchMock).not.toHaveBeenCalled();
  return response.status;
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("refuse sans secret", async () => expect(await send("", {})).toBe(404));
it("refuse avec un secret incorrect", async () =>
  expect(await send("b".repeat(48), {})).toBe(404));
it("refuse si le message est vide", async () =>
  expect(await send(token, {})).toBe(400));
it("accuse réception de TEST sans modifier de droit", async () =>
  expect(
    await send(token, { signedPayload: encode({ notificationType: "TEST" }) }),
  ).toBe(204));
it("ignore le Sandbox en production", async () =>
  expect(
    await send(token, {
      signedPayload: encode({
        data: {
          environment: "Sandbox",
          signedTransactionInfo: encode({ originalTransactionId: "1234" }),
        },
      }),
    }),
  ).toBe(204));
