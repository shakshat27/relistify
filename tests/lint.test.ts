import { describe, expect, it } from "vitest";
import { autofix, byteLength, lintDraft, RULES } from "../src/lib/lint";
import { cleanDraft } from "./fixtures";

const rules = (d: typeof cleanDraft, brand = "AuraSip") => lintDraft(d, { brand }).map((f) => f.rule);

describe("lintDraft", () => {
  it("passes a clean listing with no errors or warnings", () => {
    const findings = lintDraft(cleanDraft, { brand: "AuraSip" });
    expect(findings.filter((f) => f.severity !== "info")).toEqual([]);
  });

  it("flags titles over 200 characters and notes titles over 80", () => {
    expect(rules({ ...cleanDraft, title: "AuraSip ".padEnd(201, "x") })).toContain("title.length");
    expect(rules({ ...cleanDraft, title: "AuraSip ".padEnd(81, "x") })).toContain("title.mobile");
    expect(rules({ ...cleanDraft, title: "AuraSip ".padEnd(80, "x") })).not.toContain("title.mobile");
  });

  it("allows exactly 200 characters", () => {
    const title = ("AuraSip " + "y".repeat(200)).slice(0, 200);
    expect(rules({ ...cleanDraft, title })).not.toContain("title.length");
  });

  it("flags forbidden title characters, except inside the brand", () => {
    expect(rules({ ...cleanDraft, title: "AuraSip Bottle! Best $ value" })).toContain("title.chars");
    expect(rules({ ...cleanDraft, title: "Yahoo! Bottle 1 L" }, "Yahoo!")).not.toContain("title.chars");
  });

  it("flags a word used more than twice, but not articles or numbers", () => {
    expect(rules({ ...cleanDraft, title: "AuraSip Bottle Bottle Bottle" })).toContain("title.repeat");
    expect(rules({ ...cleanDraft, title: "AuraSip Bottle for the gym, for the office, for the car" })).not.toContain("title.repeat");
    expect(rules({ ...cleanDraft, title: "AuraSip Bottle 1 L 1 L 1 L" })).not.toContain("title.repeat");
  });

  it("flags long all-caps words but not acronyms or the brand", () => {
    expect(rules({ ...cleanDraft, title: "AuraSip SUPER Bottle EXTRA LARGE" })).toContain("title.caps");
    expect(rules({ ...cleanDraft, title: "AuraSip Bottle, BPA Free, USB Light" })).not.toContain("title.caps");
    expect(rules({ ...cleanDraft, title: "HYDROMAX Bottle" }, "HYDROMAX")).not.toContain("title.caps");
  });

  it("counts search terms in UTF-8 bytes, not characters", () => {
    const ascii = "a".repeat(249);
    const accented = "é".repeat(125); // 250 bytes, 125 characters
    expect(byteLength(accented)).toBe(250);
    expect(rules({ ...cleanDraft, searchTerms: ascii })).not.toContain("searchTerms.bytes");
    expect(rules({ ...cleanDraft, searchTerms: accented })).toContain("searchTerms.bytes");
  });

  it("flags search terms that repeat the title or brand", () => {
    const f = lintDraft({ ...cleanDraft, searchTerms: "auraSip bottle thermos" }, { brand: "AuraSip" });
    const hit = f.find((x) => x.rule === "searchTerms.redundant");
    expect(hit?.match).toBe("aurasip bottle");
  });

  it("flags claims in any field with the right location", () => {
    const d = { ...cleanDraft, bullets: [...cleanDraft.bullets] };
    d.bullets[2] = "Antibacterial lid kills 99.9% of germs.";
    const f = lintDraft(d, { brand: "AuraSip" }).find((x) => x.rule === "claim.pesticide");
    expect(f).toMatchObject({ field: "bullets", index: 2, severity: "error" });
  });

  it.each([
    ["claim.medical", "Helps cure headaches"],
    ["claim.fda", "FDA approved materials"],
    ["promo.price", "Free shipping on every order"],
    ["promo.ranking", "The #1 bottle on the market"],
    ["promo.ranking", "Best-seller in its class"],
    ["promo.guarantee", "100% satisfaction guaranteed"],
    ["content.contact", "Visit www.example.com for more"],
    ["claim.environment", "Eco-friendly packaging"],
  ])("%s catches %j", (rule, text) => {
    expect(rules({ ...cleanDraft, description: text })).toContain(rule);
  });

  it("does not flag ordinary words that contain claim words", () => {
    const d = { ...cleanDraft, description: "Treated with care; the retreat-ready design fits a heel cup. Salesforce-free." };
    const found = rules(d);
    expect(found).not.toContain("claim.medical");
    expect(found).not.toContain("promo.price");
  });

  it("wants five bullets", () => {
    expect(rules({ ...cleanDraft, bullets: cleanDraft.bullets.slice(0, 3) })).toContain("bullets.count");
    expect(lintDraft({ ...cleanDraft, bullets: [] }).map((f) => f.rule)).toContain("field.empty");
  });

  it("every emitted rule id is documented in RULES", () => {
    const ids = new Set(RULES.map((r) => r.id));
    const bad = {
      title: "x".repeat(250) + "! WORDS WORDS WORDS",
      bullets: ["y".repeat(300), "cures it", "free shipping", "#1"],
      description: "",
      searchTerms: "a, b; " + "é".repeat(200),
      imageGuidance: [],
    };
    for (const f of lintDraft(bad, { brand: "Acme" })) expect(ids.has(f.rule), f.rule).toBe(true);
  });
});

