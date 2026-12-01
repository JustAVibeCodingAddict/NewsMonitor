/**
 * safe-fetch com um servidor HTTP local de verdade (127.0.0.1). O DNS é
 * simulado: "*.test" aponta para o servidor local, e a regra de bloqueio
 * libera só 127.0.0.1. Os testes de SSRF usam a regra de bloqueio real.
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FetchError } from "../../src/core/errors.js";
import { createSafeFetch, type Resolver } from "../../src/http/safe-fetch.js";
import { isBlockedAddress } from "../../src/http/url-guard.js";

const RSS = "<rss version=\"2.0\"><channel><title>t</title></channel></rss>";
const XML = ["application/rss+xml", "application/xml", "text/xml"];
let port = 0;
const seenUserAgents: string[] = [];

function route(req: IncomingMessage, res: ServerResponse): void {
  seenUserAgents.push(String(req.headers["user-agent"]));
  const send = (status: number, headers: Record<string, string | number>, body: string | Buffer = "") => {
    res.writeHead(status, headers);
    res.end(body);
  };
  switch (req.url) {
    case "/feed":
      if (req.headers["if-none-match"] === '"v1"') return send(304, { etag: '"v1"' });
      return send(200, { "content-type": "application/rss+xml; charset=UTF-8", etag: '"v1"', "last-modified": "Tue, 01 Dec 2026 00:00:00 GMT" }, RSS);
    case "/gzip":
      return send(200, { "content-type": "text/xml", "content-encoding": "gzip" }, gzipSync(RSS));
    case "/br":
      return send(200, { "content-type": "text/xml", "content-encoding": "br" }, brotliCompressSync(RSS));
    case "/bomb":
      // 2 MB de zeros comprimidos viram poucos KB: o limite vale DEPOIS da descompressão.
      return send(200, { "content-type": "text/xml", "content-encoding": "gzip" }, gzipSync(Buffer.alloc(2_000_000)));
    case "/big":
      return send(200, { "content-type": "text/xml", "content-length": 200_000 }, Buffer.alloc(200_000, 32));
    case "/zstd":
      return send(200, { "content-type": "text/xml", "content-encoding": "zstd" }, "x");
    case "/html":
      return send(200, { "content-type": "text/html" }, "<!DOCTYPE html>");
    case "/slow":
      setTimeout(() => send(200, { "content-type": "text/xml" }, RSS), 1500);
      return;
    case "/r1":
      return send(302, { location: "/feed" });
    case "/loop":
      return send(302, { location: "/loop" });
    case "/to-ip":
      return send(302, { location: "http://127.0.0.1/" });
    case "/to-private":
      return send(302, { location: `http://interno.test:${port}/feed` });
    case "/to-file":
      return send(302, { location: "file:///etc/passwd" });
    case "/429":
      return send(429, { "retry-after": "5" }, "devagar");
    case "/500":
      return send(500, {}, "erro");
    case "/404":
      return send(404, {}, "não achei");
    default:
      return send(404, {});
  }
}

const server = createServer(route);
const resolveTest: Resolver = async (host) =>
  host === "interno.test" ? [{ address: "10.0.0.5", family: 4 }] : [{ address: "127.0.0.1", family: 4 }];

function localFetch(resolve: Resolver = resolveTest) {
  return createSafeFetch({
    userAgent: "NewsMonitor/teste (+https://example.com)",
    timeoutMs: 800,
    maxBytes: 100_000,
    maxRedirects: 3,
    ports: [port],
    resolve,
    isBlocked: (ip) => ip !== "127.0.0.1" && isBlockedAddress(ip),
  });
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "ok";
  } catch (error) {
    if (!(error instanceof FetchError)) throw error;
    return error.code;
  }
}

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("safe-fetch com servidor local", () => {
  const url = (path: string) => `http://feed.test:${port}${path}`;

  it("baixa o feed, guarda os validadores e manda User-Agent identificável", async () => {
    const { fetch, close } = localFetch();
    const result = await fetch(url("/feed"), { accept: XML });
    await close();
    expect(result).toMatchObject({ status: 200, notModified: false, contentType: "application/rss+xml", charset: "utf-8", etag: '"v1"' });
    expect(result.body.toString()).toBe(RSS);
    expect(seenUserAgents).toContain("NewsMonitor/teste (+https://example.com)");
  });

  it("304 é sucesso sem corpo", async () => {
    const { fetch, close } = localFetch();
    const result = await fetch(url("/feed"), { accept: XML, etag: '"v1"' });
    await close();
    expect(result).toMatchObject({ status: 304, notModified: true });
    expect(result.body.length).toBe(0);
  });

  it("descomprime gzip e brotli", async () => {
    const { fetch, close } = localFetch();
    expect((await fetch(url("/gzip"), { accept: XML })).body.toString()).toBe(RSS);
    expect((await fetch(url("/br"), { accept: XML })).body.toString()).toBe(RSS);
    expect(await codeOf(fetch(url("/zstd"), { accept: XML }))).toBe("ERR_CONTENT_TYPE");
    await close();
  });

  it("limita o tamanho depois da descompressão e pelo Content-Length", async () => {
    const { fetch, close } = localFetch();
    expect(await codeOf(fetch(url("/bomb"), { accept: XML }))).toBe("ERR_TOO_LARGE");
    expect(await codeOf(fetch(url("/big"), { accept: XML }))).toBe("ERR_TOO_LARGE");
    await close();
  });

  it("recusa tipo de conteúdo fora da lista e esgota o tempo", async () => {
    const { fetch, close } = localFetch();
    expect(await codeOf(fetch(url("/html"), { accept: XML }))).toBe("ERR_CONTENT_TYPE");
    expect(await codeOf(fetch(url("/slow"), { accept: XML, timeoutMs: 300 }))).toBe("ERR_TIMEOUT");
    await close();
  });

  it("classifica 429 (com Retry-After), 5xx e 4xx", async () => {
    const { fetch, close } = localFetch();
    await expect(fetch(url("/429"), { accept: XML })).rejects.toMatchObject({ code: "ERR_HTTP_429", status: 429, retryAfterMs: 5000 });
    await expect(fetch(url("/500"), { accept: XML })).rejects.toMatchObject({ code: "ERR_HTTP_5XX", status: 500 });
    await expect(fetch(url("/404"), { accept: XML })).rejects.toMatchObject({ code: "ERR_HTTP_4XX", status: 404 });
    await close();
  });

  it("segue redirecionamento relativo e para nos limites", async () => {
    const { fetch, close } = localFetch();
    const result = await fetch(url("/r1"), { accept: XML });
    expect(result).toMatchObject({ status: 200, redirects: 1, url: url("/feed") });
    expect(await codeOf(fetch(url("/loop"), { accept: XML }))).toBe("ERR_REDIRECT");
    await close();
  });
});

describe("suíte SSRF", () => {
  const url = (path: string) => `http://feed.test:${port}${path}`;

  it.each([
    "http://127.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://2130706433/",
    "file:///etc/passwd",
    "ftp://example.com/arquivo",
    "http://usuario:senha@example.com/",
  ])("recusa %s antes de qualquer conexão", async (target) => {
    let resolved = 0;
    const { fetch, close } = createSafeFetch({ userAgent: "x/1 (+https://example.com)", timeoutMs: 500, maxBytes: 1000, maxRedirects: 3, resolve: async () => { resolved += 1; return [{ address: "93.184.216.34", family: 4 }]; } });
    expect(await codeOf(fetch(target, { accept: XML }))).toBe("ERR_URL_INVALID");
    expect(resolved).toBe(0);
    await close();
  });

  it.each([
    ["endereço privado", [{ address: "10.0.0.1", family: 4 }]],
    ["metadados da nuvem", [{ address: "169.254.169.254", family: 4 }]],
    ["IPv6 local", [{ address: "::1", family: 6 }]],
    ["IPv4 mapeado em IPv6", [{ address: "::ffff:127.0.0.1", family: 6 }]],
    ["um endereço bom e um interno", [{ address: "93.184.216.34", family: 4 }, { address: "192.168.0.10", family: 4 }]],
  ])("recusa nome que resolve para %s", async (_name, addresses) => {
    const { fetch, close } = createSafeFetch({ userAgent: "x/1 (+https://example.com)", timeoutMs: 500, maxBytes: 1000, maxRedirects: 3, resolve: async () => addresses });
    expect(await codeOf(fetch("https://site.example.com/feed", { accept: XML }))).toBe("ERR_BLOCKED_ADDRESS");
    await close();
  });

  it("recusa redirecionamento para IP literal, para arquivo e para nome que aponta para rede interna", async () => {
    const { fetch, close } = localFetch();
    expect(await codeOf(fetch(url("/to-ip"), { accept: XML }))).toBe("ERR_REDIRECT");
    expect(await codeOf(fetch(url("/to-file"), { accept: XML }))).toBe("ERR_REDIRECT");
    expect(await codeOf(fetch(url("/to-private"), { accept: XML }))).toBe("ERR_BLOCKED_ADDRESS");
    await close();
  });

  it("DNS rebinding: o endereço conferido é o mesmo usado na conexão (uma consulta só)", async () => {
    // A 1ª resposta do DNS é a liberada; qualquer consulta seguinte devolveria um endereço interno.
    let calls = 0;
    const rebinding: Resolver = async () => (++calls === 1 ? [{ address: "127.0.0.1", family: 4 }] : [{ address: "10.0.0.9", family: 4 }]);
    const { fetch, close } = localFetch(rebinding);
    const result = await fetch(url("/feed"), { accept: XML });
    await close();
    expect(result.status).toBe(200);
    expect(calls).toBe(1);
  });
});
