import { describe, expect, it } from "vitest";
import { handle } from "../src/lib/http";

const ok = handle(async () => new Response("ok"));
const req = (method: string, headers: Record<string, string>) =>
  new Request("http://127.0.0.1:3000/api/projects", { method, headers, body: method === "GET" ? undefined : "{}" });

describe("same-origin guard", () => {
  it("blocks a cross-site POST, allows same-origin and header-less clients", async () => {
    expect((await ok(req("POST", { host: "127.0.0.1:3000", origin: "https://evil.example" }))).status).toBe(403);
    expect((await ok(req("POST", { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" }))).status).toBe(200);
    expect((await ok(req("POST", { host: "127.0.0.1:3000" }))).status).toBe(200);
  });

  it("leaves GET alone", async () => {
    expect((await ok(req("GET", { host: "127.0.0.1:3000", origin: "https://evil.example" }))).status).toBe(200);
  });

  it("hides unexpected errors", async () => {
    const boom = handle(async () => {
      throw new Error("secret path C:/x");
    });
    const res = await boom(req("GET", {}));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal error" });
  });
});
