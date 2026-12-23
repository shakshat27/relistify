// Seeds a demo project with the offline provider. Never calls an API.
//   npm run demo            add the demo project
//   npm run demo -- --fresh delete existing demo projects first
import { parseCatalog } from "../src/lib/catalog";
import { getStore } from "../src/lib/db";
import { generateMaster } from "../src/lib/pipeline";
import { FakeProvider } from "../src/lib/providers";
import type { Brief } from "../src/lib/types";

const NAME = "Demo: AuraSip steel bottles";

const brief: Brief = {
  productName: "Insulated Steel Water Bottle",
  brand: "AuraSip",
  category: "Sports Water Bottles",
  features: [
    "double-wall vacuum insulation keeps drinks cold 24 hours",
    "leak-proof flip lid",
    "18/8 stainless steel body",
  ],
  targetAudience: "commuters and gym-goers",
  tone: "clear and confident",
  // Seller-supplied claims the linter must catch: one pesticidal, one guarantee.
  differentiators: ["antibacterial lid coating", "lifetime guarantee on the lid seal"],
};

const catalog = `sku,Color,Size
AS-500-BLK,Matte Black,500 ml
AS-750-BLK,Matte Black,750 ml
AS-750-SGE,Sage Green,750 ml
AS-1L-OCN,Ocean Blue,1 L
AS-1L-LTD,"Limited Edition Aurora Borealis Holographic Gradient with Engraved Constellation Pattern",1 L
`;

async function main() {
  const store = getStore();
  if (process.argv.includes("--fresh")) {
    for (const p of store.listProjects()) if (p.name === NAME) store.deleteProject(p.id);
  }
  const project = store.createProject({ name: NAME, brand: brief.brand, category: brief.category });
  const result = await generateMaster(new FakeProvider(), brief);
  store.addMaster(project.id, brief, result.draft, result.meta, "generated");
  store.replaceSkus(project.id, parseCatalog(catalog));

  const errs = (fs: { severity: string }[]) => fs.filter((f) => f.severity === "error").length;
  console.log(`Created "${NAME}" (${project.id})`);
  console.log(`  first draft: ${errs(result.initialFindings)} rule errors -> after autofix + repair: ${errs(result.findings)}`);
  console.log(`  catalog: 5 SKUs (one has a variant name long enough to push its title over 200 characters)`);
  console.log(`Open http://127.0.0.1:3000/projects/${project.id}`);
  store.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
