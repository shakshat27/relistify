import type { Brief, ListingDraft } from "../src/lib/types";

export const brief: Brief = {
  productName: "Insulated Steel Water Bottle",
  brand: "AuraSip",
  category: "Sports Water Bottles",
  features: ["double-wall vacuum insulation keeps drinks cold 24 hours", "leak-proof flip lid", "18/8 stainless steel"],
  targetAudience: "commuters and gym-goers",
  tone: "clear and confident",
  differentiators: ["antibacterial lid coating", "lifetime replacement on the lid seal"],
};

export const cleanDraft: ListingDraft = {
  title: "AuraSip Insulated Steel Water Bottle, Leak-Proof Flip Lid, Double-Wall Vacuum",
  bullets: [
    "Keeps drinks cold for 24 hours with double-wall vacuum insulation.",
    "Leak-proof flip lid that opens with one hand.",
    "Made from 18/8 stainless steel with no plastic taste.",
    "Fits most car cup holders and gym bag pockets.",
    "Includes one bottle and one spare lid seal.",
  ],
  description: "The AuraSip bottle keeps water cold through a full day of commuting and training.",
  searchTerms: "thermos flask hydration gym commute cold drinks travel tumbler",
  imageGuidance: ["Main image on white", "Infographic", "Lifestyle"],
};
