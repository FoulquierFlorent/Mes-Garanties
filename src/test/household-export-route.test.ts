import { it, expect, vi, afterEach } from "vitest";
import { Route } from "@/routes/api/exports/$type";

const api = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    ...api,
    auth: { getClaims: async () => ({ data: { claims: { sub: "me" } } }) },
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
const selected = "00000000-0000-4000-8000-000000000002";
const foreign = "00000000-0000-4000-8000-000000000003";
it.each(["inventaire-pdf", "assurance-pdf", "justificatifs-zip", "comptable-csv"])(
  "contrôle le foyer avant tout accès aux documents pour %s",
  async (type) => {
    vi.stubEnv("SUPABASE_URL", "https://example.invalid");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "fixture");
    const method = type === "inventaire-pdf" ? "POST" : "GET";
    const handlers = (
      Route.options as unknown as {
        server: {
          handlers: Record<
            string,
            (ctx: { request: Request; params: { type: string } }) => Promise<Response>
          >;
        };
      }
    ).server.handlers;
    const call = (query: string) =>
      handlers[method]!({
        params: { type },
        request: new Request("https://example.invalid/api/exports/" + type + query, {
          method,
          headers: { Authorization: "Bearer a.b.c" },
        }),
      });
    const filters: Record<string, string> = {};
    api.from.mockImplementation((table) => {
      expect(table).toBe("household_members");
      return {
        select: () => ({
          eq(field: string, value: string) {
            filters[field] = value;
            return this;
          },
          async maybeSingle() {
            return {
              data:
                filters["household_id"] === selected
                  ? {
                      household_id: selected,
                      households: { id: selected, name: "Second", plan: "gratuit" },
                    }
                  : null,
            };
          },
        }),
      };
    });
    expect((await call("")).status).toBe(400);
    expect((await call("?householdId=oops")).status).toBe(400);
    expect(api.from).not.toHaveBeenCalled();
    expect((await call("?householdId=" + foreign)).status).toBe(403);
    expect(filters).toEqual({ user_id: "me", household_id: foreign });
    expect(api.rpc).not.toHaveBeenCalled();
    api.rpc.mockResolvedValue({ data: method === "POST" ? "solo" : "gratuit", error: null });
    expect((await call("?householdId=" + selected)).status).toBe(403);
    expect(api.rpc).toHaveBeenCalledWith("get_household_effective_plan", {
      _household_id: selected,
    });
  },
);
