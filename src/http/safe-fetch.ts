/**
 * Único caminho de rede da coleta (Fase 2, §6.1).
 *
 * - Só http/https nas portas 80 e 443, sem credenciais na URL nem IP literal.
 * - O DNS é resolvido aqui; TODOS os endereços são conferidos e a conexão usa
 *   exatamente o endereço conferido (sem segunda consulta: protege contra DNS rebinding).
 * - Redirecionamentos seguidos à mão (no máximo `maxRedirects`), cada salto
 *   conferido de novo; https → http é recusado.
 * - Tempo limite total e de cabeçalho; corpo limitado em bytes DEPOIS da
 *   descompressão (protege contra "bombas" de compressão).
 * - Content-Type conferido contra a lista de cada coletor; 304 é sucesso sem corpo.
 */

import { lookup as dnsLookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { Agent, request } from "undici";
import { FetchError, type FetchErrorCode } from "../core/errors.js";
import { DEFAULT_PORTS, checkUrl, isBlockedAddress } from "./url-guard.js";

export interface FetchRequest {
  /** Tipos de conteúdo aceitos (ex.: "application/rss+xml"). */
  accept: readonly string[];
  timeoutMs?: number;
  maxBytes?: number;
  etag?: string | null;
  lastModified?: string | null;
}

export interface FetchResult {
  status: number;
  /** URL final, depois dos redirecionamentos. */
  url: string;
  notModified: boolean;
  body: Buffer;
  contentType: string | null;
  charset: string | null;
  etag: string | null;
  lastModified: string | null;
  redirects: number;
}

export type SafeFetch = (url: string, req: FetchRequest) => Promise<FetchResult>;
export type Resolver = (hostname: string) => Promise<LookupAddress[]>;

export interface SafeFetchOptions {
  userAgent: string;
  timeoutMs: number;
  maxBytes: number;
  maxRedirects: number;
  /** Portas permitidas (os testes usam uma porta local). */
  ports?: readonly number[];
  /** Resolução de nomes (os testes simulam DNS). */
  resolve?: Resolver;
  /** Regra de endereços bloqueados (os testes liberam só o servidor local). */
  isBlocked?: (address: string) => boolean;
  now?: () => number;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

const defaultResolve: Resolver = async (hostname) => {
  try {
    return await dnsLookup(hostname, { all: true, verbatim: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new FetchError("ERR_DNS", `Nome não encontrado no DNS: ${hostname}`, { transient: code === "EAI_AGAIN", cause: error });
  }
};

/** Procura um FetchError na cadeia de causas (o undici embrulha os erros da conexão). */
function findFetchError(error: unknown): FetchError | null {
  for (let current = error, depth = 0; current && depth < 6; depth += 1) {
    if (current instanceof FetchError) return current;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

function toFetchError(error: unknown, host: string): FetchError {
  const known = findFetchError(error);
  if (known) return known;
  const code = String((error as { code?: unknown })?.code ?? (error as { name?: unknown })?.name ?? "");
  if (/TIMEOUT|Abort|TimeoutError/i.test(code)) {
    return new FetchError("ERR_TIMEOUT", `Tempo esgotado em ${host}`, { cause: error });
  }
  // Conexão recusada, interrompida etc.: sem resposta do servidor, tratado como tempo esgotado (vale tentar de novo).
  return new FetchError("ERR_TIMEOUT", `Sem resposta de ${host} (${code || "erro de conexão"})`, { cause: error });
}

/** Retry-After em milissegundos: aceita segundos ou uma data HTTP. */
export function parseRetryAfter(value: string | null, now: number): number | null {
  if (value === null || value.trim() === "") return null;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

/** Descarta o corpo sem deixar erro solto (destruir o corpo faz o undici emitir "aborted"). */
function discard(body: Readable): void {
  body.on("error", () => undefined);
  body.destroy();
}

function header(headers: Record<string, string | string[] | undefined>, name: string): string | null {
  const value = headers[name];
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

function decoder(encoding: string | null, host: string) {
  switch ((encoding ?? "identity").trim().toLowerCase()) {
    case "identity":
    case "":
      return null;
    case "gzip":
    case "x-gzip":
      return createGunzip();
    case "deflate":
      return createInflate();
    case "br":
      return createBrotliDecompress();
    default:
      throw new FetchError("ERR_CONTENT_TYPE", `Codificação de resposta não suportada em ${host}`);
  }
}

/** Lê o corpo contando os bytes já descomprimidos; para assim que passa do limite. */
async function readLimited(body: Readable, encoding: string | null, maxBytes: number, host: string): Promise<Buffer> {
  const unzip = decoder(encoding, host);
  const stream = unzip ? body.pipe(unzip) : body;
  if (unzip) body.on("error", (error) => unzip.destroy(error));
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of stream) {
      total += (chunk as Buffer).length;
      if (total > maxBytes) {
        throw new FetchError("ERR_TOO_LARGE", `Resposta de ${host} passou de ${maxBytes} bytes`);
      }
      chunks.push(chunk as Buffer);
    }
  } catch (error) {
    if (error instanceof FetchError) throw error;
    if (unzip && (error as { code?: string }).code?.startsWith("Z_")) {
      throw new FetchError("ERR_PARSE", `Resposta comprimida inválida de ${host}`, { cause: error });
    }
    throw toFetchError(error, host);
  } finally {
    discard(body);
    unzip?.destroy();
  }
  return Buffer.concat(chunks);
}

function statusError(status: number, host: string, retryAfterMs: number | null): FetchError {
  let code: FetchErrorCode = "ERR_HTTP_5XX";
  if (status === 429) code = "ERR_HTTP_429";
  else if (status >= 400 && status < 500) code = "ERR_HTTP_4XX";
  else if (status >= 300 && status < 400) code = "ERR_REDIRECT";
  return new FetchError(code, `HTTP ${status} em ${host}`, { status, retryAfterMs });
}

export function createSafeFetch(options: SafeFetchOptions): { fetch: SafeFetch; close: () => Promise<void> } {
  const ports = options.ports ?? DEFAULT_PORTS;
  const resolve = options.resolve ?? defaultResolve;
  const isBlocked = options.isBlocked ?? isBlockedAddress;
  const now = options.now ?? Date.now;

  // A conexão chama este lookup: o endereço devolvido aqui é o único usado.
  const lookup = (hostname: string, opts: { all?: boolean }, callback: (...args: unknown[]) => void) => {
    resolve(hostname)
      .then((addresses) => {
        if (addresses.length === 0) throw new FetchError("ERR_DNS", `Nome sem endereço no DNS: ${hostname}`);
        if (addresses.some((a) => isBlocked(a.address))) {
          throw new FetchError("ERR_BLOCKED_ADDRESS", `${hostname} aponta para um endereço interno ou reservado`);
        }
        if (opts.all) callback(null, addresses);
        else callback(null, addresses[0]!.address, addresses[0]!.family);
      })
      .catch((error: unknown) => callback(error));
  };

  const agent = new Agent({
    connect: { lookup: lookup as never, timeout: options.timeoutMs },
    headersTimeout: options.timeoutMs,
    bodyTimeout: options.timeoutMs,
  });

  const fetch: SafeFetch = async (rawUrl, req) => {
    const timeoutMs = req.timeoutMs ?? options.timeoutMs;
    const maxBytes = req.maxBytes ?? options.maxBytes;
    const signal = AbortSignal.timeout(timeoutMs);
    let url = checkUrl(rawUrl, ports);

    for (let redirects = 0; ; redirects += 1) {
      const host = url.hostname;
      const headers: Record<string, string> = {
        "user-agent": options.userAgent,
        accept: req.accept.join(", "),
        "accept-encoding": "gzip, deflate, br",
      };
      if (req.etag) headers["if-none-match"] = req.etag;
      if (req.lastModified) headers["if-modified-since"] = req.lastModified;

      let response;
      try {
        response = await request(url, { dispatcher: agent, method: "GET", headers, signal, headersTimeout: timeoutMs, bodyTimeout: timeoutMs });
      } catch (error) {
        throw toFetchError(error, host);
      }
      const { statusCode: status, headers: h, body } = response;

      if (REDIRECTS.has(status)) {
        discard(body);
        const location = header(h, "location");
        if (location === null) throw new FetchError("ERR_REDIRECT", `Redirecionamento sem destino em ${host}`, { status });
        if (redirects >= options.maxRedirects) throw new FetchError("ERR_REDIRECT", `Mais de ${options.maxRedirects} redirecionamentos a partir de ${host}`);
        let next: URL;
        try {
          next = checkUrl(new URL(location, url).toString(), ports);
        } catch (error) {
          throw error instanceof FetchError ? new FetchError("ERR_REDIRECT", `Redirecionamento recusado (${error.message})`) : error;
        }
        if (url.protocol === "https:" && next.protocol === "http:") {
          throw new FetchError("ERR_REDIRECT", `Redirecionamento de https para http recusado em ${host}`);
        }
        url = next;
        continue;
      }

      const etag = header(h, "etag");
      const lastModified = header(h, "last-modified");
      if (status === 304) {
        discard(body);
        return { status, url: url.toString(), notModified: true, body: Buffer.alloc(0), contentType: null, charset: null, etag, lastModified, redirects };
      }
      if (status < 200 || status > 299) {
        discard(body);
        throw statusError(status, host, parseRetryAfter(header(h, "retry-after"), now()));
      }

      const rawType = header(h, "content-type");
      const contentType = rawType?.split(";")[0]?.trim().toLowerCase() || null;
      if (contentType === null || !req.accept.includes(contentType)) {
        discard(body);
        throw new FetchError("ERR_CONTENT_TYPE", `Tipo de conteúdo não aceito de ${host}: ${contentType ?? "(nenhum)"}`, { status });
      }
      const declared = Number(header(h, "content-length"));
      if (Number.isFinite(declared) && declared > maxBytes && !header(h, "content-encoding")) {
        discard(body);
        throw new FetchError("ERR_TOO_LARGE", `Resposta de ${host} declara ${declared} bytes (máximo ${maxBytes})`, { status });
      }
      const charset = /charset=([^;]+)/i.exec(rawType ?? "")?.[1]?.trim().replace(/^"|"$/g, "").toLowerCase() ?? null;
      const buffer = await readLimited(body, header(h, "content-encoding"), maxBytes, host);
      return { status, url: url.toString(), notModified: false, body: buffer, contentType, charset, etag, lastModified, redirects };
    }
  };

  return { fetch, close: () => agent.close() };
}
