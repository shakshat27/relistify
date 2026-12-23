// Listing rules, kept as data so each one carries where it comes from.
//
// confidence:
//   "documented" - stated on an Amazon Seller Central help page (checked).
//   "reported"   - reported by Amazon staff in seller forums or by trade press
//                  describing Amazon policy; not confirmed on a help page.
//   "practice"   - common listing practice, not an Amazon rule. Never an error.
//
// Limits differ by category and marketplace. These defaults target amazon.com
// and can be overridden per call (see LintOptions in ./index.ts).

export type Confidence = "documented" | "reported" | "practice";

export type RuleInfo = {
  id: string;
  summary: string;
  source: string;
  confidence: Confidence;
};

export const LIMITS = {
  /** "Titles must not exceed 200 characters, including spaces." */
  titleMaxChars: 200,
  /** Amazon recommends 80 or fewer because mobile screens truncate. */
  titleRecommendedChars: 80,
  /** Generic keywords: indexed only when the total is under 250 bytes. */
  searchTermsMaxBytes: 249,
  /** Per-bullet cap varies by category; 255 is a common style-guide value. */
  bulletMaxChars: 255,
  /** Amazon staff: keep total bullet text under 1,000 characters. */
  bulletsTotalMaxChars: 1000,
  bulletCount: 5,
  descriptionMaxChars: 2000,
  /** A word may appear at most twice in a title (articles etc. excepted). */
  titleMaxWordRepeats: 2,
} as const;

/** Not allowed in titles unless part of the brand name (2025 title policy). */
export const TITLE_FORBIDDEN_CHARS = ["!", "$", "?", "_", "{", "}", "^", "¬", "¦"];

/** Words exempt from the repetition rule: prepositions, articles, conjunctions. */
export const REPEAT_EXEMPT = new Set(
  (
    "a an the and or but nor for so yet of in on at to by with from into onto " +
    "over under per as up out off about than via & x"
  ).split(" ")
);

export type PhraseRule = {
  id: string;
  severity: "error" | "warning";
  pattern: RegExp;
  message: string;
  /** Fields the phrase is checked in; all customer-facing text when omitted. */
  fields?: Array<"title" | "bullets" | "description" | "searchTerms">;
};

