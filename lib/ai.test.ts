import { describe, expect, it } from "vitest";
import { ask, freeAvailable, MAX_PROMPT } from "./ai";

/** A vendor that answers every request with `reply`, OpenAI-shaped. */
function vendor(reply: string, seen: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(String(input));
    void init;
    return new Response(
      JSON.stringify({ id: "x", choices: [{ message: { role: "assistant", content: reply } }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
}

describe("free chain", () => {
  it("is empty — and the feature says so — without any vendor key", () => {
    expect(freeAvailable({})).toBe(false);
  });

  it("switches on with the OpenRouter key, the only vendor with :free models", () => {
    expect(freeAvailable({ OPENROUTER_API_KEY: "k" })).toBe(true);
    expect(freeAvailable({ GROQ_API_KEY: "k" })).toBe(false);
  });
});

describe("ask", () => {
  it("refuses an empty or oversized prompt before calling anyone", async () => {
    const seen: string[] = [];
    const env = { OPENROUTER_API_KEY: "k" };
    expect(await ask("  ", { env, user: {}, fetchImpl: vendor("x", seen) })).toEqual({
      ok: false,
      error: "empty_prompt",
    });
    expect(
      await ask("x".repeat(MAX_PROMPT + 1), { env, user: {}, fetchImpl: vendor("x", seen) }),
    ).toEqual({
      ok: false,
      error: "too_long",
    });
    expect(seen).toEqual([]);
  });

  it("says not_configured rather than failing when no key exists", async () => {
    expect(await ask("hello", { env: {}, user: {} })).toEqual({
      ok: false,
      error: "not_configured",
    });
  });

  it("answers through the free chain", async () => {
    const outcome = await ask("hello", {
      env: { OPENROUTER_API_KEY: "k" },
      user: {},
      fetchImpl: vendor("hi"),
    });
    expect(outcome).toMatchObject({ ok: true, text: "hi", ownModel: false });
  });

  it("sends a free user's prompt only to :free models, through every fallback", async () => {
    const models: string[] = [];
    const failing = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      models.push((JSON.parse(String(init?.body)) as { model: string }).model);
      return new Response("no", { status: 404 });
    }) as typeof fetch;
    const outcome = await ask("hello", {
      env: { OPENROUTER_API_KEY: "k", APP_MODEL: "vendor/paid", FREE_MODEL: "vendor/paid" },
      user: {},
      fetchImpl: failing,
    });
    expect(outcome).toEqual({ ok: false, error: "busy" });
    expect(models.length).toBeGreaterThan(1);
    expect(models.filter((id) => !id.endsWith(":free"))).toEqual([]);
  });

  it("serves a person's own key only to their own model, at their vendor", async () => {
    const seen: string[] = [];
    const outcome = await ask("hello", {
      env: { OPENROUTER_API_KEY: "server-key" },
      user: { ownModel: { vendor: "openrouter", apiKey: "sk-or-own", model: "some/model" } },
      fetchImpl: vendor("mine", seen),
    });
    expect(outcome).toMatchObject({ ok: true, text: "mine", ownModel: true });
    expect(seen.every((url) => url.includes("openrouter.ai"))).toBe(true);
  });
});
