import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { householdQuery } from "@/lib/items";
import { rememberHousehold } from "@/lib/household-scope";

export function HouseholdSwitcher() {
  const qc = useQueryClient();
  const {
    data: { active, choices, uid },
    isFetching,
    isRefetchError,
  } = useSuspenseQuery(householdQuery);
  if (!choices.length) return null;
  return (
    <div className="mb-5 rounded-xl border bg-card p-3">
      <label className="block text-sm font-medium">
        Espace actif
        <select
          className="mt-1 block h-11 w-full rounded-md border bg-background px-2 text-base"
          disabled={isFetching || isRefetchError}
          value={active?.id ?? ""}
          onChange={async (event) => {
            rememberHousehold(uid, event.target.value || null);
            await qc.resetQueries({ queryKey: ["household"] });
          }}
        >
          <option value="">Mes objets privés</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.owner ? "Propriétaire" : "Membre"}
              {choices.some((other) => other.id !== c.id && other.name === c.name)
                ? " · " + c.id.slice(-6)
                : ""}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-sm text-muted-foreground">
        {active
          ? "Les nouveaux objets seront visibles par les membres de ce foyer. Les exports concernent uniquement ce foyer."
          : "Vos objets restent privés. Pour un export PDF ou ZIP, choisissez un foyer. Le changement d’espace ne déplace aucun objet."}
      </p>
    </div>
  );
}
