import { describe, expect, it } from "vitest";
import { externalRunIdFromEnv, triggerTypeFromEnv } from "../../src/app.js";

describe("triggerTypeFromEnv", () => {
  it.each([
    ["schedule", "scheduled"],
    ["repository_dispatch", "api"],
    ["workflow_dispatch", "manual"],
    ["push", "manual"],
  ])("o evento %s do GitHub vira o disparo %s", (event, expected) => {
    expect(triggerTypeFromEnv({ GITHUB_EVENT_NAME: event })).toBe(expected);
  });

  it("fora do GitHub (sem evento) o disparo é manual", () => {
    expect(triggerTypeFromEnv({})).toBe("manual");
  });
});

describe("externalRunIdFromEnv", () => {
  it("junta execução, tentativa e rotina", () => {
    expect(externalRunIdFromEnv({ GITHUB_RUN_ID: "46122042917", GITHUB_RUN_ATTEMPT: "2" }, "health-check")).toBe(
      "github-actions:46122042917:2:health-check",
    );
  });

  it("a mesma execução do GitHub dá identificadores diferentes para rotinas diferentes", () => {
    const env = { GITHUB_RUN_ID: "10", GITHUB_RUN_ATTEMPT: "1" };
    expect(externalRunIdFromEnv(env, "health-check")).not.toBe(externalRunIdFromEnv(env, "app-startup"));
  });

  it("fora do GitHub não há identificador externo", () => {
    expect(externalRunIdFromEnv({}, "health-check")).toBeNull();
    expect(externalRunIdFromEnv({ GITHUB_RUN_ID: "10" }, "health-check")).toBeNull();
    expect(externalRunIdFromEnv({ GITHUB_RUN_ATTEMPT: "1" }, "health-check")).toBeNull();
  });

  it.each([
    ["execução com letras", { GITHUB_RUN_ID: "abc", GITHUB_RUN_ATTEMPT: "1" }],
    ["execução vazia", { GITHUB_RUN_ID: "", GITHUB_RUN_ATTEMPT: "1" }],
    ["execução com espaço", { GITHUB_RUN_ID: "1 2", GITHUB_RUN_ATTEMPT: "1" }],
    ["execução com comando", { GITHUB_RUN_ID: "1;rm -rf /", GITHUB_RUN_ATTEMPT: "1" }],
    ["execução com mais de 20 dígitos", { GITHUB_RUN_ID: "1".repeat(21), GITHUB_RUN_ATTEMPT: "1" }],
    ["tentativa com letras", { GITHUB_RUN_ID: "10", GITHUB_RUN_ATTEMPT: "x" }],
    ["tentativa com mais de 5 dígitos", { GITHUB_RUN_ID: "10", GITHUB_RUN_ATTEMPT: "123456" }],
  ])("ignora valores que não são só números (%s)", (_nome, env) => {
    expect(externalRunIdFromEnv(env, "health-check")).toBeNull();
  });
});
