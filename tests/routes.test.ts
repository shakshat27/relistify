import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as exportRoute } from "../src/app/api/projects/[id]/export/route";
import { POST as generate } from "../src/app/api/projects/[id]/generate/route";
import { PUT as putSkus } from "../src/app/api/projects/[id]/skus/route";
import { getStore } from "../src/lib/db";
import { ProviderError, FakeProvider } from "../src/lib/providers";
import { brief } from "./fixtures";

// Route handlers against a temporary database and the offline provider.
let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "relistify-routes-"));
  vi.stubEnv("RELISTIFY_DATA_DIR", dir);
  vi.stubEnv("RELISTIFY_PROVIDER", "fake");
});
afterAll(() => {
  getStore().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const project = () => getStore().createProject({ name: "Bottles", brand: "AuraSip", category: "Water Bottles" }).id;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown, init: RequestInit = {}) =>
  new Request("http://127.0.0.1:3000/x", { method: "POST", body: JSON.stringify(body), ...init });
const streaming = { headers: { accept: "application/x-ndjson" } };
const events = async (res: Response) => (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));

describe("generate route", () => {
  it("answers plain JSON by default and saves the draft", async () => {
    const id = project();
    const res = await generate(post({ brief }), ctx(id));
    expect(res.status).toBe(200);
    expect((await res.json()).master.id).toBe(getStore().currentMaster(id)!.id);
  });

  it("streams stages, then the result", async () => {
    const res = await generate(post({ brief }, streaming), ctx(project()));
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const seen = await events(res);
    expect(seen.slice(0, 2)).toEqual([{ stage: "writing" }, { stage: "repairing" }]);
    expect(seen[2].result.master.draft.title).toContain("AuraSip");
  });

  it("checks the request before streaming, so mistakes keep their status code", async () => {
    expect((await generate(post({ brief: {} }, streaming), ctx(project()))).status).toBe(400);
    expect((await generate(post({ brief }, streaming), ctx("nope"))).status).toBe(404);
  });

  it("reports a model failure in the stream, saves nothing and allows another try", async () => {
    const id = project();
    const spy = vi.spyOn(FakeProvider.prototype, "generate").mockRejectedValueOnce(new ProviderError("Can't reach Ollama"));
    expect(await events(await generate(post({ brief }, streaming), ctx(id)))).toEqual([
      { stage: "writing" },
      { status: 502, error: "Can't reach Ollama" },
    ]);
    spy.mockRestore();
    expect(getStore().currentMaster(id)).toBeNull();
    expect((await generate(post({ brief }), ctx(id))).status).toBe(200);
  });

  it("cancels the model call when the reader goes away, and refuses a second run meanwhile", async () => {
    const id = project();
    let aborted = false;
    const spy = vi.spyOn(FakeProvider.prototype, "generate").mockImplementationOnce(
      (_brief, signal?: AbortSignal) =>
        new Promise((_, reject) => signal!.addEventListener("abort", () => { aborted = true; reject(new ProviderError("gone")); }))
    );
    const res = await generate(post({ brief }, streaming), ctx(id));
    expect((await generate(post({ brief }), ctx(id))).status).toBe(409);
    await res.body!.cancel();
    expect(aborted).toBe(true);
    spy.mockRestore();
    await new Promise((r) => setTimeout(r, 0));
    expect((await generate(post({ brief }), ctx(id))).status).toBe(200);
  });

  it("says so when the project is deleted meanwhile", async () => {
    const id = project();
    const write = FakeProvider.prototype.generate;
    const spy = vi.spyOn(FakeProvider.prototype, "generate").mockImplementationOnce(async function (this: FakeProvider, b) {
      getStore().deleteProject(id);
      return write.call(this, b);
    });
    const res = await generate(post({ brief }), ctx(id));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/deleted while/);
    spy.mockRestore();
  });
});

describe("catalog in, listings out", () => {
  it("reads a Windows-1252 file and exports UTF-8 that Excel recognises", async () => {
    const id = project();
    await generate(post({ brief }), ctx(id));
    const body = Uint8Array.from(Buffer.from("sku;Color\r\nA;Ros\xe9", "latin1"));
    expect((await putSkus(new Request("http://127.0.0.1:3000/x", { method: "PUT", body }), ctx(id))).status).toBe(200);
    const res = await exportRoute(new Request("http://127.0.0.1:3000/x"), ctx(id));
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toContain("Rosé");
  });
});
