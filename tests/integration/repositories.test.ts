import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DataValidationError, DuplicateRecordError, InvalidTransitionError, StorageError } from "../../src/core/errors.js";
import { RunContext } from "../../src/core/run-context.js";
import { RunRepository } from "../../src/repositories/run.repository.js";
import { SettingsRepository } from "../../src/repositories/settings.repository.js";
import { SourceRepository } from "../../src/repositories/source.repository.js";
import { FileStore } from "../../src/storage/file-store.js";
import { runPath, settingPath, sourcePath } from "../../src/storage/layout.js";
import { serializeRecord } from "../../src/storage/serialize.js";
import { cleanTempDirs, makeTempDir } from "./temp-dir.js";

afterEach(cleanTempDirs);

async function newStore(): Promise<{ directory: string; store: FileStore }> {
  const directory = await makeTempDir();
  return { directory, store: new FileStore(directory) };
}

function clock(...times: string[]): () => Date {
  let index = 0;
  return () => new Date(times[Math.min(index++, times.length - 1)] ?? "");
}

function newRun(externalRunId: string | null, ...times: string[]): RunContext {
  return RunContext.create({
    workflowName: "health-check",
    triggerType: "scheduled",
    externalRunId,
    now: clock(...times),
  });
}

describe("RunRepository", () => {
  it("acompanha uma execução do começo ao fim, gravando cada etapa", async () => {
    const { directory, store } = await newStore();
    const runs = new RunRepository(store);
    const context = newRun("github-actions:1:1", "2026-11-28T06:17:03.000Z", "2026-11-28T06:17:05.250Z");
    const startedAt = context.snapshot().started_at;

    await runs.create(context.snapshot());
    expect(await runs.get(context.id, startedAt)).toMatchObject({ status: "pending", finished_at: null });

    context.start();
    await runs.update(context.snapshot());
    expect(await runs.get(context.id, startedAt)).toMatchObject({ status: "running" });

    context.addMetric("verificacoes", 6);
    context.finish("succeeded", { summary: { ok: true } });
    await runs.update(context.snapshot());
    expect(await runs.get(context.id, startedAt)).toEqual(context.snapshot());
    expect(context.snapshot()).toMatchObject({ status: "succeeded", duration_ms: 2250 });

    // O arquivo fica na pasta do dia e no formato padrão.
    const path = runPath(context.id, startedAt);
    expect(path).toBe(`runs/2026/11/28/${context.id}.json`);
    expect(await readFile(join(directory, path), "utf8")).toBe(serializeRecord(context.snapshot()));
  });

  it("recusa gravar duas vezes a mesma execução externa, inclusive na virada do dia", async () => {
    const { store } = await newStore();
    const runs = new RunRepository(store);
    await runs.create(newRun("github-actions:1:1", "2026-11-27T23:59:00.000Z").snapshot());

    await expect(runs.create(newRun("github-actions:1:1", "2026-11-27T23:59:30.000Z").snapshot())).rejects.toThrow(DuplicateRecordError);
    await expect(runs.create(newRun("github-actions:1:1", "2026-11-28T00:01:00.000Z").snapshot())).rejects.toThrow(DuplicateRecordError);
    // Outra tentativa da mesma execução (re-run) é outra execução.
    await expect(runs.create(newRun("github-actions:1:2", "2026-11-28T00:01:00.000Z").snapshot())).resolves.toBeDefined();
  });

  it("execuções sem identificador externo nunca se repetem", async () => {
    const { store } = await newStore();
    const runs = new RunRepository(store);
    await runs.create(newRun(null, "2026-11-28T06:00:00.000Z").snapshot());
    await runs.create(newRun(null, "2026-11-28T06:00:00.000Z").snapshot());
  });

  it("recusa mudanças de estado que as regras não permitem e não altera o arquivo", async () => {
    const { directory, store } = await newStore();
    const runs = new RunRepository(store);
    const context = newRun("github-actions:2:1", "2026-11-28T06:17:03.000Z", "2026-11-28T06:17:05.000Z");
    await runs.create(context.snapshot());
    context.start();
    await runs.update(context.snapshot());
    context.finish("succeeded");
    await runs.update(context.snapshot());

    const path = join(directory, runPath(context.id, context.snapshot().started_at));
    const before = await readFile(path, "utf8");

    const backToRunning = { ...context.snapshot(), status: "running" as const, finished_at: null, duration_ms: null, error_summary: null };
    await expect(runs.update(backToRunning)).rejects.toThrow(InvalidTransitionError);
    await expect(runs.update({ ...context.snapshot(), status: "failed" })).rejects.toThrow(InvalidTransitionError);
    await expect(runs.update(context.snapshot())).rejects.toThrow(InvalidTransitionError);
    expect(await readFile(path, "utf8")).toBe(before);
  });

  it("recusa atualizar uma execução que não foi registrada", async () => {
    const { store } = await newStore();
    const runs = new RunRepository(store);
    await expect(runs.update(newRun(null, "2026-11-28T06:17:03.000Z").snapshot())).rejects.toThrow(StorageError);
  });

  it("recusa gravar uma execução fora do formato", async () => {
    const { directory, store } = await newStore();
    const runs = new RunRepository(store);
    const snapshot = newRun(null, "2026-11-28T06:17:03.000Z").snapshot();
    await expect(runs.create({ ...snapshot, workflow_name: "Nome Inválido" })).rejects.toThrow(DataValidationError);
    await expect(readFile(join(directory, runPath(snapshot.id, snapshot.started_at)))).rejects.toThrow();
  });
});

