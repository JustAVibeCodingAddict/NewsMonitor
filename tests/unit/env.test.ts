import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config/env.js";
import { ConfigError } from "../../src/core/errors.js";

function messageOf(env: Record<string, string | undefined>): string {
  try {
    loadConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as Error).message;
  }
  throw new Error("loadConfig deveria ter recusado");
}

describe("loadConfig", () => {
  it("lê variáveis válidas", () => {
    expect(loadConfig({ NODE_ENV: "production", LOG_LEVEL: "debug", DATA_DIR: "./dados" })).toEqual({
      nodeEnv: "production",
      logLevel: "debug",
      dataDir: "./dados",
    });
  });

  it("usa os padrões de NODE_ENV e LOG_LEVEL", () => {
    expect(loadConfig({ DATA_DIR: "./dados" })).toEqual({ nodeEnv: "development", logLevel: "info", dataDir: "./dados" });
  });

  it("trata variável vazia como ausente (como no .env.example)", () => {
    expect(loadConfig({ NODE_ENV: "", LOG_LEVEL: "  ", DATA_DIR: "./dados" })).toMatchObject({
      nodeEnv: "development",
      logLevel: "info",
    });
  });

  it("ignora as outras variáveis do ambiente e tira espaços de DATA_DIR", () => {
    expect(loadConfig({ PATH: "/usr/bin", HOME: "/root", DATA_DIR: "  ./dados  " }).dataDir).toBe("./dados");
  });

  it.each([undefined, "", "   "])("recusa DATA_DIR ausente ou vazia (%j)", (dataDir) => {
    expect(messageOf({ DATA_DIR: dataDir })).toContain("DATA_DIR");
  });

  it("recusa valores inválidos e lista todos os problemas de uma vez", () => {
    const message = messageOf({ NODE_ENV: "staging", LOG_LEVEL: "verbose" });
    expect(message).toContain("NODE_ENV");
    expect(message).toContain("LOG_LEVEL");
    expect(message).toContain("DATA_DIR");
  });

  it("nunca repete o valor inválido na mensagem", () => {
    const message = messageOf({ DATA_DIR: "./dados", LOG_LEVEL: "valor-que-nao-pode-aparecer" });
    expect(message).toContain("LOG_LEVEL");
    expect(message).not.toContain("valor-que-nao-pode-aparecer");
  });
});
