import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { initialFiles } from "../../src/storage/initial-data.js";
import type { FileStore } from "../../src/storage/file-store.js";

const created: string[] = [];

/** Pasta temporária de verdade no disco (nada é de mentira). Use `afterEach(cleanTempDirs)` para apagar. */
export async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "news-monitor-test-"));
  created.push(directory);
  return directory;
}

export async function cleanTempDirs(): Promise<void> {
  await Promise.all(created.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
}

/** Todos os arquivos (pastas não contam) dentro da pasta, com caminhos relativos e "/", em ordem alfabética. */
export async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

/** Grava os arquivos iniciais da branch `data` na pasta do `store`. Devolve os caminhos criados, em ordem alfabética. */
export async function seedInitialData(store: FileStore): Promise<string[]> {
  const files = initialFiles(new Date());
  for (const file of files) {
    await store.writeText(file.path, file.content, "create");
  }
  return files.map((file) => file.path).sort();
}
