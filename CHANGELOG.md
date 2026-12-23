# Changelog

## Unreleased: rules checked against real Amazon listings (24 December 2026)

**Look at this first**: open a project and scroll to **Compared with real listings**, next to the rule check. It needs no AI model.

**The finding**: 44% of listings that were live on Amazon got an error from Relistify. Almost all of it was one rule, "more than 5 bullets", which was far too strict.

**New**
- The rules were run on 17,719 real US listings from Amazon's open dataset (ABO, CC BY 4.0) and corrected. On the half kept aside for the test, listings with an error fell from 44.1% to 1.4%.
- **Compared with real listings** shows your title and bullet lengths against real listings of 40 product types.
- `npm run reality` and `npm run norms` repeat the measurements.
- README reorganised so that starting comes first; design notes moved to `docs/details.md`.

**Rules that changed**
- More than five bullets: now a warning.
- "Not FDA-approved" is no longer treated as an FDA claim.
- "#1 ingredient is chicken" is no longer treated as a sales ranking.
- QWERTY and AZERTY are no longer treated as shouting.

**How it was tested**: 182 tests, 52 of 52 rule cases, type check, lint and production build all pass.

**What this doesn't show**
- Only false alarms were measured. There is no open data on rejected listings, so how many bad listings get through is unknown.
- The listings are mostly Amazon's own brands, and older than Amazon's January 2025 title policy.
- Typical isn't the same as good: the comparison says nothing about sales.
- There's no water bottle, phone case or electronics range yet, because those types had fewer than 40 distinct listings.
