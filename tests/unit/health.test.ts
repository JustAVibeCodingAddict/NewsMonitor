import { describe, expect, it } from "vitest";
import { StorageError } from "../../src/core/errors.js";
import { runChecks, type Check } from "../../src/services/health.service.js";

const passing = (name: string, essential = true): Check => ({ name, essential, run: () => Promise.resolve() });
const failing = (name: string, essential: boolean, error: unknown): Check => ({
  name,
  essential,
  run: () => Promise.reject(error),
});

describe("runChecks", () => {
  it("sem falhas, o sistema está saudável", async () => {
    expect(await runChecks([passing("a"), passing("b", false)])).toEqual({
      status: "healthy",
      checks: { a: "ok", b: "ok" },
      problems: {},
    });
  });

  it("falha numa verificação essencial: unhealthy, com o motivo", async () => {
    const report = await runChecks([passing("a"), failing("b", true, new StorageError("disco cheio"))]);
    expect(report).toEqual({
      status: "unhealthy",
      checks: { a: "ok", b: "failed" },
      problems: { b: "STORAGE_ERROR: disco cheio" },
    });
  });

  it("falha só numa verificação opcional: degraded (aviso, não falha)", async () => {
    const report = await runChecks([passing("a"), failing("b", false, new StorageError("lento"))]);
    expect(report.status).toBe("degraded");
    expect(report.checks).toEqual({ a: "ok", b: "warning" });
  });

  it("essencial e opcional falhando juntas: unhealthy", async () => {
    const report = await runChecks([failing("a", false, new StorageError("x")), failing("b", true, new StorageError("y"))]);
    expect(report.status).toBe("unhealthy");
    expect(report.checks).toEqual({ a: "warning", b: "failed" });
  });

  it("continua rodando as verificações seguintes depois de uma falha", async () => {
    const ran: string[] = [];
    const record = (name: string): Check => ({
      name,
      essential: true,
      run: () => {
        ran.push(name);
        return name === "b" ? Promise.reject(new StorageError("falhou")) : Promise.resolve();
      },
    });
    const report = await runChecks([record("a"), record("b"), record("c")]);
    expect(ran).toEqual(["a", "b", "c"]);
    expect(report.checks).toEqual({ a: "ok", b: "failed", c: "ok" });
  });

  it("um erro inesperado não vaza a mensagem original", async () => {
    const report = await runChecks([failing("a", true, new TypeError("detalhe interno"))]);
    expect(report.problems["a"]).toBe("UNEXPECTED_ERROR: erro inesperado (TypeError)");
  });

  it("segredos que aparecem no motivo são escondidos", async () => {
    const secret = ["gh", "p_"].join("") + "A".repeat(36);
    const report = await runChecks([failing("a", true, new StorageError(`falhou com ${secret}`))]);
    expect(JSON.stringify(report)).not.toContain(secret);
  });
});
