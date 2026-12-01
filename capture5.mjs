// TEMPORÁRIO (rodada 5): por que as consultas em português voltam vazias no GDELT?
// Cada trabalho do GitHub tenta as 5 variantes (começando por uma diferente) até o prazo.
// Só conta e mostra 3 títulos; nunca guarda o corpo cru. Escreve só no log.
import https from "node:https";

const UA = "NewsMonitor/0.3 (+https://github.com/JustAVibeCodingAddict/NewsMonitor; coleta pessoal)";
const JOB = Number(process.env.JOB_INDEX ?? 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const DEADLINE_MS = 22 * 60_000;
const PAUSE_MS = 30_000;
const TRIES_PER_TURN = 6;

function get(url, totalMs = 45_000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const req = https.get(url, { headers: { "user-agent": UA, "accept-encoding": "identity" }, agent: false }, (res) => {
      const parts = [];
      res.on("data", (c) => parts.push(c));
      res.on("end", () => resolve({ status: res.statusCode, ms: Date.now() - t0, headers: res.headers, body: Buffer.concat(parts) }));
      res.on("error", (e) => resolve({ erro: String(e.code ?? e.message), ms: Date.now() - t0 }));
    });
    req.setTimeout(totalMs, () => req.destroy(Object.assign(new Error("timeout"), { code: "TIMEOUT" })));
    req.on("error", (e) => resolve({ erro: String(e.code ?? e.message), ms: Date.now() - t0 }));
  });
}

const url = (q) => `https://api.gdeltproject.org/api/v2/doc/doc?${new URLSearchParams({ query: q, mode: "ArtList", format: "json", sort: "DateDesc", maxrecords: "75", timespan: "360min" })}`;
const ALL = [
  ["A-ascii-completa", '(eleicoes OR congresso OR senado OR "camara dos deputados" OR "supremo tribunal federal" OR presidente) sourcelang:portuguese'],
  ["B-ascii-3-termos", "(congresso OR senado OR presidente) sourcelang:portuguese"],
  ["C-um-termo-acentuado", "eleições sourcelang:portuguese"],
  ["D-um-termo-ascii", "presidente sourcelang:portuguese"],
  ["E-termos-em-ingles-fonte-pt", "(election OR congress OR senate OR president) sourcelang:portuguese"],
];
const order = ALL.map((_, i) => ALL[(i + JOB) % ALL.length]);

function resumo(body) {
  const text = body.toString("utf8").trim();
  if (text === "" || text === "{}") return { corpo: text === "" ? "vazio" : "{}", artigos: 0 };
  if (!text.startsWith("{")) return { corpo: "texto", texto: text.slice(0, 200) };
  try {
    const arts = JSON.parse(text).articles ?? [];
    const idiomas = {};
    for (const a of arts) idiomas[a.language] = (idiomas[a.language] ?? 0) + 1;
    return {
      corpo: "json",
      artigos: arts.length,
      dominios: new Set(arts.map((a) => a.domain)).size,
      idiomas,
      titulos_com_acento: arts.filter((a) => /[À-ÿ]/.test(a.title)).length,
      titulos: arts.slice(0, 3).map((a) => String(a.title).slice(0, 90)),
    };
  } catch {
    return { corpo: "json inválido", texto: text.slice(0, 200) };
  }
}

const log = (o) => console.log(JSON.stringify({ job: JOB, t: new Date().toISOString().slice(11, 19), ...o }));
const answered = new Map();
let shown429 = false;
let pass = 0;
while (answered.size < ALL.length && Date.now() - T0 < DEADLINE_MS) {
  pass += 1;
  for (const [id, q] of order) {
    if (answered.has(id)) continue;
    for (let i = 1; i <= TRIES_PER_TURN && Date.now() - T0 < DEADLINE_MS; i += 1) {
      const r = await get(url(q));
      const base = { variante: id, volta: pass, n: i, status: r.status ?? r.erro, ms: r.ms, bytes: r.body?.length ?? 0 };
      if (r.status === 429 && !shown429) {
        shown429 = true;
        const h = r.headers;
        log({ ...base, cabecalhos: { server: h.server, via: h.via, "retry-after": h["retry-after"], "content-type": h["content-type"], "x-cache": h["x-cache"], date: h.date }, corpo_429: r.body.toString("utf8").slice(0, 500) });
      } else if (r.status === 200) {
        const s = resumo(r.body);
        log({ ...base, ...s });
        if (s.corpo !== "texto" || !/limit requests/i.test(s.texto ?? "")) {
          answered.set(id, s);
          break;
        }
      } else {
        log(base);
      }
      await sleep(PAUSE_MS);
    }
  }
}
const md = ["| variante | resposta | artigos |", "| :-- | :-- | --: |", ...ALL.map(([id]) => `| ${id} | ${answered.has(id) ? answered.get(id).corpo : "sem resposta aceita"} | ${answered.get(id)?.artigos ?? "-"} |`)].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) (await import("node:fs")).appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
