import { freeChain, paidDisabled, type Env, type Link } from "@bitbaum/ai-kit";
import { byokChain, type ByokConfig } from "@bitbaum/ai-kit/byok";
import { SITE } from "@/lib/site";

/**
 * The money rule: a free user costs CHF 0, whatever the environment says.
 *
 * This file is the only one that decides which model serves a person, and the
 * only one that may read APP_MODEL, FREE_MODEL or AI_PAID_DISABLED
 * (lib/model.test.ts fails on another reader).
 *
 *   own key      the key's own model, billed by their vendor, never by us
 *   subscriber   APP_MODEL, unless it is paid and AI_PAID_DISABLED is set
 *   anyone else  an OpenRouter id ending in ":free"
 *
 * The free models are ai-kit's list, not ai-kit's `usableChain`: that one also
 * honours APP_OPENROUTER_MODELS, a second way for the env to name a paid model.
 *
 * TODO: switch to @bitbaum/ai-kit's model-aware helper once Atlas lands it.
 */
export interface ModelUser {
  /** Pays for a plan. Nerd sells none yet, so no caller sets it: absent means free. */
  subscriber?: boolean;
  ownModel?: ByokConfig | null;
}

export const isPaidModel = (id: string): boolean => !id.endsWith(":free");

/** One OpenRouter id, `vendor/model:free`: not a list, not a second suffix. */
const FREE_ID = /^[^\s,:]+\/[^\s,:]+:free$/;

const openrouter = freeChain("APP").find((provider) => provider.id === "openrouter");
const FREE_MODELS = openrouter?.models.filter((id) => FREE_ID.test(id)) ?? [];
const DEFAULT_FREE_MODEL = FREE_MODELS[0];
// Fails the build after a bad ai-kit update, rather than a person's request.
if (!openrouter || !DEFAULT_FREE_MODEL) throw new Error("ai-kit lists no :free OpenRouter model");
const provider = openrouter;
const defaultFreeModel: string = DEFAULT_FREE_MODEL;

function freeModel(env: Env): string {
  const wanted = env.FREE_MODEL?.trim() ?? "";
  return FREE_ID.test(wanted) ? wanted : defaultFreeModel;
}

/** Set, and not to an off word. Unset means off here, unlike in ai-kit. */
function paidRefused(env: Env): boolean {
  return Boolean(env.AI_PAID_DISABLED?.trim()) && paidDisabled(env);
}

/** The model id that serves this person. */
export function resolveModel(user: ModelUser, env: Env = process.env): string {
  if (user.ownModel) return user.ownModel.model;
  const appModel = env.APP_MODEL?.trim();
  if (user.subscriber === true && appModel && !(isPaidModel(appModel) && paidRefused(env))) {
    return appModel;
  }
  return freeModel(env);
}

export interface ModelRoute {
  chain: Link[];
  env: Env;
  extraHeaders?: Record<string, string>;
}

/**
 * What ai-kit's `complete()` walks: the resolved model, then only `:free` ones
 * as fallbacks. Empty without OPENROUTER_API_KEY. An own key never falls back
 * to ours, and ours never to theirs.
 */
export function modelRoute(user: ModelUser, env: Env = process.env): ModelRoute {
  const model = resolveModel(user, env);
  if (user.ownModel) {
    return byokChain({ ...user.ownModel, model }, { url: SITE.url, title: SITE.title });
  }
  if (!env[provider.keyEnv]?.trim()) return { chain: [], env };
  const ids = new Set([model, freeModel(env), ...FREE_MODELS]);
  return { chain: [...ids].map((id) => ({ provider, model: id })), env };
}