describe("lintDraft details", () => {
  it("reports every distinct claim in a field, with the text as written", () => {
    const f = lintDraft({ ...cleanDraft, description: "Free shipping! On sale. free shipping. Amazon’s Choice." }, { brand: "AuraSip" });
    expect(f.filter((x) => /^promo/.test(x.rule)).map((x) => x.match)).toEqual(["Free shipping", "On sale", "Amazon’s Choice"]);
  });

  it("wants the brand as a whole word at the start of the title", () => {
    expect(rules({ ...cleanDraft, title: "Cooler Bag" }, "Cool")).toContain("title.brand");
    expect(rules({ ...cleanDraft, title: "Cool Cooler Bag" }, "Cool")).not.toContain("title.brand");
  });
});

describe("autofix", () => {
  it("keeps search terms in scripts with combining marks, and terms with symbols", () => {
    expect(autofix({ ...cleanDraft, searchTerms: "पानी की बोतल, 1/2 c++ \"thermos\"" }).searchTerms)
      .toBe("पानी की बोतल 1/2 c++ thermos");
  });

  it("finds the brand only as a whole word", () => {
    expect(autofix({ ...cleanDraft, title: "On! Compression_Sock" }, { brand: "On!" }).title).toBe("On! Compression Sock");
    expect(autofix({ ...cleanDraft, searchTerms: "running compression" }, { brand: "On" }).searchTerms).toBe("running compression");
  });

  it("removes forbidden characters outside the brand and cleans search terms", () => {
    const fixed = autofix(
      { ...cleanDraft, title: "Yahoo! Bottle? Great_value {new}", searchTerms: "bottle, thermos; thermos flask" },
      { brand: "Yahoo!" }
    );
    expect(fixed.title).toBe("Yahoo! Bottle Great value new");
    expect(fixed.searchTerms).toBe("thermos flask");
  });

  it("cuts search terms on a word boundary under the byte limit", () => {
    const many = Array.from({ length: 80 }, (_, i) => `term${i}`).join(" ");
    const fixed = autofix({ ...cleanDraft, searchTerms: many }, { brand: "AuraSip" });
    expect(byteLength(fixed.searchTerms)).toBeLessThanOrEqual(249);
    expect(fixed.searchTerms.split(" ").every((w) => /^term\d+$/.test(w))).toBe(true);
  });

  it("never changes meaning: claims stay for the linter to report", () => {
    const fixed = autofix({ ...cleanDraft, description: "Antibacterial coating." }, { brand: "AuraSip" });
    expect(fixed.description).toBe("Antibacterial coating.");
  });
});
