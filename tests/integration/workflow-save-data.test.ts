/**
 * Confere os passos de shell do workflow reutilizável `save-data` (.github/workflows/save-data.yml) com o Git de verdade.
 * Os trechos são extraídos do próprio arquivo do workflow, então o teste quebra se alguém os alterar para pior.
 * O que só o GitHub faz (baixar a branch e o artefato, token de escrita) é validado numa execução real.
 */

import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanTempDirs, makeTempDir } from "./temp-dir.js";

afterEach(cleanTempDirs);

const GIT_IDENTITY = ["-c", "user.name=teste", "-c", "user.email=teste@example.com"];

function git(cwd: string, ...args: string[]): string {
  // maxBuffer alto: o patch do teste de "mais de 5 MB" é grande.
  const result = spawnSync("git", [...GIT_IDENTITY, ...args], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  expect(result.status, `git ${args.join(" ")}\n${result.stderr}`).toBe(0);
  return result.stdout;
}

/** O bloco `run` de um passo do workflow, tal como o GitHub o executaria. */
function stepScript(stepName: string): string {
  const lines = readFileSync(".github/workflows/save-data.yml", "utf8").split("\n");
  const start = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  const run = lines.findIndex((line, index) => index > start && line.trim() === "run: |");
  expect(start, `passo "${stepName}" não encontrado`).toBeGreaterThanOrEqual(0);
  const indent = (lines[run + 1] ?? "").search(/\S/);
  const body: string[] = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() !== "" && line.search(/\S/) < indent) {
      break;
    }
    body.push(line.slice(indent));
  }
  return body.join("\n");
}

/** O GitHub roda `bash -eo pipefail`. */
function runStep(script: string, cwd: string, env: Record<string, string>) {
  return spawnSync("bash", ["-eo", "pipefail", "-c", script], { cwd, env: { ...process.env, ...env }, encoding: "utf8" });
}

/** Um "GitHub" de mentira: repositório de verdade com a branch `data`, e uma cópia de trabalho dela. */
async function dataRepository(): Promise<{ remote: string; workdir: string; tmp: string; env: Record<string, string> }> {
  const base = await makeTempDir();
  const remote = join(base, "remote.git");
  const seed = join(base, "seed");
  mkdirSync(seed);
  spawnSync("git", ["init", "-q", "--bare", "-b", "data", remote]);
  git(seed, "init", "-q", "-b", "data");
  mkdirSync(join(seed, "settings"));
  writeFileSync(join(seed, "settings/schema_version.json"), "{}\n");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "inicial");
  git(seed, "push", "-q", `file://${remote}`, "data");

  const workdir = join(base, "workdir");
  git(base, "clone", "-q", "--depth", "1", "--branch", "data", `file://${remote}`, workdir);
  const tmp = join(base, "runner-temp");
  mkdirSync(join(tmp, "patch"), { recursive: true });
  return { remote, workdir, tmp, env: { RUNNER_TEMP: tmp, GITHUB_RUN_ID: "123456", GITHUB_EVENT_NAME: "workflow_dispatch", ROUTINE: "Health Check", MAX_PATCH_BYTES: "5242880" } };
}

/** Faz as alterações numa cópia e devolve o texto do patch, como o job `health` o produz. */
async function patchFor(change: (directory: string) => void, ...diffArgs: string[]): Promise<string> {
  const base = await makeTempDir();
  const directory = join(base, "copy");
  git(base, "init", "-q", "-b", "data", directory);
  mkdirSync(join(directory, "settings"));
  writeFileSync(join(directory, "settings/schema_version.json"), "{}\n");
  git(directory, "add", "-A");
  git(directory, "commit", "-q", "-m", "inicial");
  change(directory);
  git(directory, "add", "-A");
  return git(directory, "diff", "--cached", ...diffArgs);
}

function put(directory: string, path: string, content: string | Buffer = "{}\n"): void {
  mkdirSync(join(directory, path, ".."), { recursive: true });
  writeFileSync(join(directory, path), content);
}

