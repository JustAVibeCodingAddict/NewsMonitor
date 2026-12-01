import { describe, expect, it } from "vitest";
import type { Clock } from "../../src/core/clock.js";
import { FetchError } from "../../src/core/errors.js";
import { afterFailure, afterSuccess, isWaiting } from "../../src/http/circuit-breaker.js";
import { RateLimiter } from "../../src/http/rate-limiter.js";
import { DEFAULT_RETRY, backoffMs, isRetryable, withRetry } from "../../src/http/retry.js";
import { parseRetryAfter } from "../../src/http/safe-fetch.js";
import { checkUrl, isBlockedAddress } from "../../src/http/url-guard.js";

/** Relógio falso: `sleep` só avança o tempo. */
function fakeClock(start = 0): Clock & { slept: number[] } {
  let now = start;
  const slept: number[] = [];
  return {
    slept,
    now: () => now,
    sleep: async (ms) => {
      slept.push(ms);
      now += ms;
    },
  };
}

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (error) {
    return (error as FetchError).code;
  }
};

describe("checkUrl (SSRF)", () => {
  it("aceita http e https em sites normais", () => {
    expect(checkUrl("https://g1.globo.com/rss/g1/").hostname).toBe("g1.globo.com");
    expect(checkUrl("http://example.com:80/x").hostname).toBe("example.com");
    expect(checkUrl("https://example.com:443/x").hostname).toBe("example.com");
  });

  it.each([
    ["file:///etc/passwd"],
    ["ftp://example.com/x"],
    ["gopher://example.com/"],
    ["javascript:alert(1)"],
    ["http://user:senha@example.com/"],
    ["http://127.0.0.1/"],
    ["http://169.254.169.254/latest/meta-data/"],
    ["http://[::1]/"],
    ["http://2130706433/"],
    ["http://0x7f000001/"],
    ["http://0177.0.0.1/"],
    ["http://localhost/"],
    ["http://example.com:8080/"],
    ["https://example.com:22/"],
    [`https://example.com/${"a".repeat(2050)}`],
    ["não é url"],
  ])("recusa %s", (url) => {
    expect(codeOf(() => checkUrl(url))).toBe("ERR_URL_INVALID");
  });
});

describe("isBlockedAddress", () => {
  it.each([
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255",
    "192.168.0.1", "198.18.0.1", "224.0.0.1", "240.0.0.1", "255.255.255.255", "::", "::1",
    "fc00::1", "fd12::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::a00:1", "lixo",
  ])("bloqueia %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "151.101.1.69", "172.32.0.1", "2606:4700::1111", "2001:4860:4860::8888"])("libera %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });
});

describe("RateLimiter", () => {
  it("espera o intervalo mínimo entre pedidos ao mesmo host, mas não entre hosts diferentes", async () => {
    // Relógio parado: cada pedido mostra quanto precisou esperar a partir do mesmo instante.
    const slept: Record<string, number[]> = {};
    let current = "";
    const clock: Clock = { now: () => 1000, sleep: async (ms) => void (slept[current] ??= []).push(ms) };
    const limiter = new RateLimiter(clock, 4);
    const task = (host: string) => {
      current = host;
      return limiter.run(host, 2000, async () => undefined);
    };
    await Promise.all([task("a.com"), task("a.com"), task("b.com"), task("a.com")]);
    expect(slept["a.com"]).toEqual([2000, 4000]);
    expect(slept["b.com"]).toBeUndefined();
  });

  it("nunca passa da concorrência global", async () => {
    const limiter = new RateLimiter(fakeClock(), 2);
    let active = 0;
    let peak = 0;
    const releases: Array<() => void> = [];
    const task = (i: number) =>
      limiter.run(`h${i}.com`, 0, async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => releases.push(resolve));
        active -= 1;
      });
    const all = Promise.all([0, 1, 2, 3, 4].map(task));
    for (let i = 0; i < 5; i += 1) {
      await new Promise((r) => setImmediate(r));
      releases.shift()?.();
    }
    while (releases.length) {
      await new Promise((r) => setImmediate(r));
      releases.shift()?.();
    }
    await all;
    expect(peak).toBe(2);
  });
});

