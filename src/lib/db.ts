import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Brief, GenerationMeta, ListingDraft, MasterRecord, Project, Sku } from "./types";

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  category TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- Every generated or edited master is kept; the newest one is current.
CREATE TABLE IF NOT EXISTS masters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  brief TEXT NOT NULL,
  draft TEXT NOT NULL,
  meta TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('generated', 'edited')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS masters_project ON masters(project_id, id);
CREATE TABLE IF NOT EXISTS skus (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  sku TEXT NOT NULL,
  attributes TEXT NOT NULL,
  PRIMARY KEY (project_id, sku)
);
`;

type Row = Record<string, unknown>;

export class Store {
  readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    this.db.exec(SCHEMA);
  }

  close() {
    this.db.close();
  }

  private tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private project(row: Row | undefined): Project | null {
    if (!row) return null;
    return {
      id: row.id as string,
      name: row.name as string,
      brand: row.brand as string,
      category: row.category as string,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
    };
  }

  listProjects(): Array<Project & { skuCount: number; hasMaster: boolean }> {
    const rows = this.db
      .prepare(
        `SELECT p.*,
           (SELECT COUNT(*) FROM skus s WHERE s.project_id = p.id) AS sku_count,
           EXISTS (SELECT 1 FROM masters m WHERE m.project_id = p.id) AS has_master
         FROM projects p ORDER BY p.updated_at DESC`
      )
      .all() as Row[];
    return rows.map((r) => ({ ...this.project(r)!, skuCount: Number(r.sku_count), hasMaster: Boolean(r.has_master) }));
  }

  getProject(id: string): Project | null {
    return this.project(this.db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as Row | undefined);
  }

  createProject(input: { name: string; brand: string; category: string }): Project {
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db
      .prepare("INSERT INTO projects (id, name, brand, category, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, input.name, input.brand, input.category, now, now);
    return this.getProject(id)!;
  }

  updateProject(id: string, patch: Partial<Pick<Project, "name" | "brand" | "category">>): Project | null {
    const current = this.getProject(id);
    if (!current) return null;
    const next = { ...current, ...patch };
    this.db
      .prepare("UPDATE projects SET name = ?, brand = ?, category = ?, updated_at = ? WHERE id = ?")
      .run(next.name, next.brand, next.category, new Date().toISOString(), id);
    return this.getProject(id);
  }

  deleteProject(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM projects WHERE id = ?").run(id).changes) > 0;
  }

  private touch(id: string) {
    this.db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  }

  addMaster(
    projectId: string,
    brief: Brief,
    draft: ListingDraft,
    meta: GenerationMeta,
    origin: MasterRecord["origin"]
  ): MasterRecord {
    return this.tx(() => {
      const result = this.db
        .prepare("INSERT INTO masters (project_id, brief, draft, meta, origin, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(projectId, JSON.stringify(brief), JSON.stringify(draft), JSON.stringify(meta), origin, new Date().toISOString());
      this.touch(projectId);
      return this.master(this.db.prepare("SELECT * FROM masters WHERE id = ?").get(Number(result.lastInsertRowid)) as Row)!;
    });
  }

  private master(row: Row | undefined): MasterRecord | null {
    if (!row) return null;
    return {
      id: Number(row.id),
      projectId: row.project_id as string,
      brief: JSON.parse(row.brief as string),
      draft: JSON.parse(row.draft as string),
      meta: JSON.parse(row.meta as string),
      origin: row.origin as MasterRecord["origin"],
      createdAt: row.created_at as string,
    };
  }

  currentMaster(projectId: string): MasterRecord | null {
    return this.master(
      this.db.prepare("SELECT * FROM masters WHERE project_id = ? ORDER BY id DESC LIMIT 1").get(projectId) as Row | undefined
    );
  }

  masterHistory(projectId: string, limit = 20): MasterRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM masters WHERE project_id = ? ORDER BY id DESC LIMIT ?")
      .all(projectId, limit) as Row[];
    return rows.map((r) => this.master(r)!);
  }

  replaceSkus(projectId: string, skus: Sku[]) {
    this.tx(() => {
      this.db.prepare("DELETE FROM skus WHERE project_id = ?").run(projectId);
      const insert = this.db.prepare("INSERT INTO skus (project_id, position, sku, attributes) VALUES (?, ?, ?, ?)");
      skus.forEach((s, i) => insert.run(projectId, i, s.sku, JSON.stringify(s.attributes)));
      this.touch(projectId);
    });
  }

  listSkus(projectId: string): Sku[] {
    const rows = this.db
      .prepare("SELECT sku, attributes FROM skus WHERE project_id = ? ORDER BY position")
      .all(projectId) as Row[];
    return rows.map((r) => ({ sku: r.sku as string, attributes: JSON.parse(r.attributes as string) }));
  }
}

let shared: Store | null = null;

/** The app's store, under RELISTIFY_DATA_DIR (default ./data). */
export function getStore(): Store {
  if (!shared) {
    const dir = process.env.RELISTIFY_DATA_DIR || path.join(process.cwd(), "data");
    shared = new Store(path.join(dir, "relistify.sqlite"));
  }
  return shared;
}
