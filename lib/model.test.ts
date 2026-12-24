import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPaidModel, modelRoute, resolveModel } from "./model";

const PAID = "vendor/paid-model";
const FREE = "vendor/chosen:free";
const ownModel = { vendor: "openrouter", apiKey: "sk-or-own", model: "their/model" } as const;
const ids = (...args: Parameters<typeof modelRoute>) =>
  modelRoute(...args).chain.map((link) => link.model);

describe("isPaidModel", () => {
  it("calls everything without the :free suffix paid", () => {
    expect(isPaidModel(FREE)).toBe(false);
    expect(isPaidModel(PAID)).toBe(true);
    expect(isPaidModel("vendor/model:free-ish")).toBe(true);
  });
});

describe("resolveModel", () => {
  it("gives a free user a :free model when APP_MODEL is paid", () => {
    expect(resolveModel({}, { APP_MODEL: PAID })).toMatch(/:free$/);
    expect(resolveModel({ subscriber: false }, { APP_MODEL: PAID })).toMatch(/:free$/);
    expect(resolveModel({}, { APP_MODEL: PAID, FREE_MODEL: FREE })).toBe(FREE);
  });

  it.each([PAID, ":free", "", "vendor/paid,vendor/x:free", "vendor/model:online:free"])(
    "ignores FREE_MODEL=%j",
    (value) => {
      expect(resolveModel({}, { FREE_MODEL: value })).toBe(resolveModel({}, {}));
      expect(resolveModel({}, { FREE_MODEL: value })).toMatch(/:free$/);
    },
  );

  it("gives a subscriber APP_MODEL, or the free model when none is set", () => {
    expect(resolveModel({ subscriber: true }, { APP_MODEL: PAID })).toBe(PAID);
    expect(resolveModel({ subscriber: true }, { FREE_MODEL: FREE })).toBe(FREE);
  });

  it("refuses a subscriber's paid model when AI_PAID_DISABLED is set", () => {
    const env = { APP_MODEL: PAID, FREE_MODEL: FREE };
    expect(resolveModel({ subscriber: true }, { ...env, AI_PAID_DISABLED: "1" })).toBe(FREE);
    expect(resolveModel({ subscriber: true }, { ...env, AI_PAID_DISABLED: "0" })).toBe(PAID);
    expect(
      resolveModel({ subscriber: true }, { APP_MODEL: "a/b:free", AI_PAID_DISABLED: "1" }),
    ).toBe("a/b:free");
  });

  it("gives a person with their own key that key's model, kill switch or not", () => {
    const env = { APP_MODEL: PAID, AI_PAID_DISABLED: "1" };
    expect(resolveModel({ ownModel }, env)).toBe("their/model");
    expect(resolveModel({ ownModel, subscriber: true }, env)).toBe("their/model");
  });
});

describe("modelRoute", () => {
  const hostile = {
    OPENROUTER_API_KEY: "k",
    GROQ_API_KEY: "k",
    APP_MODEL: PAID,
    FREE_MODEL: PAID,
    APP_OPENROUTER_MODELS: PAID,
  };

  it("offers a free user no paid link, whatever the env says", () => {
    const chain = ids({}, hostile);
    expect(chain.length).toBeGreaterThan(1);
    expect(chain.filter(isPaidModel)).toEqual([]);
  });

  it("falls back from a subscriber's model to free ones only", () => {
    const [first, ...rest] = ids({ subscriber: true }, hostile);
    expect(first).toBe(PAID);
    expect(rest.length).toBeGreaterThan(0);
    expect(rest.filter(isPaidModel)).toEqual([]);
    expect(
      ids({ subscriber: true }, { ...hostile, AI_PAID_DISABLED: "1" }).filter(isPaidModel),
    ).toEqual([]);
  });

  it("uses only the person's key for their own model", () => {
    const route = modelRoute({ ownModel }, hostile);
    expect(route.chain.map((link) => link.model)).toEqual(["their/model"]);
    expect(Object.values(route.env)).toEqual(["sk-or-own"]);
  });
});

describe("the one place", () => {
  const sources = globSync("{app,lib,components,i18n,scripts}/**/*.{ts,tsx,mjs}").filter(
    (file) => !/\.test\.ts$/.test(file) && file !== "lib/model.ts",
  );
  const matching = (pattern: RegExp) =>
    sources.filter((file) => pattern.test(readFileSync(file, "utf8")));

  it("no other file reads the model env or builds a chain", () => {
    expect(sources).toContain("lib/ai.ts");
    expect(
      matching(/APP_MODEL|FREE_MODEL|AI_PAID_DISABLED|\b(freeChain|usableChain|byokChain)\b/),
    ).toEqual([]);
  });
});