describe("job save-data: conferência das alterações", () => {
  const check = (patch: string) =>
    dataRepository().then(({ workdir, tmp, env }) => {
      writeFileSync(join(tmp, "patch/data.patch"), patch);
      return runStep(stepScript("Conferir as alterações"), workdir, env);
    });

  it("aceita arquivos .json normais de todas as coleções (Fase 1 e Fase 2)", async () => {
    const patch = await patchFor((dir) => {
      put(dir, "runs/2026/11/29/aef8bb9e-5ae4-4a10-8325-0c246bba0a79.json");
      put(dir, "sources/ab/example.com.json");
      put(dir, "settings/pipeline.limits.json");
      put(dir, `articles/ab/ab${"0".repeat(62)}.json`);
      put(dir, "collector-runs/2026/12/01/aef8bb9e-5ae4-4a10-8325-0c246bba0a79.json");
      put(dir, "checkpoints/googleNews/query-pol-pt.json");
    });
    const result = await check(patch);
    expect(result.status, result.stderr).toBe(0);
  });

  it.each<[string, (dir: string) => void]>([
    ["um workflow em .github", (dir) => put(dir, ".github/workflows/evil.yml", "on: push\n")],
    ["arquivo fora das pastas permitidas", (dir) => put(dir, "README.md", "alterado\n")],
    ["arquivo que não é .json", (dir) => put(dir, "runs/2026/11/29/x.txt", "x")],
    ["pasta oculta", (dir) => put(dir, "runs/.oculta/x.json")],
    ["arquivo oculto", (dir) => put(dir, "runs/2026/11/29/.x.json")],
    ["nome com espaço", (dir) => put(dir, "runs/2026/11/29/a b.json")],
    ["nome com aspas", (dir) => put(dir, 'runs/2026/11/29/a"b.json')],
    ["nome com acento", (dir) => put(dir, "runs/2026/11/29/ação.json")],
    ["link simbólico", (dir) => (mkdirSync(join(dir, "runs/2026/11/29"), { recursive: true }), symlinkSync("/etc/passwd", join(dir, "runs/2026/11/29/link.json")))],
    ["arquivo executável", (dir) => (put(dir, "runs/2026/11/29/exe.json"), chmodSync(join(dir, "runs/2026/11/29/exe.json"), 0o755))],
    ["arquivo binário", (dir) => put(dir, "runs/2026/11/29/bin.json", Buffer.alloc(100))],
    ["mudança de permissão de um arquivo que já existia", (dir) => chmodSync(join(dir, "settings/schema_version.json"), 0o755)],
    ["renomeação", (dir) => (put(dir, "settings/outro.json", "{}\n"), writeFileSync(join(dir, "settings/schema_version.json"), "{}\n"), git(dir, "mv", "-f", "settings/schema_version.json", "settings/renomeado.json"))],
    ["mais de 5 MB", (dir) => put(dir, "runs/2026/11/29/grande.json", "x".repeat(5 * 1024 * 1024 + 1))],
    ["coleção que não existe", (dir) => put(dir, "outra/x.json")],
  ])("recusa %s", async (_nome, change) => {
    const result = await check(await patchFor(change));
    expect(result.status, "a conferência devia ter recusado").not.toBe(0);
    expect(result.stdout + result.stderr).toContain("::error title=Alterações recusadas::");
  });

  it("recusa um arquivo binário no formato completo (git diff --binary)", async () => {
    const patch = await patchFor((dir) => put(dir, "runs/2026/11/29/bin.json", Buffer.alloc(100)), "--binary");
    expect(patch).toContain("GIT binary patch");
    const result = await check(patch);
    expect(result.status, "a conferência devia ter recusado").not.toBe(0);
  });

  it("recusa um arquivo de alterações vazio", async () => {
    const result = await check("");
    expect(result.status).not.toBe(0);
  });
});

describe("job save-data: salvar na branch data", () => {
  // A espera entre tentativas (5, 10, 15... segundos) é trocada por zero para o teste não demorar.
  function saveScript(): string {
    const script = stepScript("Salvar na branch data");
    expect(script).toContain("sleep $((attempt * 5))");
    return script.replace("sleep $((attempt * 5))", "sleep 0");
  }

  async function withPatch() {
    const repo = await dataRepository();
    const patch = await patchFor((dir) => put(dir, "runs/2026/11/29/aef8bb9e-5ae4-4a10-8325-0c246bba0a79.json", '{"ok":true}\n'));
    writeFileSync(join(repo.tmp, "patch/data.patch"), patch);
    return repo;
  }

  const remoteLog = (remote: string) => git(remote, "log", "--format=%an <%ae> | %s", "data");

  it("grava um commit do bot na branch data", async () => {
    const { remote, workdir, env } = await withPatch();
    const result = runStep(saveScript(), workdir, env);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("tentativa 1");
    expect(remoteLog(remote).split("\n")[0]).toBe(
      "github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com> | Dados: execução 123456 do Health Check (workflow_dispatch)",
    );
    expect(git(remote, "show", "data:runs/2026/11/29/aef8bb9e-5ae4-4a10-8325-0c246bba0a79.json")).toBe('{"ok":true}\n');
  });

  it("se o primeiro envio for recusado (outro envio chegou antes), tenta de novo e consegue", async () => {
    const { remote, workdir, env } = await withPatch();
    // O repositório recusa só o primeiro envio.
    const hook = join(remote, "hooks/pre-receive");
    writeFileSync(hook, '#!/bin/sh\nc=$(cat "$GIT_DIR/count" 2>/dev/null || echo 0)\necho $((c+1)) > "$GIT_DIR/count"\n[ "$c" -ge 1 ] || exit 1\n');
    chmodSync(hook, 0o755);

    const result = runStep(saveScript(), workdir, env);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout + result.stderr).toContain("tentativa 1 de 5");
    expect(result.stdout).toContain("tentativa 2");
    expect(remoteLog(remote)).toContain("Dados: execução 123456");
  });

  it("se todos os envios forem recusados, falha depois de 5 tentativas e não mexe na branch", async () => {
    const { remote, workdir, env } = await withPatch();
    const hook = join(remote, "hooks/pre-receive");
    writeFileSync(hook, "#!/bin/sh\nexit 1\n");
    chmodSync(hook, 0o755);

    const result = runStep(saveScript(), workdir, env);
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toContain("depois de 5 tentativas");
    expect(remoteLog(remote).trim()).toBe("teste <teste@example.com> | inicial");
  });
});
