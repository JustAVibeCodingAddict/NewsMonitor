import { describe, expect, it } from "vitest";
import { InvalidTransitionError, StorageError } from "../../src/core/errors.js";
import { RunContext, type RunContextOptions } from "../../src/core/run-context.js";
import { runIdFromExternal } from "../../src/core/uuid.js";
import { UUID_REGEX } from "../../src/storage/layout.js";
import { RunRecordSchema } from "../../src/storage/records.js";

// Segredo FALSO montado na hora (veja tests/unit/secrets.test.ts).
const fakeGithubToken = ["gh", "p_"].join("") + "A".repeat(36);

/** Relógio de mentira: devolve os instantes na ordem e repete o último. */
function clock(...times: string[]): () => Date {
  let index = 0;
  return () => new Date(times[Math.min(index++, times.length - 1)] ?? "");
}

function newContext(overrides: Partial<RunContextOptions> = {}): RunContext {
  return RunContext.create({
    workflowName: "health-check",
    triggerType: "manual",
    now: clock("2026-11-28T06:17:03.000Z", "2026-11-28T06:17:05.250Z"),
    ...overrides,
  });
}

describe("criação", () => {
  it("começa pendente, com origem, rotina e hora de início", () => {
    const context = newContext({ triggerType: "scheduled" });
    expect(context.status).toBe("pending");
    expect(context.workflowName).toBe("health-check");
    expect(context.triggerType).toBe("scheduled");
    expect(context.startedAt.toISOString()).toBe("2026-11-28T06:17:03.000Z");
    expect(context.durationMs).toBeNull();
    expect(context.snapshot()).toMatchObject({
      status: "pending",
      started_at: "2026-11-28T06:17:03.000Z",
      created_at: "2026-11-28T06:17:03.000Z",
      finished_at: null,
      duration_ms: null,
      error_summary: null,
      external_run_id: null,
    });
  });

  it("sem identificador externo, cada execução recebe um UUID próprio", () => {
    const first = newContext();
    const second = newContext();
    expect(first.id).toMatch(UUID_REGEX);
    expect(first.id).not.toBe(second.id);
  });

  it("com identificador externo, a mesma execução externa gera sempre o mesmo id", () => {
    const first = newContext({ externalRunId: "github-actions:123:1" });
    const second = newContext({ externalRunId: "github-actions:123:1" });
    const retry = newContext({ externalRunId: "github-actions:123:2" });
    expect(first.id).toBe(second.id);
    expect(first.id).toBe(runIdFromExternal("github-actions:123:1"));
    expect(retry.id).not.toBe(first.id);
    expect(first.snapshot().external_run_id).toBe("github-actions:123:1");
  });
});

describe("estados", () => {
  it("segue pending → running → succeeded e calcula a duração", () => {
    const context = newContext();
    context.start();
    expect(context.status).toBe("running");
    context.finish("succeeded", { summary: { verificacoes: 6 } });
    expect(context.status).toBe("succeeded");
    expect(context.durationMs).toBe(2250);
    expect(context.snapshot()).toMatchObject({
      status: "succeeded",
      finished_at: "2026-11-28T06:17:05.250Z",
      duration_ms: 2250,
      summary: { verificacoes: 6, metrics: {} },
      error_summary: null,
    });
  });

  it.each(["succeeded", "partial", "failed"] as const)("running pode terminar como %s", (status) => {
    const context = newContext();
    context.start();
    context.finish(status);
    expect(context.status).toBe(status);
  });

  it("pending pode falhar direto (a execução nem chegou a começar)", () => {
    const context = newContext();
    context.finish("failed");
    expect(context.status).toBe("failed");
  });

  it("a duração nunca fica negativa, mesmo se o relógio voltar", () => {
    const context = newContext({ now: clock("2026-11-28T06:17:03.000Z", "2026-11-28T06:17:01.000Z") });
    context.start();
    context.finish("succeeded");
    expect(context.durationMs).toBe(0);
  });

  it("recusa transições que as regras não permitem", () => {
    const started = newContext();
    started.start();
    expect(() => started.start()).toThrow(InvalidTransitionError);

    const finished = newContext();
    finished.start();
    finished.finish("succeeded");
    expect(() => finished.finish("failed")).toThrow(InvalidTransitionError);
    expect(() => finished.start()).toThrow(InvalidTransitionError);
    expect(finished.status).toBe("succeeded");
  });

  it("os registros de cada etapa seguem o formato dos dados", () => {
    const context = newContext({ externalRunId: "github-actions:123:1", triggerType: "scheduled" });
    expect(RunRecordSchema.safeParse(context.snapshot()).success).toBe(true);
    context.start();
    expect(RunRecordSchema.safeParse(context.snapshot()).success).toBe(true);
    context.addMetric("verificacoes", 6);
    context.recordError(new StorageError("algo falhou"));
    context.finish("partial");
    expect(RunRecordSchema.safeParse(context.snapshot()).success).toBe(true);
  });
});

describe("métricas e erros", () => {
  it("as métricas e os erros entram no resumo", () => {
    const context = newContext();
    context.start();
    context.addMetric("checks_ok", 5);
    context.addMetric("checks_ok", 6);
    context.recordError(new StorageError("Falhou ao gravar"));
    context.recordError("storage: texto simples");
    context.finish("partial", { summary: { status: "degraded" } });
    expect(context.snapshot()).toMatchObject({
      summary: { status: "degraded", metrics: { checks_ok: 6 }, errors: ["STORAGE_ERROR: Falhou ao gravar", "storage: texto simples"] },
      error_summary: "STORAGE_ERROR: Falhou ao gravar | storage: texto simples",
    });
  });

  it("um resumo de erro informado vale mais que os erros registrados", () => {
    const context = newContext();
    context.recordError("um erro");
    context.finish("failed", { errorSummary: "resumo escolhido" });
    expect(context.snapshot().error_summary).toBe("resumo escolhido");
  });

  it("guarda no máximo 20 erros e nunca guarda segredos", () => {
    const context = newContext();
    for (let index = 0; index < 30; index += 1) {
      context.recordError(`erro ${index}`);
    }
    expect(context.errors).toHaveLength(20);

    const other = newContext();
    other.recordError(new StorageError(`usou ${fakeGithubToken}`));
    other.finish("failed", { errorSummary: `falhou com ${fakeGithubToken}` });
    expect(JSON.stringify(other.snapshot())).not.toContain(fakeGithubToken);
  });

  it("recusa métricas que não são números finitos", () => {
    const context = newContext();
    expect(() => context.addMetric("x", Number.NaN)).toThrow(RangeError);
    expect(() => context.addMetric("x", Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
