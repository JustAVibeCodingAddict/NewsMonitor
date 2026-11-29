import { stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RunRepository } from "../../src/repositories/run.repository.js";
import { SettingsRepository } from "../../src/repositories/settings.repository.js";
import { SourceRepository } from "../../src/repositories/source.repository.js";
import { buildChecks, runChecks } from "../../src/services/health.service.js";
import { FileStore } from "../../src/storage/file-store.js";
import { settingPath } from "../../src/storage/layout.js";
import { cleanTempDirs, listFiles, makeTempDir, seedInitialData } from "./temp-dir.js";

afterEach(cleanTempDirs);

function health(store: FileStore) {
  return runChecks(
    buildChecks({
      store,
      runs: new RunRepository(store),
      sources: new SourceRepository(store),
      settings: new SettingsRepository(store),
    }),
  );
}

describe("verificação de saúde com o armazenamento de verdade", () => {
  it("com os dados iniciais, tudo está ok", async () => {
    const directory = await makeTempDir();
    const store = new FileStore(directory);
    const initial = await seedInitialData(store);

    expect(await health(store)).toEqual({
      status: "healthy",
      checks: { configuration: "ok", storage: "ok", runs: "ok", sources: "ok", settings: "ok", schema_version: "ok" },
      problems: {},
    });
    expect(await listFiles(directory)).toEqual(initial);
  });

  it("sem os dados iniciais, falta a versão do formato e o sistema fica unhealthy", async () => {
    const store = new FileStore(await makeTempDir());
    const report = await health(store);
    expect(report.status).toBe("unhealthy");
    expect(report.checks).toMatchObject({ storage: "ok", runs: "ok", sources: "ok", settings: "ok", schema_version: "failed" });
    expect(report.problems["schema_version"]).toMatch(/não foram inicializados.*docs\/operations\.md/);
  });

  it("versão do formato diferente da do código: unhealthy, com a explicação", async () => {
    const store = new FileStore(await makeTempDir());
    await seedInitialData(store);
    await new SettingsRepository(store).set("schema_version", 99, "versão de teste", new Date());

    const report = await health(store);
    expect(report.status).toBe("unhealthy");
    expect(report.checks["schema_version"]).toBe("failed");
    expect(report.problems["schema_version"]).toMatch(/\(99\).*diferente.*\(1\).*docs\/data-model\.md/);
  });

  it("arquivo da versão do formato corrompido: unhealthy, sem mostrar o conteúdo", async () => {
    const store = new FileStore(await makeTempDir());
    await seedInitialData(store);
    await store.writeText(settingPath("schema_version"), "{ isto não é json", "replace");

    const report = await health(store);
    expect(report.status).toBe("unhealthy");
    expect(report.problems["schema_version"]).toMatch(/^DATA_INVALID: .*não é um JSON válido/);
    expect(report.problems["schema_version"]).not.toContain("isto não é json");
  });

  it("pasta de dados que não existe: unhealthy, e a pasta não é criada", async () => {
    const missing = join(await makeTempDir(), "nao-existe");
    const report = await health(new FileStore(missing));

    expect(report.status).toBe("unhealthy");
    expect(report.checks).toEqual({
      configuration: "ok",
      storage: "failed",
      runs: "failed",
      sources: "failed",
      settings: "failed",
      schema_version: "failed",
    });
    expect(report.problems["storage"]).toMatch(/^STORAGE_ERROR: A pasta de dados \(DATA_DIR\) não pode ser acessada/);
    await expect(stat(missing)).rejects.toMatchObject({ code: "ENOENT" });
  });
});
