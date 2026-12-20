import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { ListingDraft, Project, Store } from "./types";

const dataDir = path.join(process.cwd(), "data");
const dataFile = path.join(dataDir, "db.json");

const seedStore: Store = {
  projects: [
    {
      id: "seed-aura",
      name: "AuraSip Hydration",
      brand: "Aura Labs",
      skus: 48,
      status: "Scaling",
      owner: "Nora",
      createdAt: "2026-05-01T14:00:00.000Z",
      updatedAt: "2026-05-06T14:00:00.000Z",
      listingDrafts: [],
    },
    {
      id: "seed-lumen",
      name: "LumenFlow Lighting",
      brand: "LumenFlow",
      skus: 18,
      status: "In review",
      owner: "Imani",
      createdAt: "2026-05-02T10:10:00.000Z",
      updatedAt: "2026-05-06T12:30:00.000Z",
      listingDrafts: [],
    },
  ],
};

async function ensureStore(): Promise<Store> {
  try {
    const raw = await fs.readFile(dataFile, "utf-8");
    return JSON.parse(raw) as Store;
  } catch (error) {
    const errorCode = (error as NodeJS.ErrnoException).code;
    if (errorCode !== "ENOENT") {
      throw error;
    }
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(dataFile, JSON.stringify(seedStore, null, 2), "utf-8");
    return seedStore;
  }
}

async function writeStore(store: Store) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(dataFile, JSON.stringify(store, null, 2), "utf-8");
}

export async function listProjects(): Promise<Project[]> {
  const store = await ensureStore();
  return store.projects;
}

export async function getProject(projectId: string): Promise<Project | null> {
  const store = await ensureStore();
  return store.projects.find((project) => project.id === projectId) ?? null;
}

export async function createProject(input: {
  name: string;
  brand: string;
  skus: number;
  owner?: string;
}): Promise<Project> {
  const store = await ensureStore();
  const now = new Date().toISOString();
  const project: Project = {
    id: randomUUID(),
    name: input.name,
    brand: input.brand,
    skus: input.skus,
    status: "Draft",
    owner: input.owner ?? "Studio",
    createdAt: now,
    updatedAt: now,
    listingDrafts: [],
  };
  store.projects.unshift(project);
  await writeStore(store);
  return project;
}

export async function updateProject(
  projectId: string,
  patch: Partial<Pick<Project, "name" | "brand" | "skus" | "status" | "owner">>
): Promise<Project | null> {
  const store = await ensureStore();
  const project = store.projects.find((item) => item.id === projectId);
  if (!project) {
    return null;
  }
  Object.assign(project, patch, { updatedAt: new Date().toISOString() });
  await writeStore(store);
  return project;
}

export async function addDraftToProject(
  projectId: string,
  draft: ListingDraft
): Promise<Project | null> {
  const store = await ensureStore();
  const project = store.projects.find((item) => item.id === projectId);
  if (!project) {
    return null;
  }
  project.listingDrafts.unshift(draft);
  project.updatedAt = new Date().toISOString();
  await writeStore(store);
  return project;
}
