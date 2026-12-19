// Review candidate: integrate only after queue migration and generated types are validated.
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function cleanupDeletedItemFiles(request: Request): Promise<Response> {
  const denied = await authenticateCronRequest(request);
  if (denied) return denied;
  // Queue is deliberately not yet present in generated database types.
  // Regenerate types before integrating this candidate.
  let completed = 0, deferred = 0;
  for (let index = 0; index < 10; index++) {
    const { data: tasks, error } = await supabaseAdmin.rpc("claim_item_cleanup");
    if (error) return Response.json({ error: "queue_unavailable" }, { status: 503 });
    const task = tasks?.[0];
    if (!task) break;
    const id = task.item_id;
    const renew = async () => {
      const now = new Date();
      const { data, error } = await supabaseAdmin.from("item_file_cleanup_queue")
        .update({ lease_until: new Date(now.getTime() + 900000).toISOString() })
        .eq("item_id", id).eq("lease_token", task.lease_token)
        .gt("lease_until", now.toISOString()).is("completed_at", null).select("item_id").maybeSingle();
      if (error || !data) throw new Error("lease_lost");
    };
    try {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error("invalid_id");
      const { data: existing, error: lookupError } = await supabaseAdmin.from("items").select("id").eq("id", id).maybeSingle();
      if (lookupError || existing) throw new Error("item_not_confirmed_absent");
      for (const bucket of ["receipts", "item-photos"] as const) {
        const storage = supabaseAdmin.storage.from(bucket);
        let empty = false;
        for (let page = 0; page < 10; page++) {
          await renew();
          const { data: files, error: listError } = await storage.list(id, { limit: 100 });
          if (listError || !files) throw new Error("list_failed");
          if (!files.length) { empty = true; break; }
          if (files.some(f => !f.id || !f.name || f.name.includes("/") || f.name === "." || f.name === "..")) throw new Error("unexpected_path");
          const paths = files.map(f => id + "/" + f.name);
          await renew();
          const { data: removed, error: removeError } = await storage.remove(paths);
          if (removeError || removed?.length !== paths.length) throw new Error("remove_failed");
        }
        if (!empty) throw new Error("more_files_pending");
      }
      await renew();
      const { data: ack, error: ackError } = await supabaseAdmin.from("item_file_cleanup_queue")
        .update({ completed_at: new Date().toISOString(), lease_token: null, lease_until: null })
        .eq("item_id", id).eq("lease_token", task.lease_token).select("item_id").maybeSingle();
      if (ackError || !ack) throw new Error("ack_failed");
      completed++;
    } catch {
      const attempts = task.attempts + 1;
      const delay = Math.min(86400000, 60000 * 2 ** Math.min(attempts, 10));
      await supabaseAdmin.from("item_file_cleanup_queue").update({ attempts, next_attempt_at: new Date(Date.now() + delay).toISOString(), lease_token: null, lease_until: null }).eq("item_id", id).eq("lease_token", task.lease_token);
      deferred++;
    }
  }
  return Response.json({ completed, deferred }, { headers: { "Cache-Control": "no-store" } });
}
// Before enabling: integrate immediate deletion endpoint with this same lease protocol;
// test overlapping workers, concurrent uploads, storage errors and account deletion.