describe("SourceRepository", () => {
  const input = { name: "G1", domain: "g1.globo.com", base_url: "https://g1.globo.com/", source_type: "publisher" } as const;

  it("cadastra uma fonte candidata e a encontra em qualquer forma de escrever o domínio", async () => {
    const { directory, store } = await newStore();
    const sources = new SourceRepository(store);
    const created = await sources.create({ ...input, domain: " G1.Globo.COM. " }, new Date("2026-11-28T06:17:03.000Z"));

    expect(created).toMatchObject({
      domain: "g1.globo.com",
      source_status: "candidate",
      assessment_status: "pending",
      is_primary_source: false,
      enabled: true,
      consecutive_failures: 0,
      created_at: "2026-11-28T06:17:03.000Z",
      updated_at: "2026-11-28T06:17:03.000Z",
    });
    expect(await readFile(join(directory, sourcePath("g1.globo.com")), "utf8")).toBe(serializeRecord(created));
    expect(await sources.findByDomain("g1.globo.com")).toEqual(created);
    expect(await sources.findByDomain("G1.GLOBO.COM.")).toEqual(created);
    expect(await sources.findByDomain("outra.globo.com")).toBeNull();
    expect(await sources.findByDomain("http://isto-nao-e-dominio")).toBeNull();
  });

  it("recusa um domínio que já existe, mesmo escrito de outro jeito", async () => {
    const { store } = await newStore();
    const sources = new SourceRepository(store);
    await sources.create(input);
    await expect(sources.create({ ...input, domain: "G1.GLOBO.COM" })).rejects.toThrow(DuplicateRecordError);
  });

  it("recusa fonte fora do formato e não grava nada", async () => {
    const { store } = await newStore();
    const sources = new SourceRepository(store);
    await expect(sources.create({ ...input, base_url: "https://usuario:senha@g1.globo.com/" })).rejects.toThrow(DataValidationError);
    await expect(sources.create({ ...input, domain: "http://g1.globo.com" })).rejects.toThrow(DataValidationError);
    expect(await sources.findByDomain("g1.globo.com")).toBeNull();
  });
});

describe("SettingsRepository", () => {
  it("grava, lê e troca uma configuração", async () => {
    const { directory, store } = await newStore();
    const settings = new SettingsRepository(store);
    expect(await settings.get("limite")).toBeNull();

    const first = await settings.set("limite", 10, "Limite de teste", new Date("2026-11-28T06:17:03.000Z"));
    expect(first).toEqual({ key: "limite", value: 10, description: "Limite de teste", updated_at: "2026-11-28T06:17:03.000Z" });
    expect(await settings.get("limite")).toEqual(first);

    const second = await settings.set("limite", { maximo: 20 }, "Limite de teste", new Date("2026-11-28T07:00:00.000Z"));
    expect(await settings.get("limite")).toEqual(second);
    expect(await readFile(join(directory, settingPath("limite")), "utf8")).toBe(serializeRecord(second));
  });

  it("recusa segredos e nomes que sugerem credenciais", async () => {
    const { store } = await newStore();
    const settings = new SettingsRepository(store);
    await expect(settings.set("api_key", "abc", "x")).rejects.toThrow(DataValidationError);
    await expect(settings.set("limite", { senha: "abc" }, "x")).rejects.toThrow(DataValidationError);
    expect(await settings.get("limite")).toBeNull();
  });

  it("recusa uma chave que não pode ser nome de arquivo", async () => {
    const { store } = await newStore();
    const settings = new SettingsRepository(store);
    await expect(async () => settings.set("../fora", 1, "x")).rejects.toThrow(RangeError);
  });
});
