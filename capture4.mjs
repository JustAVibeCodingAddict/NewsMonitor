// TEMPORÁRIO (rodada 4): GDELT com as consultas EXATAS do projeto, tentando de novo quando vem 429.
// Pergunta: a consulta do projeto devolve artigos quando o GDELT aceita o pedido? Ou volta vazia?
// Guarda só um resumo (contagens e 3 títulos), nunca o corpo cru.
import { mkdir, writeFile } from "node:fs/promises";
import https from "node:https";

const UA = "NewsMonitor/0.3 (+https://github.com/JustAVibeCodingAddict/NewsMonitor; coleta pessoal)";
const OUT = "capture-out4";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const DEADLINE_MS = 24 * 60_000;
await mkdir(OUT, { recursive: true });

function get(url, totalMs = 45_000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const req = https.get(url, { headers: { "user-agent": UA, "accept-encoding": "identity" }, agent: false }, (res) => {
      const parts = [];
      res.on("data", (c) => parts.push(c));
      res.on("end", () => resolve({ status: res.statusCode, ms: Date.now() - t0, type: res.headers["content-type"] ?? null, body: Buffer.concat(parts) }));
      res.on("error", (e) => resolve({ erro: String(e.code ?? e.message), ms: Date.now() - t0 }));
    });
    req.setTimeout(totalMs, () => req.destroy(Object.assign(new Error("timeout"), { code: "TIMEOUT" })));
    req.on("error", (e) => resolve({ erro: String(e.code ?? e.message), ms: Date.now() - t0 }));
  });
}

const POL_PT = '(eleições OR congresso OR senado OR "câmara dos deputados" OR "supremo tribunal federal" OR presidente)';
const POL_PT_ASCII = '(eleicoes OR congresso OR senado OR "camara dos deputados" OR "supremo tribunal federal" OR presidente)';
const POL_EN = '(election OR parliament OR congress OR "supreme court" OR "prime minister" OR president)';
const url = (q, max, span) => `https://api.gdeltproject.org/api/v2/doc/doc?${new URLSearchParams({ query: q, mode: "ArtList", format: "json", sort: "DateDesc", maxrecords: String(max), timespan: span })}`;

// Codificação manual para o teste em Latin-1: mantém %XX que já estão escritos.
const raw = (q, max, span) => `https://api.gdeltproject.org/api/v2/doc/doc?query=${q.replace(/[^A-Za-z0-9_.~%-]/g, (c) => encodeURIComponent(c))}&mode=ArtList&format=json&sort=DateDesc&maxrecords=${max}&timespan=${span}`;
const variants = [
  ["w1-sem-acento-75", url(`${POL_PT_ASCII} sourcelang:portuguese`, 75, "360min")],
  ["w2-sem-palavra-acentuada-75", url('(congresso OR senado OR presidente OR "supremo tribunal federal") sourcelang:portuguese', 75, "360min")],
  ["w3-so-acentuadas-75", url('(eleições OR "câmara dos deputados") sourcelang:portuguese', 75, "360min")],
  ["w4-latin1-75", raw('(elei%E7%F5es OR congresso OR senado OR "c%E2mara dos deputados" OR "supremo tribunal federal" OR presidente) sourcelang:portuguese', 75, "360min")],
  ["w5-sem-aspas-75", url("(eleições OR congresso OR senado OR presidente) sourcelang:portuguese", 75, "360min")],
];

function resumo(body) {
  const text = body.toString("utf8").trim();
  if (text === "" || text === "{}") return { corpo: text === "" ? "vazio" : "{}", artigos: 0 };
  if (!text.startsWith("{")) return { corpo: "texto", texto: text.slice(0, 160) };
  try {
    const j = JSON.parse(text);
    const arts = Array.isArray(j.articles) ? j.articles : [];
    return { corpo: "json", chaves: Object.keys(j), artigos: arts.length, dominios: new Set(arts.map((a) => a.domain)).size, titulos: arts.slice(0, 3).map((a) => String(a.title).slice(0, 90)) };
  } catch {
    return { corpo: "json inválido", texto: text.slice(0, 160) };
  }
}

const results = [];
for (const [id, u] of variants) {
  const tentativas = [];
  let ok = null;
  for (let i = 1; i <= 5 && Date.now() - T0 < DEADLINE_MS; i += 1) {
    const r = await get(u);
    const base = { n: i, em: new Date().toISOString(), status: r.status ?? r.erro, ms: r.ms, tipo: r.type ?? null, bytes: r.body?.length ?? 0 };
    if (r.status === 200 && r.body) {
      const s = resumo(r.body);
      tentativas.push({ ...base, ...s });
      if (s.corpo === "json" || s.corpo === "{}" || s.corpo === "vazio") {
        ok = s;
        break;
      }
    } else {
      tentativas.push(base);
    }
    await sleep(40_000);
  }
  results.push({ id, url: u, aceito: ok !== null, resultado: ok, tentativas });
  await writeFile(`${OUT}/${id}.json`, JSON.stringify(results.at(-1), null, 2));
  await sleep(15_000);
}
await writeFile(`${OUT}/summary.json`, JSON.stringify(results.map(({ id, aceito, resultado, tentativas }) => ({ id, aceito, artigos: resultado?.artigos ?? null, corpo: resultado?.corpo ?? null, status_por_tentativa: tentativas.map((t) => t.status) })), null, 2));
const md = results.map((r) => `| ${r.id} | ${r.aceito ? "aceito" : "recusado"} | ${r.resultado?.artigos ?? "-"} | ${r.tentativas.map((t) => t.status).join(",")} |`).join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, md);
