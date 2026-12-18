import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const buckets = ["receipts", "item-photos"] as const;
const pageSize = 100;
type Bucket = ReturnType<typeof supabaseAdmin.storage.from>;

// Reprendre en tête de liste après chaque suppression pour ne pas sauter de page.
// Une réponse vide à remove ne prouve rien. Vérifier le contenu restant.
async function emptyFolder(bucket: Bucket, id: string) {
  let previousFirst: string | undefined;
  let retries = 0;
  for (let page = 0; page < 100; page++) {
    try {
      const { data, error } = await bucket.list(id, {
        limit: pageSize,
        offset: 0,
        sortBy: { column: "name", order: "asc" },
      });
      if (error || !data) throw new Error("list_failed");
      if (!data.length) return true;
      if (
        data.some(
          ({ name, id }) =>
            id === null || !name || /[\\/]/.test(name) || name === "." || name === "..",
        )
      ) {
        return false;
      }
      const first = data[0]!.name;
      if (first === previousFirst) throw new Error("no_progress");
      const result = await bucket.remove(data.map(({ name }) => `${id}/${name}`));
      if (result.error) throw new Error("remove_failed");
      previousFirst = first;
      retries = 0;
    } catch {
      if (++retries > 1) return false;
    }
  }
  return false;
}

export async function deleteAuthorizedItem(client: SupabaseClient<Database>, itemId: string) {
  // Vérifier la configuration serveur avant de lancer une opération irréversible.
  const storage = supabaseAdmin.storage;
  // La décision appartient aux règles du compte connecté. Une opération sans
  // ligne retournée (absence, refus ou double clic) n’autorise aucun nettoyage.
  const { data, error } = await client
    .from("items")
    .delete()
    .eq("id", itemId)
    .select("id")
    .maybeSingle();
  if (error || !data || data.id !== itemId) return { deleted: false, fileCleanupWarning: false };

  // La fiche n'existe plus, les droits de lecture du client ont donc expiré.
  // Seul le serveur peut vider ces deux dossiers, jamais un chemin fourni par le client.
  let fileCleanupWarning = false;
  for (const bucket of buckets) {
    try {
      if (!(await emptyFolder(storage.from(bucket), data.id))) fileCleanupWarning = true;
    } catch {
      fileCleanupWarning = true;
    }
  }
  return { deleted: true, fileCleanupWarning };
}
