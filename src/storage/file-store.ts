/**
 * Leitura e gravação dos arquivos de dados dentro de uma pasta raiz (DATA_DIR).
 *
 * Todo caminho é relativo à raiz e usa "/". Nada sai da raiz e a pasta .git
 * nunca é tocada. A gravação é atômica: o texto vai para um arquivo temporário e
 * só depois ocupa o lugar do definitivo, então ninguém lê um arquivo pela metade.
 *
 * shortcut: links simbólicos dentro de DATA_DIR não são verificados, porque quem
 * consegue gravar na branch `data` já controla os dados. Verificar com realpath
 * se um dia outra pessoa puder gravar lá.
 * shortcut: a criação exclusiva usa link físico (Linux, macOS e NTFS aceitam),
 * trocar por outra técnica se algum sistema de arquivos não aceitar.
 */

import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ZodType } from "zod";
import { DataValidationError, DuplicateRecordError, StorageError, describeIssues } from "../core/errors.js";
import { serializeRecord } from "./serialize.js";

const ERRNO_MESSAGES: Readonly<Record<string, string>> = {
  ENOENT: "não encontrado",
  EACCES: "sem permissão",
  EPERM: "sem permissão",
  ENOSPC: "sem espaço em disco",
  EROFS: "disco somente leitura",
  ENOTDIR: "um trecho do caminho é um arquivo, não uma pasta",
  EEXIST: "já existe um arquivo no lugar de uma pasta",
};

function errnoOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code;
}

/** Erro de leitura ou gravação com mensagem em português. O erro técnico fica em `cause`. */
function storageError(action: string, path: string, error: unknown): StorageError {
  const code = errnoOf(error) ?? "desconhecido";
  return new StorageError(`Não foi possível ${action} "${path}": ${ERRNO_MESSAGES[code] ?? `erro ${code}`}`, { cause: error });
}

/** Caminhos aceitos: relativos, com "/", sem ".", ".." nem partes vazias e fora da pasta .git. */
function checkRelativePath(path: string): void {
  const parts = path.split("/");
  const invalid =
    path === "" ||
    isAbsolute(path) ||
    path.includes("\\") ||
    path.includes("\0") ||
    parts.some((part) => part === "" || part === "." || part === "..") ||
    parts[0] === ".git";
  if (invalid) {
    throw new StorageError(`Caminho de dados inválido: ${JSON.stringify(path.slice(0, 80))}`);
  }
}

export type WriteMode = "create" | "replace";

export class FileStore {
  readonly root: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
  }

  /** Confere que a pasta de dados existe e é uma pasta. Não cria nada. */
  async ensureRoot(): Promise<void> {
    const info = await stat(this.root).catch((error: unknown) => {
      throw new StorageError(
        `A pasta de dados (DATA_DIR) não pode ser acessada: ${ERRNO_MESSAGES[errnoOf(error) ?? ""] ?? "erro desconhecido"}`,
        { cause: error },
      );
    });
    if (!info.isDirectory()) {
      throw new StorageError("A pasta de dados (DATA_DIR) não é uma pasta");
    }
  }

  async exists(path: string): Promise<boolean> {
    try {
      await stat(this.absolute(path));
      return true;
    } catch (error) {
      if (errnoOf(error) === "ENOENT") {
        return false;
      }
      throw storageError("verificar", path, error);
    }
  }

  /** Texto do arquivo, ou `null` se ele não existe. */
  async readText(path: string): Promise<string | null> {
    try {
      return await readFile(this.absolute(path), "utf8");
    } catch (error) {
      if (errnoOf(error) === "ENOENT") {
        return null;
      }
      throw storageError("ler", path, error);
    }
  }

  /**
   * Grava o texto. Em "create", falha com DuplicateRecordError se o arquivo já existe.
   * Em "replace", troca o arquivo inteiro de uma vez.
   */
  async writeText(path: string, text: string, mode: WriteMode): Promise<void> {
    const target = this.absolute(path);
    const temporary = join(dirname(target), `.tmp-${process.pid}-${randomUUID()}`);
    // A pasta raiz nunca é criada aqui: se ela não existe, algo está errado (por exemplo, a branch `data` não foi baixada).
    await this.ensureRoot();
    try {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(temporary, text, { encoding: "utf8", flag: "wx" });
      if (mode === "create") {
        await link(temporary, target).catch((error: unknown) => {
          // O link falha com EEXIST se o arquivo já existe: é o que impede dois registros com a mesma chave.
          throw errnoOf(error) === "EEXIST" ? new DuplicateRecordError(`Já existe um registro em "${path}"`) : error;
        });
      } else {
        await rename(temporary, target);
      }
    } catch (error) {
      throw error instanceof DuplicateRecordError ? error : storageError("gravar", path, error);
    } finally {
      // Uma falha ao limpar não pode esconder o erro de verdade. Sobras .tmp-* são removidas pelo workflow.
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  }

  /**
   * Todos os arquivos .json dentro de uma pasta (e subpastas), com caminhos
   * relativos à raiz e "/", em ordem alfabética. Pasta que não existe = lista vazia.
   */
  async listJson(directory: string): Promise<string[]> {
    const base = this.absolute(directory);
    try {
      const entries = await readdir(base, { recursive: true, withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(".json") && !entry.name.startsWith("."))
        .map((entry) => relative(this.root, join(entry.parentPath, entry.name)).split(sep).join("/"))
        .sort();
    } catch (error) {
      if (errnoOf(error) === "ENOENT") {
        return [];
      }
      throw storageError("listar", directory, error);
    }
  }

  /** Apaga o arquivo. Devolve `false` se ele não existia. */
  async delete(path: string): Promise<boolean> {
    try {
      await unlink(this.absolute(path));
      return true;
    } catch (error) {
      if (errnoOf(error) === "ENOENT") {
        return false;
      }
      throw storageError("apagar", path, error);
    }
  }

  /** Lê um registro JSON e confere o formato. Devolve `null` se o arquivo não existe. */
  async readRecord<T>(path: string, schema: ZodType<T>): Promise<T | null> {
    const text = await this.readText(path);
    if (text === null) {
      return null;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new DataValidationError(`O arquivo "${path}" não é um JSON válido`);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new DataValidationError(`O arquivo "${path}" não segue o formato esperado: ${describeIssues(parsed.error)}`);
    }
    return parsed.data;
  }

  /** Confere o formato do registro (inclusive segredos e tamanho) e só então grava. Devolve o registro gravado. */
  async writeRecord<T>(path: string, schema: ZodType<T>, record: unknown, mode: WriteMode): Promise<T> {
    const parsed = schema.safeParse(record);
    if (!parsed.success) {
      throw new DataValidationError(`Registro inválido para "${path}": ${describeIssues(parsed.error)}`);
    }
    await this.writeText(path, serializeRecord(parsed.data), mode);
    return parsed.data;
  }

  private absolute(path: string): string {
    checkRelativePath(path);
    return join(this.root, ...path.split("/"));
  }
}
