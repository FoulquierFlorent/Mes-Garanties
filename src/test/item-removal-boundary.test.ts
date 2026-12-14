// Guard the specific legacy item-list route against accidental reintroduction
// of the non-atomic client deletion flow. Not a server authorization test.
import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";
describe("Lot A item list removal boundary",()=>{
  it("uses the non-destructive notice, with no legacy delete action",()=>{
    const source=readFileSync("src/routes/_authenticated/app.tsx","utf8");
    expect(source).toContain("<ItemRemovalNotice name={i.name} item={i} actorId={me} onChanged={refreshItems} />");
    expect(source).toContain("retainedItems.filter(isItemRemoved)");
    expect(source).toContain("DocumentBackup items={retainedItems}");
    expect(source).toContain("canAddItem(household?.plan ?? \"gratuit\", retainedItems.length)");
    expect(source).not.toContain("deleteItemWithFiles");
    expect(source).not.toMatch(/\.delete\s*\(/);
    expect(source).not.toMatch(/Supprimer la fiche vide/);
  });
});
