import { describe, expect, it } from "vitest";
import {
  AppError,
  ConfigError,
  DataValidationError,
  DuplicateRecordError,
  InvalidTransitionError,
  StorageError,
  describeError,
  describeIssues,
} from "../../src/core/errors.js";

// Segredo FALSO montado na hora (veja tests/unit/secrets.test.ts).
const fakeGithubToken = ["gh", "p_"].join("") + "A".repeat(36);

describe("classes de erro", () => {
  it.each([
    [ConfigError, "CONFIG_INVALID"],
    [StorageError, "STORAGE_ERROR"],
    [DataValidationError, "DATA_INVALID"],
    [DuplicateRecordError, "DUPLICATE_RECORD"],
    [InvalidTransitionError, "INVALID_TRANSITION"],
  ] as const)("%o tem o código %s, o nome da classe e guarda a causa", (ErrorClass, code) => {
    const cause = new Error("causa técnica");
    const error = new ErrorClass("mensagem", { cause });
    expect(error).toBeInstanceOf(AppError);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe(code);
    expect(error.name).toBe(ErrorClass.name);
    expect(error.message).toBe("mensagem");
    expect(error.cause).toBe(cause);
  });
});

describe("describeError", () => {
  it("mostra código e mensagem dos erros do sistema", () => {
    expect(describeError(new StorageError("Falhou ao gravar"))).toBe("STORAGE_ERROR: Falhou ao gravar");
  });

  it("não revela a mensagem de erros desconhecidos", () => {
    expect(describeError(new TypeError("o caminho /home/alguem/segredo falhou"))).toBe(
      "UNEXPECTED_ERROR: erro inesperado (TypeError)",
    );
    expect(describeError(42)).toBe("UNEXPECTED_ERROR: erro inesperado (number)");
    expect(describeError(undefined)).toBe("UNEXPECTED_ERROR: erro inesperado (undefined)");
  });

  it("aceita um texto simples como já descrito", () => {
    expect(describeError("storage: falhou")).toBe("storage: falhou");
  });

  it("esconde segredos e limita o tamanho", () => {
    const described = describeError(new StorageError(`usou ${fakeGithubToken} por engano`));
    expect(described).not.toContain(fakeGithubToken);
    expect(described).toContain("[REDACTED]");
    expect(describeError("x".repeat(5000))).toHaveLength(2000);
  });
});

describe("describeIssues", () => {
  it("lista caminho e motivo, no máximo 5, sem segredos", () => {
    const issues = Array.from({ length: 8 }, (_, index) => ({ path: ["campo", index], message: `problema ${index}` }));
    const text = describeIssues({ issues });
    expect(text.split("; ")).toHaveLength(5);
    expect(text).toContain("campo.0: problema 0");

    expect(describeIssues({ issues: [{ path: [], message: "fora do formato" }] })).toBe("(raiz): fora do formato");
    expect(describeIssues({ issues: [{ path: ["a"], message: `chave ${fakeGithubToken}` }] })).not.toContain(fakeGithubToken);
  });
});
