import { afterEach, describe, expect, it, vi } from "vitest";
import { StorageError } from "../../src/core/errors.js";
import { LOG_LEVELS, Logger, type LogLevel } from "../../src/core/logger.js";

// Segredo FALSO montado na hora (veja tests/unit/secrets.test.ts).
const fakeGithubToken = ["gh", "p_"].join("") + "A".repeat(36);

type Entry = Record<string, unknown>;

function capture(level: LogLevel = "debug", runId?: string) {
  const written: Array<{ level: LogLevel; line: string; entry: Entry }> = [];
  const logger = new Logger({
    level,
    module: "teste",
    runId,
    now: () => new Date("2026-11-28T06:17:03.000Z"),
    write: (writtenLevel, line) => written.push({ level: writtenLevel, line, entry: JSON.parse(line) as Entry }),
  });
  return { logger, written };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("formato", () => {
  it("escreve uma linha JSON com os campos principais na ordem", () => {
    const { logger, written } = capture();
    logger.info("Conexão verificada", { quantidade: 3 });
    expect(written).toHaveLength(1);
    expect(Object.keys(written[0]?.entry ?? {})).toEqual(["timestamp", "level", "module", "message", "quantidade"]);
    expect(written[0]?.entry).toEqual({
      timestamp: "2026-11-28T06:17:03.000Z",
      level: "info",
      module: "teste",
      message: "Conexão verificada",
      quantidade: 3,
    });
    expect(written[0]?.line).not.toContain("\n");
  });

  it("escreve o run_id quando existe, inclusive nos loggers filhos", () => {
    const { logger, written } = capture("debug", "0192f3a4-5b6c-5d8e-9f01-23456789abcd");
    logger.child("repositorio").info("oi");
    expect(written[0]?.entry["run_id"]).toBe("0192f3a4-5b6c-5d8e-9f01-23456789abcd");
    expect(written[0]?.entry["module"]).toBe("repositorio");

    const { logger: semExecucao, written: semRunId } = capture();
    semExecucao.info("oi");
    expect(semRunId[0]?.entry).not.toHaveProperty("run_id");
    semExecucao.child("outro", "abc").info("oi");
    expect(semRunId[1]?.entry["run_id"]).toBe("abc");
  });

  it("campos extras não trocam os campos principais", () => {
    const { logger, written } = capture();
    logger.info("mensagem real", { message: "falsa", level: "error", module: "outro", timestamp: "ontem", extra: true });
    expect(written[0]?.entry).toMatchObject({ message: "mensagem real", level: "info", module: "teste", timestamp: "2026-11-28T06:17:03.000Z", extra: true });
  });
});

describe("níveis", () => {
  it.each(LOG_LEVELS)("com o nível %s só passam mensagens daquele nível para cima", (minimum) => {
    const { logger, written } = capture(minimum);
    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");
    const expected = LOG_LEVELS.slice(LOG_LEVELS.indexOf(minimum));
    expect(written.map((item) => item.level)).toEqual(expected);
  });

  it("por padrão, info e debug vão para a saída normal e warn e error para a saída de erro", () => {
    const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const logger = new Logger({ level: "debug", module: "teste" });
    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");
    expect(out).toHaveBeenCalledTimes(2);
    expect(err).toHaveBeenCalledTimes(2);
  });
});

describe("proteção contra segredos", () => {
  it("esconde campos com nome de credencial, textos com formato de credencial e a mensagem", () => {
    const { logger, written } = capture();
    logger.info(`usando ${fakeGithubToken}`, {
      api_key: "qualquer-coisa",
      cabecalhos: { Authorization: "Bearer abc" },
      url: `https://exemplo.com/?x=${fakeGithubToken}`,
      lista: ["ok", fakeGithubToken],
      token_count: 5,
      senha: "",
    });
    const line = written[0]?.line ?? "";
    expect(line).not.toContain(fakeGithubToken);
    expect(line).not.toContain("qualquer-coisa");
    expect(line).not.toContain("Bearer abc");
    expect(written[0]?.entry).toMatchObject({ api_key: "[REDACTED]", cabecalhos: { Authorization: "[REDACTED]" }, token_count: 5, senha: "" });
  });

  it("escreve erros por extenso, também sem segredos", () => {
    const { logger, written } = capture();
    const error = new StorageError(`falhou com ${fakeGithubToken}`, { cause: new Error(`causa ${fakeGithubToken}`) });
    logger.error("A execução falhou", { error });
    const entry = written[0]?.entry["error"] as Entry;
    expect(entry["name"]).toBe("StorageError");
    expect(entry["code"]).toBe("STORAGE_ERROR");
    expect(typeof entry["stack"]).toBe("string");
    expect((entry["cause"] as Entry)["message"]).toContain("[REDACTED]");
    expect(written[0]?.line).not.toContain(fakeGithubToken);
  });

  it("não quebra com referência circular nem com BigInt", () => {
    const { logger, written } = capture();
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    logger.info("circular", { circular });
    logger.info("grande", { numero: 10n });
    expect(written[0]?.entry).toMatchObject({ message: "circular", aviso: expect.any(String) });
    expect(written[1]?.entry["numero"]).toBe("10");
  });
});