// Prohibited or risky claims. Health and pesticide claims need regulatory
// backing (FDA / EPA) and are the most common reason listings get suppressed;
// promotional and subjective claims are disallowed by the detail page rules.
export const PHRASES: PhraseRule[] = [
  {
    id: "claim.medical",
    severity: "error",
    // A medical verb, up to two words, then a condition ("relieves back pain"),
    // or "back pain relief", or any cure that isn't resin or glue setting. "Heat-treated", "prevents cold
    // drinks warming up" and "resin cures in 60 seconds" stay quiet.
    pattern: /\b(?:cur(?:es?|ed|ing)|heal(?:s|ing)?|treat(?:s|ing)?|prevent(?:s|ing)?|reliev(?:es?|ing)|eas(?:es?|ing)|remedy for)\s+(?:[a-z'-]+\s+){0,2}?(?:diseases?|pain|aches?|headaches?|migraines?|cancer|covid|infections?|anxiety|depression|arthritis|acne|eczema|insomnia|inflammation|diabetes|colds|common cold|a cold(?=[.,;!]|$)|flu)\b|\b(?:pain|headache|migraine|arthritis|anxiety|eczema|acne) relief\b|(?<!\bUV[- ])\bcures?\b(?!\s+(?:in|at|under|within|to|time|times|lamp|process|cycle|temperature|fully|completely|quickly|fast|hard|for \d)\b)/i,
    message: "Disease or medical claim. Needs regulatory clearance; remove it.",
  },
  {
    id: "claim.fda",
    severity: "error",
    pattern: /(?<!\b(?:not|non)[- ])\bFDA[- ](?:approved|certified|registered|cleared)\b|(?<!\bnot )\b(?:approved|certified|cleared) by the FDA\b/i,
    message: "FDA approval claim. Remove unless you hold and can show the approval.",
  },
  {
    id: "claim.pesticide",
    severity: "error",
    pattern: /\b(?:anti[- ]?(?:bacterial|microbial|fungal|viral)|kill(?:s|ing)? (?:up to )?(?:\d+(?:\.\d+)?\s?% )?(?:of )?(?:all |most |common |harmful |household )?(?:germs|bacteria|viruses|mou?ld|mildew|fungus))\b/i,
    message: "Pesticidal claim (EPA-regulated in the US). Remove unless the product is registered.",
  },
  {
    id: "claim.toxicity",
    severity: "warning",
    pattern: /\b(non[- ]?toxic|chemical[- ]?free|100% safe|completely safe)\b/i,
    message: "Absolute safety claim. Needs substantiation; prefer a specific, testable statement.",
  },
  {
    id: "claim.environment",
    severity: "warning",
    pattern: /\b(eco[- ]?friendly|environmentally friendly|biodegradable|compostable|green product)\b/i,
    message: "Environmental claim. Needs certification; name the certification instead.",
  },
  {
    id: "promo.price",
    severity: "error",
    pattern: /\b(free shipping|on sale|sale price|discount(?:ed)?|cheapest|lowest price|best price|limited[- ]time offer|buy now|\d{1,2}% off)\b/i,
    message: "Pricing or promotional language is not allowed in listing content.",
  },
  {
    id: "promo.ranking",
    severity: "error",
    pattern: /(#1\b(?! (?:ingredient|grade)\b)|\bnumber one\b|\bbest[- ]?sell(?:ers?|ing)\b|\btop[- ]rated\b|\bhot item\b|\bamazon'?s choice\b)/i,
    message: "Ranking or badge claim. Amazon awards these; sellers can't claim them.",
  },
  {
    id: "promo.guarantee",
    severity: "warning",
    pattern: /\b(100% (?:satisfaction|money[- ]back)|satisfaction guaranteed?|money[- ]back guaranteed?|lifetime guarantee)\b/i,
    message: "Guarantee claim. Only state guarantees you actually honour, and keep them out of the title.",
  },
  {
    id: "content.contact",
    severity: "error",
    pattern: /(https?:\/\/|www\.|\b[\w.+-]+@[\w-]+\.[\w.]+\b|\b[a-z0-9-]+\.(?:com|org|co\.uk)\b|\bcall us\b|\bvisit our (?:website|store)\b)/i,
    message: "URLs, email addresses and contact prompts are not allowed.",
  },
  {
    id: "content.subjective",
    severity: "warning",
    pattern: /\b(best quality|world'?s best|amazing|incredible|perfect gift|must[- ]have)\b/i,
    message: "Subjective claim. Replace with a concrete fact.",
    fields: ["title"],
  },
];

export const RULES: RuleInfo[] = [
  {
    id: "title.length",
    summary: `Title at most ${LIMITS.titleMaxChars} characters, spaces included`,
    source: "Seller Central: Product title requirements and guidelines (2025 policy)",
    confidence: "documented",
  },
  {
    id: "title.mobile",
    summary: `Title over ${LIMITS.titleRecommendedChars} characters is truncated on mobile`,
    source: "Seller Central: Product title requirements and guidelines (recommendation)",
    confidence: "documented",
  },
  {
    id: "title.chars",
    summary: `Title has none of ${TITLE_FORBIDDEN_CHARS.join(" ")} unless part of the brand`,
    source: "Seller Central: Product title requirements and guidelines (2025 policy)",
    confidence: "documented",
  },
  {
    id: "title.repeat",
    summary: `No word more than ${LIMITS.titleMaxWordRepeats} times in a title, singular and plural together (articles, prepositions, conjunctions excepted)`,
    source: "Amazon staff reply in Seller Forums; trade-press summaries of the January 2025 title policy",
    confidence: "reported",
  },
  {
    id: "title.caps",
    summary: "No ALL-CAPS words in the title except short acronyms and the brand",
    source: "Seller Central: Product detail page rules (capitalisation)",
    confidence: "reported",
  },
  {
    id: "title.brand",
    summary: "Title starts with the brand name",
    source: "Category style guides",
    confidence: "practice",
  },
  {
    id: "bullets.count",
    summary: `${LIMITS.bulletCount} bullet points (a warning: many live listings have more)`,
    source: "Seller Central: up to five key product features; severity set from real listings (docs/details.md)",
    confidence: "reported",
  },
  {
    id: "bullets.length",
    summary: `Each bullet at most ${LIMITS.bulletMaxChars} characters`,
    source: "Category style guides (limit varies by category)",
    confidence: "reported",
  },
  {
    id: "bullets.total",
    summary: `All bullets together under ${LIMITS.bulletsTotalMaxChars} characters`,
    source: "Amazon staff reply in Seller Forums",
    confidence: "reported",
  },
  {
    id: "description.length",
    summary: `Description at most ${LIMITS.descriptionMaxChars} characters`,
    source: "Category style guides",
    confidence: "reported",
  },
  {
    id: "searchTerms.bytes",
    summary: `Search terms under 250 bytes (UTF-8); over the limit nothing is indexed`,
    source: "Seller Central: Keyword attributes explained; Amazon staff in Seller Forums",
    confidence: "reported",
  },
  {
    id: "searchTerms.redundant",
    summary: "Search terms don't repeat words already in the title, or the brand",
    source: "Seller Central: Use search terms effectively",
    confidence: "reported",
  },
  {
    id: "searchTerms.punctuation",
    summary: "Search terms are space separated, without commas or semicolons",
    source: "Seller Central: Use search terms effectively",
    confidence: "reported",
  },
  {
    id: "field.empty",
    summary: "Title, bullets and description are filled in",
    source: "Required attributes",
    confidence: "reported",
  },
  ...PHRASES.map((p) => ({
    id: p.id,
    summary: p.message,
    source:
      p.id.startsWith("claim.")
        ? "Seller Central: Restricted products, health and pesticide claims"
        : "Seller Central: Product detail page rules",
    confidence: (p.id === "content.subjective" ? "practice" : "reported") as Confidence,
  })),
];
