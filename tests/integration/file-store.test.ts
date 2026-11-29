import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DataValidationError, DuplicateRecordError, StorageError } from "../../src/core/errors.js";
import { FileStore } from "../../src/storage/file-store.js";
import { SettingRecordSchema } from "../../src/storage/records.js";
import { serializeRecord } from "../../src/storage/serialize.js";
import { cleanTempDirs, makeTempDir } from "./temp-dir.js";

// Segredo FALSO montado na hora (veja tests/unit/secrets.test.ts).
const fakeGithubToken = ["gh", "p_"].join("") + "A".repeat(36);

const setting = { key: "teste", value: 1, description: "Configuração de teste", updated_at: "2026-11-28T06:17:03.000Z" };

afterEach(cleanTempDirs);

async function newStore(): Promise<{ directory: string; store: FileStore }> {
  const directory = await makeTempDir();
  return { directory, store: new FileStore(directory) };
}

/** Nomes de arquivos temporários esquecidos em qualquer pasta. */
async function leftovers(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { recursive: true });
  return entries.filter((entry) => entry.split(/[\\/]/).pop()?.startsWith(".tmp-"));
}

describe("gravar e ler texto", () => {
  it("grava, lê, confere se existe e apaga", async () => {
    const { store } = await newStore();
    expect(await store.exists("runs/2026/11/28/a.json")).toBe(false);
    expect(await store.readText("runs/2026/11/28/a.json")).toBeNull();

    await store.writeText("runs/2026/11/28/a.json", "conteúdo\n", "create");
    expect(await store.exists("runs/2026/11/28/a.json")).toBe(true);
    expect(await store.readText("runs/2026/11/28/a.json")).toBe("conteúdo\n");

    expect(await store.delete("runs/2026/11/28/a.json")).toBe(true);
    expect(await store.delete("runs/2026/11/28/a.json")).toBe(false);
    expect(await store.exists("runs/2026/11/28/a.json")).toBe(false);
  });

  it("criar duas vezes o mesmo arquivo falha e mantém o primeiro conteúdo", async () => {
    const { directory, store } = await newStore();
    await store.writeText("a/b.json", "primeiro", "create");
    await expect(store.writeText("a/b.json", "segundo", "create")).rejects.toThrow(DuplicateRecordError);
    expect(await store.readText("a/b.json")).toBe("primeiro");
    expect(await leftovers(directory)).toEqual([]);
  });

  it("substituir troca o arquivo inteiro e não deixa arquivo temporário", async () => {
    const { directory, store } = await newStore();
    await store.writeText("a/b.json", "primeiro", "replace");
    await store.writeText("a/b.json", "segundo", "replace");
    expect(await store.readText("a/b.json")).toBe("segundo");
    expect(await leftovers(directory)).toEqual([]);
  });

  it("de várias gravações simultâneas do mesmo arquivo, só uma vence", async () => {
    const { directory, store } = await newStore();
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, index) => store.writeText("a/b.json", `versão ${index}`, "create")),
    );
    const winners = results.filter((result) => result.status === "fulfilled");
    const losers = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(7);
    for (const loser of losers) {
      expect(loser.reason).toBeInstanceOf(DuplicateRecordError);
    }
    expect(await store.readText("a/b.json")).toMatch(/^versão \d$/);
    expect(await leftovers(directory)).toEqual([]);
  });
});

describe("caminhos seguros", () => {
  it.each([
    "",
    "/etc/passwd",
    "../fora.json",
    "a/../../fora.json",
    "a/../b.json",
    "a//b.json",
    "./a.json",
    ".git/config",
    "a\\b.json",
    "a\0b.json",
  ])("recusa o caminho %j em todas as operações e não cria nada", async (path) => {
    const { directory, store } = await newStore();
    await expect(store.readText(path)).rejects.toThrow(StorageError);
    await expect(store.exists(path)).rejects.toThrow(StorageError);
    await expect(store.writeText(path, "x", "replace")).rejects.toThrow(StorageError);
    await expect(store.writeText(path, "x", "create")).rejects.toThrow(StorageError);
    await expect(store.delete(path)).rejects.toThrow(StorageError);
    expect(await readdir(directory)).toEqual([]);
    await expect(stat(join(directory, "..", "fora.json"))).rejects.toThrow();
  });
});

describe("pasta de dados", () => {
  it("aceita uma pasta que existe", async () => {
    const { store } = await newStore();
    await expect(store.ensureRoot()).resolves.toBeUndefined();
  });

  it("recusa uma pasta que não existe e não a cria", async () => {
    const { directory } = await newStore();
    const missing = new FileStore(join(directory, "nao-existe"));
    await expect(missing.ensureRoot()).rejects.toThrow(/DATA_DIR/);
    await expect(stat(join(directory, "nao-existe"))).rejects.toThrow();
  });

  it("recusa quando o caminho é um arquivo", async () => {
    const { directory } = await newStore();
    await writeFile(join(directory, "arquivo"), "x");
    await expect(new FileStore(join(directory, "arquivo")).ensureRoot()).rejects.toThrow(/não é uma pasta/);
  });

  it("explica em português os erros do disco", async () => {
    const { directory, store } = await newStore();
    await mkdir(join(directory, "pasta.json"));
    await expect(store.readText("pasta.json")).rejects.toThrow(/Não foi possível ler "pasta.json": erro EISDIR/);

    await writeFile(join(directory, "arquivo"), "x");
    const error = await store.writeText("arquivo/b.json", "x", "create").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StorageError);
    expect(error).not.toBeInstanceOf(DuplicateRecordError);
    expect((error as StorageError).cause).toBeDefined();
  });
});

describe("registros JSON", () => {
  it("grava no formato padrão (2 espaços e quebra de linha) e lê de volta", async () => {
    const { directory, store } = await newStore();
    const saved = await store.writeRecord("settings/teste.json", SettingRecordSchema, setting, "create");
    expect(saved).toEqual(setting);
    expect(await readFile(join(directory, "settings", "teste.json"), "utf8")).toBe(serializeRecord(setting));
    expect(await store.readRecord("settings/teste.json", SettingRecordSchema)).toEqual(setting);
    expect(await store.readRecord("settings/nao-existe.json", SettingRecordSchema)).toBeNull();
  });

  it("não grava registro fora do formato, nem um segredo", async () => {
    const { directory, store } = await newStore();
    await expect(store.writeRecord("settings/a.json", SettingRecordSchema, { ...setting, extra: 1 }, "create")).rejects.toThrow(DataValidationError);
    const error = await store
      .writeRecord("settings/b.json", SettingRecordSchema, { ...setting, value: fakeGithubToken }, "create")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DataValidationError);
    expect((error as Error).message).not.toContain(fakeGithubToken);
    expect(await readdir(directory)).toEqual([]);
  });

  it("recusa arquivo corrompido ou fora do formato, sem repetir o conteúdo", async () => {
    const { directory, store } = await newStore();
    await mkdir(join(directory, "settings"));
    await writeFile(join(directory, "settings", "quebrado.json"), "{ isto não é json");
    await expect(store.readRecord("settings/quebrado.json", SettingRecordSchema)).rejects.toThrow(/não é um JSON válido/);

    await writeFile(join(directory, "settings", "errado.json"), JSON.stringify({ ...setting, value: fakeGithubToken }));
    const error = await store.readRecord("settings/errado.json", SettingRecordSchema).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DataValidationError);
    expect((error as Error).message).toContain("settings/errado.json");
    expect((error as Error).message).not.toContain(fakeGithubToken);
  });
});