describe("retentativas", () => {
  const err = (code: FetchError["code"], extra: ConstructorParameters<typeof FetchError>[2] = {}) => new FetchError(code, "x", extra);

  it("sabe o que vale repetir", () => {
    expect(isRetryable(err("ERR_TIMEOUT"))).toBe(true);
    expect(isRetryable(err("ERR_HTTP_5XX", { status: 503 }))).toBe(true);
    expect(isRetryable(err("ERR_HTTP_429", { status: 429 }))).toBe(true);
    expect(isRetryable(err("ERR_HTTP_4XX", { status: 408 }))).toBe(true);
    expect(isRetryable(err("ERR_DNS", { transient: true }))).toBe(true);
    expect(isRetryable(err("ERR_DNS"))).toBe(false);
    expect(isRetryable(err("ERR_HTTP_4XX", { status: 404 }))).toBe(false);
    expect(isRetryable(err("ERR_BLOCKED_ADDRESS"))).toBe(false);
    expect(isRetryable(new Error("outro"))).toBe(false);
  });

  it("espera 1 s, 2 s, 4 s... até 30 s, com variação de 20%", () => {
    expect(backoffMs(1, DEFAULT_RETRY, () => 0.5)).toBe(1000);
    expect(backoffMs(2, DEFAULT_RETRY, () => 0.5)).toBe(2000);
    expect(backoffMs(10, DEFAULT_RETRY, () => 0.5)).toBe(30000);
    expect(backoffMs(1, DEFAULT_RETRY, () => 0)).toBe(800);
    expect(backoffMs(1, DEFAULT_RETRY, () => 1)).toBe(1200);
  });

  it("tenta no máximo 3 vezes e devolve o último erro", async () => {
    const clock = fakeClock();
    let calls = 0;
    await expect(withRetry(async () => { calls += 1; throw err("ERR_HTTP_5XX", { status: 500 }); }, clock, DEFAULT_RETRY, () => 0.5)).rejects.toMatchObject({ code: "ERR_HTTP_5XX" });
    expect(calls).toBe(3);
    expect(clock.slept).toEqual([1000, 2000]);
  });

  it("não repete 404 e respeita Retry-After até 120 s", async () => {
    let calls = 0;
    await expect(withRetry(async () => { calls += 1; throw err("ERR_HTTP_4XX", { status: 404 }); }, fakeClock())).rejects.toMatchObject({ status: 404 });
    expect(calls).toBe(1);

    const clock = fakeClock();
    let n = 0;
    expect(await withRetry(async () => { n += 1; if (n === 1) throw err("ERR_HTTP_429", { status: 429, retryAfterMs: 5000 }); return "ok"; }, clock)).toBe("ok");
    expect(clock.slept).toEqual([5000]);
  });

  it("Retry-After acima de 120 s: não espera, devolve o erro na hora", async () => {
    const clock = fakeClock();
    let calls = 0;
    await expect(withRetry(async () => { calls += 1; throw err("ERR_HTTP_429", { status: 429, retryAfterMs: 600000 }); }, clock)).rejects.toMatchObject({ retryAfterMs: 600000 });
    expect(calls).toBe(1);
    expect(clock.slept).toEqual([]);
  });

  it("lê Retry-After em segundos e em data HTTP", () => {
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(parseRetryAfter("30", now)).toBe(30000);
    expect(parseRetryAfter("Tue, 01 Dec 2026 00:01:00 GMT", now)).toBe(60000);
    expect(parseRetryAfter(null, now)).toBeNull();
    expect(parseRetryAfter("amanhã", now)).toBeNull();
  });
});

describe("disjuntor", () => {
  const settings = { failure_threshold: 5, base_backoff_minutes: 30, max_backoff_hours: 24 };
  const now = Date.parse("2026-12-01T00:00:00Z");

  it("abre depois de 5 falhas seguidas, dobra a espera e para em 24 h", () => {
    let state = null;
    for (let i = 0; i < 4; i += 1) state = afterFailure(state, now, settings);
    expect(state).toEqual({ consecutive_failures: 4, next_eligible_at: null });
    expect(isWaiting(state, now)).toBe(false);
    state = afterFailure(state, now, settings);
    expect(state.next_eligible_at).toBe("2026-12-01T00:30:00.000Z");
    expect(isWaiting(state, now)).toBe(true);
    expect(isWaiting(state, now + 31 * 60_000)).toBe(false);
    expect(afterFailure(state, now, settings).next_eligible_at).toBe("2026-12-01T01:00:00.000Z");
    expect(afterFailure({ consecutive_failures: 30, next_eligible_at: null }, now, settings).next_eligible_at).toBe("2026-12-02T00:00:00.000Z");
  });

  it("Retry-After longo adia mesmo antes do limite, e um sucesso zera tudo", () => {
    expect(afterFailure(null, now, settings, 10 * 60_000).next_eligible_at).toBe("2026-12-01T00:10:00.000Z");
    expect(afterSuccess()).toEqual({ consecutive_failures: 0, next_eligible_at: null });
  });
});
