import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readMigrationFiles } from "drizzle-orm/migrator";

const migrationsFolder = "drizzle/migrations";

describe("journal des migrations de production", () => {
  it("référence chaque migration SQL dans l’ordre de son application", () => {
    const files = readdirSync(migrationsFolder).filter(name => name.endsWith(".sql")).sort();
    const journal = JSON.parse(readFileSync(migrationsFolder + "/meta/_journal.json", "utf8")) as {
      entries: { tag: string }[];
    };
    expect(journal.entries.map(entry => entry.tag + ".sql")).toEqual(files);

    const migrations = readMigrationFiles({ migrationsFolder });
    for (let i = 1; i < migrations.length; i++) {
      const current = migrations[i];
      const previous = migrations[i - 1];
      if (!current || !previous) throw new Error("Missing migration entry");
      expect(current.folderMillis).toBeGreaterThan(previous.folderMillis);
    }
  });
});
