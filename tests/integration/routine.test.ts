import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runRoutine } from "../../src/app.js";
import { runIdFromExternal } from "../../src/core/uuid.js";
import { FileStore } from "../../src/storage/file-store.js";
import { runPath } from "../../src/storage/layout.js";
import type { RunRecord } from "../../src/storage/records.js";
import { cleanTempDirs, listFiles, makeTempDir, seedInitialData } from "./temp-dir.js";

// Os logs da aplicação vão para a tela. Aqui eles são capturados para serem conferidos.
let captured: string[] = [];
beforeEach(() => {
  captured = [];
  const capture = (chunk: string | Uint8Array): boolean => {
    captured.push(String(chunk));
    return true;
  };
  vi.spyOn(process.stdout, "write").mockImplementation(capture);
  vi.spyOn(process.stderr, "write").mockImplementation(capture);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanTempDirs();
});

interface LogLine {
  level: string;
  message: string;
  run_id?: string;
  [campo: string]: unknown;
}

function logs(): LogLine[] {
  return captured
    .join("")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as LogLine);
}

/** Os arquivos de execução gravados na pasta, já lidos. */
async function savedRuns(directory: string): Promise<RunRecord[]> {
  const paths = (await listFiles(directory)).filter((path) => /^runs\/\d{4}\/\d{2}\/\d{2}\/.+\.json$/.test(path));
  return Promise.all(paths.map(async (path) => JSON.parse(await readFile(join(directory, path), "utf8")) as RunRecord));
}

/** A única execução gravada na pasta (o teste falha se houver mais de uma, ou nenhuma). */
async function theOnlyRun(directory: string): Promise<RunRecord> {
  const runs = await savedRuns(directory);
  expect(runs).toHaveLength(1);
  return runs[0] as RunRecord;
}

async function preparedDirectory(): Promise<{ directory: string; initial: string[] }> {
  const directory = await makeTempDir();
  return { directory, initial: await seedInitialData(new FileStore(directory)) };
}

describe("runRoutine", () => {
  it("tudo certo: registra a execução como succeeded e devolve 0", async () => {
    const { directory, initial } = await preparedDirectory();

    expect(await runRoutine("health-check", { DATA_DIR: directory })).toBe(0);

    const run = await theOnlyRun(directory);
    expect(run).toMatchObject({
      workflow_name: "health-check",
      trigger_type: "manual",
      status: "succeeded",
      external_run_id: null,
      error_summary: null,
      summary: {
        node_version: process.version,
        health: { status: "healthy" },
        metrics: { checks_total: 6, checks_ok: 6, checks_warning: 0, checks_failed: 0 },
      },
    });
    // Nada sobra: só os arquivos iniciais e o arquivo desta execução.
    expect(await listFiles(directory)).toEqual([...initial, runPath(run.id, run.started_at)].sort());

    const lines = logs();
    expect(lines[0]).toMatchObject({ level: "info", message: "Aplicação iniciada", run_id: run.id, node_version: process.version });
    expect(lines.at(-1)).toMatchObject({ level: "info", message: "Verificação de saúde concluída", status: "healthy" });
  });

  it("no GitHub agendado: guarda o disparo e o identificador externo, e o id da execução é fixo", async () => {
    const { directory } = await preparedDirectory();
    const env = { DATA_DIR: directory, GITHUB_EVENT_NAME: "schedule", GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" };

    expect(await runRoutine("health-check", env)).toBe(0);

    expect(await theOnlyRun(directory)).toMatchObject({
      trigger_type: "scheduled",
      external_run_id: "github-actions:123:1:health-check",
      id: runIdFromExternal("github-actions:123:1:health-check"),
    });
  });

  it("a mesma execução do GitHub não é registrada duas vezes e o registro original fica intacto", async () => {
    const { directory } = await preparedDirectory();
    const env = { DATA_DIR: directory, GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" };

    expect(await runRoutine("health-check", env)).toBe(0);
    const original = await theOnlyRun(directory);

    expect(await runRoutine("health-check", env)).toBe(1);
    expect(await savedRuns(directory)).toEqual([original]);
    expect(logs().some((line) => line.level === "error" && line.message === "A execução falhou")).toBe(true);
  });

  it("outra rotina na mesma execução do GitHub é registrada à parte", async () => {
    const { directory } = await preparedDirectory();
    const env = { DATA_DIR: directory, GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" };

    expect(await runRoutine("health-check", env)).toBe(0);
    expect(await runRoutine("app-startup", env)).toBe(0);
    expect((await savedRuns(directory)).map((run) => run.workflow_name).sort()).toEqual(["app-startup", "health-check"]);
  });

  it("dados sem versão do formato: registra a execução como failed e devolve 1", async () => {
    const directory = await makeTempDir();

    expect(await runRoutine("health-check", { DATA_DIR: directory })).toBe(1);

    const run = await theOnlyRun(directory);
    expect(run).toMatchObject({ status: "failed", summary: { health: { status: "unhealthy" }, metrics: { checks_failed: 1 } } });
    expect(run.error_summary).toMatch(/schema_version: STORAGE_ERROR: Os dados não foram inicializados/);
    expect(logs().at(-1)).toMatchObject({ level: "error", message: "Verificação de saúde encontrou falhas", status: "unhealthy" });
  });

  it("pasta de dados que não existe: devolve 1 e não cria a pasta", async () => {
    const missing = join(await makeTempDir(), "nao-existe");

    expect(await runRoutine("health-check", { DATA_DIR: missing })).toBe(1);

    await expect(stat(missing)).rejects.toMatchObject({ code: "ENOENT" });
    expect(captured.join("")).toContain("DATA_DIR");
  });

  it("configuração inválida: devolve 2, explica o motivo e não grava nada", async () => {
    const directory = await makeTempDir();

    expect(await runRoutine("health-check", {})).toBe(2);
    expect(await runRoutine("health-check", { DATA_DIR: directory, LOG_LEVEL: "gritando" })).toBe(2);

    expect(await listFiles(directory)).toEqual([]);
    const errors = logs().filter((line) => line.level === "error");
    expect(errors).toHaveLength(2);
    expect(String(errors[0]?.["detalhes"])).toContain("DATA_DIR");
    expect(String(errors[1]?.["detalhes"])).toContain("LOG_LEVEL");
    expect(captured.join("")).not.toContain("gritando");
  });
});
