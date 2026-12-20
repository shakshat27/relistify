import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { composeVariant, composeVariants, exportCsv, parseCatalog } from "../src/lib/catalog";
import { CsvError, parseCsv } from "../src/lib/csv";
import { Store } from "../src/lib/db";
import { brief, cleanDraft } from "./fixtures";

describe("csv", () => {
  it("handles quotes, embedded commas and newlines, CRLF and a BOM", () => {
    const rows = parseCsv('\ufeffsku,Note\r\nA-1,"one, two"\r\nA-2,"line\nbreak ""q"""\r\n\r\n');
    expect(rows).toEqual([["sku", "Note"], ["A-1", "one, two"], ["A-2", 'line\nbreak "q"']]);
  });

  it("rejects an unclosed quote", () => {
    expect(() => parseCsv('sku\n"open')).toThrow(CsvError);
  });
});

describe("parseCatalog", () => {
  it("takes any-case sku column and keeps attribute order", () => {
    const skus = parseCatalog("Color,SKU,Size\nBlue,AS-750-BLU,750 ml\nSage,AS-1L-SAG,1 L\n");
    expect(skus).toEqual([
      { sku: "AS-750-BLU", attributes: { Color: "Blue", Size: "750 ml" } },
      { sku: "AS-1L-SAG", attributes: { Color: "Sage", Size: "1 L" } },
    ]);
  });

  it.each([
    ["color\nblue", /"sku" column/],
    ["sku,color", /at least one SKU/],
    ["sku,color\nA,blue\na,red", /Duplicate SKU "a"/],
    ["sku,color\n,blue", /Row 2 has no SKU/],
    ["sku,color\nA," + "x".repeat(101), /longer than 100/],
  ])("rejects %j", (csv, error) => {
    expect(() => parseCatalog(csv)).toThrow(error);
  });
});

describe("composeVariant", () => {
  it("appends variant values to the title and search terms", () => {
    const v = composeVariant(cleanDraft, { sku: "S1", attributes: { Color: "Ocean Blue", Size: "750 ml" } }, "AuraSip");
    expect(v.draft.title).toBe(`${cleanDraft.title}, Ocean Blue, 750 ml`);
    expect(v.draft.bullets).toEqual(cleanDraft.bullets);
    expect(v.draft.searchTerms).toBe(cleanDraft.searchTerms); // values are in the title now, so not repeated
  });

  it("does not repeat a value the master title already names", () => {
    const v = composeVariant(cleanDraft, { sku: "S1", attributes: { Material: "Steel", Color: "Red" } });
    expect(v.draft.title).toBe(`${cleanDraft.title}, Red`);
  });

  it("reports, never truncates, a variant title that goes over the limit", () => {
    const long = { ...cleanDraft, title: "AuraSip ".padEnd(190, "x") };
    const v = composeVariant(long, { sku: "S1", attributes: { Color: "Midnight Blue", Size: "1 L" } }, "AuraSip");
    expect(v.draft.title.length).toBeGreaterThan(200);
    expect(v.findings.map((f) => f.rule)).toContain("title.length");
  });
});

describe("exportCsv", () => {
  it("writes a flat-file row per SKU and neutralises formula injection", () => {
    const variants = composeVariants(
      cleanDraft,
      [
        { sku: "S1", attributes: { Color: "Blue" } },
        { sku: "S2", attributes: { Color: "=HYPERLINK(\"x\")" } },
      ],
      "AuraSip"
    );
    const rows = parseCsv(exportCsv(variants));
    expect(rows[0].slice(0, 4)).toEqual(["sku", "Color", "item_name", "bullet_point1"]);
    expect(rows).toHaveLength(3);
    expect(rows[1][2]).toBe(`${cleanDraft.title}, Blue`);
    expect(rows[2][1].startsWith("'=")).toBe(true);
    expect(rows[1].at(-3)).toBe("0"); // lint_errors
  });
});

describe("Store", () => {
  let dir: string;
  let store: Store;
  const open = () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "relistify-"));
    store = new Store(path.join(dir, "test.sqlite"));
    return store;
  };
  afterEach(() => {
    store?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("keeps master history, newest first, and survives reopen", () => {
    const s = open();
    const p = s.createProject({ name: "Bottles", brand: "AuraSip", category: "Water Bottles" });
    s.addMaster(p.id, brief, cleanDraft, { provider: "fake", model: "fake-1", repairs: 0 }, "generated");
    s.addMaster(p.id, brief, { ...cleanDraft, title: "Edited" }, { provider: "fake", model: "fake-1", repairs: 0 }, "edited");
    s.close();
    store = new Store(path.join(dir, "test.sqlite"));
    expect(store.currentMaster(p.id)?.draft.title).toBe("Edited");
    expect(store.masterHistory(p.id).map((m) => m.origin)).toEqual(["edited", "generated"]);
  });

  it("replaces SKUs atomically and cascades on delete", () => {
    const s = open();
    const p = s.createProject({ name: "Bottles", brand: "AuraSip", category: "Water Bottles" });
    s.replaceSkus(p.id, [{ sku: "A", attributes: { Color: "Red" } }, { sku: "B", attributes: {} }]);
    expect(() => s.replaceSkus(p.id, [{ sku: "C", attributes: {} }, { sku: "C", attributes: {} }])).toThrow();
    expect(s.listSkus(p.id).map((x) => x.sku)).toEqual(["A", "B"]); // failed replace rolled back
    expect(s.listProjects()[0]).toMatchObject({ skuCount: 2, hasMaster: false });
    expect(s.deleteProject(p.id)).toBe(true);
    expect(s.db.prepare("SELECT COUNT(*) AS n FROM skus").get()).toMatchObject({ n: 0 });
  });

  it("updates only the allowed project fields", () => {
    const s = open();
    const p = s.createProject({ name: "Bottles", brand: "AuraSip", category: "Water Bottles" });
    const u = s.updateProject(p.id, { name: "Flasks", id: "hijack", createdAt: "1970" } as never);
    expect(u).toMatchObject({ id: p.id, name: "Flasks", createdAt: p.createdAt });
  });
});
