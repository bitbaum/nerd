import { defineBrand } from "@bitbaum/design-tokens/brand";

/**
 * What this product is called and where it lives — written once, when the
 * product was created from bitbaum/fleet templates/app, and nowhere else.
 *
 * `brand` is the fleet's brand contract (@bitbaum/design-tokens/brand):
 * renaming the product is an edit to this file. `design-tokens-brand-check`
 * (in `verify`) fails if the name is typed anywhere else.
 *
 * Problem, solution, mission and vision are NOT here: they have one producer,
 * the Loki project profile (fleet AGENTS.md, "The identity contract"). Roadmap
 * and changelog are ROADMAP.md and CHANGELOG.md, which ship with the build.
 */
export const brand = defineBrand({
  name: "Nerd",
  slug: "nerd",
  domain: "nerd.orangecat.ch",
  /** The one sentence the product claims. */
  promise: "Open literature, open questions, no gatekeepers.",
  /** The public origin. The box env may override it (NEXT_PUBLIC_APP_URL). */
  url: process.env.NEXT_PUBLIC_APP_URL || undefined,
  sourceUrl: "https://github.com/bitbaum/nerd",
});

/** The older shape, derived from `brand`, for code that reads SITE. */
export const SITE = {
  slug: brand.slug,
  title: brand.name,
  url: brand.url,
  repo: brand.sourceUrl ?? "",
  promise: brand.promise ?? "",
} as const;
