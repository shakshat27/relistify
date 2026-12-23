import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { composeVariant, composeVariants, exportCsv, parseCatalog } from "../src/lib/catalog";
import { CsvError, decodeCsv, parseCsv } from "../src/lib/csv";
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

describe("decodeCsv", () => {
  it("reads UTF-8, Excel's Windows-1252 and UTF-16", () => {
    expect(decodeCsv(new TextEncoder().encode("\ufeffsku,Rosé"))).toBe("sku,Rosé");
    expect(decodeCsv(Uint8Array.from([...Buffer.from("sku,Ros\xe9 \x96 1", "latin1")]))).toBe("sku,Rosé – 1");
    expect(decodeCsv(Uint8Array.from([0xff, 0xfe, ...Buffer.from("sku,é", "utf16le")]))).toBe("sku,é");
  });
});

describe("parseCatalog", () => {
  it.each([["tab", "\t"], ["semicolon", ";"]])("reads %s-separated cells", (_name, d) => {
    expect(parseCatalog(["sku", "Color", "Size"].join(d) + "\n" + ["A", "Red", "1,5 L"].join(d))).toEqual([
      { sku: "A", attributes: { Color: "Red", Size: "1,5 L" } },
    ]);
  });

  it("is not fooled by a delimiter inside a quoted header", () => {
    expect(parseCatalog('sku,"Color; finish; coat"\nA,Red')).toEqual([{ sku: "A", attributes: { "Color; finish; coat": "Red" } }]);
  });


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
    ["sku,color\nA,red\n\n,\n,blue", /Row 5 has no SKU/],
    ["sku,size\nA,1,5 L", /Row 2: "5 L" has no column name.*quotes/],
    ["sku,,size\nA,lost,1 L", /"lost" has no column name/],
    ["sku,Color,color\nA,red,blue", /"color" appears twice/],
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

  it("keeps a value whose words are only scattered through the master title", () => {
    const master = { ...cleanDraft, title: "AuraSip Black Lid, Matte Steel Bottle" };
    expect(composeVariant(master, { sku: "S1", attributes: { Color: "Matte Black" } }).draft.title).toBe(`${master.title}, Matte Black`);
  });

  it("names a bare number, even when the master has that number", () => {
    const master = { ...cleanDraft, title: "AuraSip Bottle, Cold 24 Hours" };
    expect(composeVariant(master, { sku: "S1", attributes: { "Pack Count": "24" } }).draft.title).toBe(`${master.title}, Pack Count 24`);
  });

  it("drops search terms the variant title now covers, but not the master's own repeats", () => {
    const v = composeVariant({ ...cleanDraft, searchTerms: "thermos black bottle" }, { sku: "S1", attributes: { Color: "Black" } }, "AuraSip");
    expect(v.draft.searchTerms).toBe("thermos bottle");
    expect(v.findings.find((f) => f.rule === "searchTerms.redundant")?.match).toBe("bottle");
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
