/**
 * Teste de fumaça do armazenamento: `npm run storage:smoke`.
 * Em cada coleção, grava um registro de teste, lê de volta, confere e apaga.
 */

import { config } from "dotenv";
import { loadConfig } from "../src/config/env.js";
import { describeError } from "../src/core/errors.js";
import { RunRepository } from "../src/repositories/run.repository.js";
import { SettingsRepository } from "../src/repositories/settings.repository.js";
import { SourceRepository } from "../src/repositories/source.repository.js";
import { runStorageSmokeTest } from "../src/services/storage-smoke.service.js";
import { FileStore } from "../src/storage/file-store.js";

async function main(): Promise<number> {
  let dataDir: string;
  try {
    dataDir = loadConfig().dataDir;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }

  const store = new FileStore(dataDir);
  try {
    await store.ensureRoot();
  } catch (error) {
    console.error(describeError(error));
    return 1;
  }

  const result = await runStorageSmokeTest({
    store,
    runs: new RunRepository(store),
    sources: new SourceRepository(store),
    settings: new SettingsRepository(store),
  });

  let failed = false;
  for (const [collection, problem] of Object.entries(result)) {
    if (problem === null) {
      console.log(`ok      ${collection}`);
    } else {
      failed = true;
      console.error(`FALHOU  ${collection}: ${describeError(problem)}`);
    }
  }
  console.log(failed ? "Teste de fumaça do armazenamento: FALHOU" : `Teste de fumaça do armazenamento: ok (pasta de dados: ${store.root})`);
  return failed ? 1 : 0;
}

config({ quiet: true });
process.exitCode = await main();
