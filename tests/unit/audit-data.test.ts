import { describe, expect, it } from "vitest";
import { findOverlaps, gapsMinutes, summarize } from "../../scripts/audit-data.js";

const span = (id: string, start: string, end: string | null) => ({ id, started_at: start, finished_at: end });

describe("summarize", () => {
  it("lista vazia não tem resumo", () => {
    expect(summarize([])).toBeNull();
  });

  it("mediana de quantidade ímpar e par, e percentil 90 pelo posto mais próximo", () => {
    expect(summarize([5])).toEqual({ n: 1, min: 5, median: 5, p90: 5, max: 5 });
    expect(summarize([30, 10, 20])).toEqual({ n: 3, min: 10, median: 20, p90: 30, max: 30 });
    expect(summarize([4, 1, 3, 2])).toEqual({ n: 4, min: 1, median: 2.5, p90: 4, max: 4 });
    // 10 valores: o percentil 90 é o 9º
    expect(summarize([1, 2, 3, 4, 5, 6, 7, 8, 9, 100])?.p90).toBe(9);
  });
});

describe("findOverlaps", () => {
  it("execuções uma depois da outra, mesmo encostando, não se sobrepõem", () => {
    const runs = [span("a", "2026-12-01T10:00:00Z", "2026-12-01T10:02:00Z"), span("b", "2026-12-01T10:02:00Z", "2026-12-01T10:04:00Z")];
    expect(findOverlaps(runs)).toEqual([]);
  });

  it("acha a sobreposição, mesmo fora de ordem e com uma execução longa cobrindo duas curtas", () => {
    const runs = [
      span("curta2", "2026-12-01T10:30:00Z", "2026-12-01T10:31:00Z"),
      span("longa", "2026-12-01T10:00:00Z", "2026-12-01T11:00:00Z"),
      span("curta1", "2026-12-01T10:10:00Z", "2026-12-01T10:11:00Z"),
    ];
    expect(findOverlaps(runs)).toEqual([
      ["longa", "curta1"],
      ["longa", "curta2"],
    ]);
  });

  it("execução sem fim registrado ainda está rodando", () => {
    expect(findOverlaps([span("a", "2026-12-01T10:00:00Z", null), span("b", "2026-12-02T10:00:00Z", "2026-12-02T10:01:00Z")])).toEqual([["a", "b"]]);
  });
});

describe("gapsMinutes", () => {
  it("minutos entre inícios consecutivos, em qualquer ordem", () => {
    expect(gapsMinutes(["2026-12-01T12:22:00Z", "2026-12-01T10:22:30Z", "2026-12-01T13:00:00Z"])).toEqual([120, 38]);
    expect(gapsMinutes(["2026-12-01T10:00:00Z"])).toEqual([]);
  });
});
