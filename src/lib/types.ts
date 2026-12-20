export type ListingModule = {
  title: string;
  body: string;
};

export type ListingDraft = {
  title: string;
  bullets: string[];
  description: string;
  imageGuidance: string[];
  modules: ListingModule[];
};

export type GenerateRequest = {
  productName: string;
  category: string;
  features: string[];
  targetAudience?: string;
  tone?: string;
  pricePosition?: string;
  differentiators?: string[];
};

export type Project = {
  id: string;
  name: string;
  brand: string;
  skus: number;
  status: "Draft" | "Scaling" | "Ready" | "In review" | "QA";
  owner: string;
  createdAt: string;
  updatedAt: string;
  listingDrafts: ListingDraft[];
};

export type Store = {
  projects: Project[];
};
