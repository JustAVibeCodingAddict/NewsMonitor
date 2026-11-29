import { afterEach, describe, expect, it } from "vitest";
import { DataValidationError, StorageError } from "../../src/core/errors.js";
import { RunRepository } from "../../src/repositories/run.repository.js";
import { SettingsRepository } from "../../src/repositories/settings.repository.js";
import { SourceRepository } from "../../src/repositories/source.repository.js";
import { runStorageSmokeTest } from "../../src/services/storage-smoke.service.js";
import { FileStore } from "../../src/storage/file-store.js";
import { cleanTempDirs, listFiles, makeTempDir, seedInitialData } from "./temp-dir.js";

afterEach(cleanTempDirs);

function smoke(store: FileStore) {
  return runStorageSmokeTest({
    store,
    runs: new RunRepository(store),
    sources: new SourceRepository(store),
    settings: new SettingsRepository(store),
  });
}

describe("runStorageSmokeTest", () => {
  it("passa nas três coleções e não deixa nenhum registro de teste", async () => {
    const directory = await makeTempDir();
    expect(await smoke(new FileStore(directory))).toEqual({ runs: null, sources: null, settings: null });
    expect(await listFiles(directory)).toEqual([]);
  });

  it("não mexe nos arquivos que já existiam", async () => {
    const directory = await makeTempDir();
    const store = new FileStore(directory);
    const initial = await seedInitialData(store);
    expect(await smoke(store)).toEqual({ runs: null, sources: null, settings: null });
    expect(await listFiles(directory)).toEqual(initial);
  });

  it("duas rodadas seguidas não colidem", async () => {
    const store = new FileStore(await makeTempDir());
    expect(await smoke(store)).toEqual({ runs: null, sources: null, settings: null });
    expect(await smoke(store)).toEqual({ runs: null, sources: null, settings: null });
  });

  it("quando uma coleção falha, as outras continuam e o problema aparece só nela", async () => {
    const directory = await makeTempDir();
    const store = new FileStore(directory);
    // Um arquivo no lugar da pasta `runs` impede qualquer gravação de execução.
    await store.writeText("runs", "não sou uma pasta", "create");

    const result = await smoke(store);
    expect(result.runs).toBeInstanceOf(StorageError);
    expect(result.sources).toBeNull();
    expect(result.settings).toBeNull();
    expect(await listFiles(directory)).toEqual(["runs"]);
  });

  it("detecta quando o que é lido de volta não é igual ao que foi gravado", async () => {
    // Um armazenamento que altera os arquivos de configuração na leitura, como um disco defeituoso faria.
    class CorruptingStore extends FileStore {
      override async readText(path: string): Promise<string | null> {
        const text = await super.readText(path);
        return text !== null && path.startsWith("settings/") ? text.replace("Registro de teste", "Registro alterado") : text;
      }
    }
    const directory = await makeTempDir();
    const result = await smoke(new CorruptingStore(directory));
    expect(result.settings).toBeInstanceOf(DataValidationError);
    expect(result.runs).toBeNull();
    expect(result.sources).toBeNull();
    expect(await listFiles(directory)).toEqual([]);
  });
});
