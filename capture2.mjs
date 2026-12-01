// TEMPORÁRIO (rodada 2): GDELT com pausas longas e conexão paciente, e pedidos condicionais (304).
import { mkdir, writeFile } from "node:fs/promises";
import https from "node:https";

const UA = "NewsMonitor/0.2 (+https://github.com/JustAVibeCodingAddict/NewsMonitor; coleta pessoal)";
const OUT = "capture-out2";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await mkdir(`${OUT}/gdelt`, { recursive: true });
await mkdir(`${OUT}/cond`, { recursive: true });

// Pedido simples com node:https: tempo de conexão separado do tempo total.
function get(url, headers = {}, totalMs = 60_000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const out = { url, capturado_em: new Date().toISOString() };
    const req = https.get(url, { headers: { "user-agent": UA, "accept-encoding": "identity", ...headers }, agent: false }, (res) => {
      out.ms_ate_cabecalho = Date.now() - t0;
      const parts = [];
      res.on("data", (c) => parts.push(c));
      res.on("end", () => {
        const body = Buffer.concat(parts);
        resolve({ ...out, status: res.statusCode, bytes: body.length, ms: Date.now() - t0, headers: pick(res.headers), body });
      });
      res.on("error", (e) => resolve({ ...out, erro: String(e.code ?? e.message), ms: Date.now() - t0 }));
    });
    req.on("socket", (s) => s.on("connect", () => (out.ms_conexao = Date.now() - t0)));
    req.setTimeout(totalMs, () => req.destroy(Object.assign(new Error("timeout"), { code: "TIMEOUT" })));
    req.on("error", (e) => resolve({ ...out, erro: String(e.code ?? e.message), ms: Date.now() - t0 }));
  });
}
const pick = (h) => Object.fromEntries(["content-type", "content-length", "etag", "last-modified", "cache-control", "retry-after", "server"].filter((k) => h[k]).map((k) => [k, h[k]]));
const save = async (dir, id, r) => {
  const { body, ...meta } = r;
  await writeFile(`${OUT}/${dir}/${id}.meta.json`, JSON.stringify({ id, ...meta }, null, 2));
  if (body) await writeFile(`${OUT}/${dir}/${id}.body`, body.subarray(0, 300_000));
  return { id, status: r.status ?? r.erro, bytes: r.bytes ?? "", ms: r.ms, conexao: r.ms_conexao ?? "" };
};

const g = (q, extra) => `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=ArtList&format=json&sort=DateDesc${extra}`;
const gd = [
  ["g1-vazio", g("zzqqxxnaoexistezzqq", "&maxrecords=75&timespan=60min")],
  ["g2-curto", g("a", "&maxrecords=75&timespan=60min")],
  ["g3-pequeno", g("(brasil OR brazil) sourcelang:portuguese", "&maxrecords=5&timespan=15min")],
  ["g4-timespan-curto", g("(brasil OR brazil)", "&maxrecords=5&timespan=10min")],
  ["g5-maxrecords-alto", g("(brasil OR brazil)", "&maxrecords=500&timespan=15min")],
  ["g6-frase", g('"banco central"', "&maxrecords=5&timespan=60min")],
];
const rows = [];
for (const [id, url] of gd) {
  rows.push(await save("gdelt", id, await get(url)));
  await sleep(15_000);
}

// Pedido condicional: 1º pedido guarda os validadores; 2º pergunta se mudou.
const feeds = {
  g1: "https://g1.globo.com/rss/g1/",
  folha: "https://feeds.folha.uol.com.br/emcimadahora/rss091.xml",
  uol: "https://rss.uol.com.br/feed/noticias.xml",
  poder360: "https://www.poder360.com.br/feed/",
  guardian: "https://www.theguardian.com/world/rss",
  euronews: "https://www.euronews.com/rss",
  agenciabrasil: "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml",
  camara: "https://www.camara.leg.br/noticias/rss/ultimas-noticias",
  bcb: "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/noticias",
  nasa: "https://www.nasa.gov/feed/",
  senado: "https://www12.senado.leg.br/noticias/rss",
};
for (const [id, url] of Object.entries(feeds)) {
  const a = await get(url);
  const h = {};
  if (a.headers?.etag) h["if-none-match"] = a.headers.etag;
  if (a.headers?.["last-modified"]) h["if-modified-since"] = a.headers["last-modified"];
  await sleep(1500);
  const b = Object.keys(h).length ? await get(url, h) : { status: "sem-validador", ms: 0 };
  const { body, ...ma } = a;
  rows.push({ id: `cond-${id}`, primeiro: a.status ?? a.erro, validadores: Object.keys(h), segundo: b.status ?? b.erro, bytes2: b.bytes });
  await writeFile(`${OUT}/cond/${id}.json`, JSON.stringify({ id, url, primeiro: { ...ma }, enviado: h, segundo: { status: b.status, bytes: b.bytes, headers: b.headers, erro: b.erro } }, null, 2));
  await sleep(1500);
}
await writeFile(`${OUT}/summary.json`, JSON.stringify(rows, null, 2));
const md = rows.map((r) => "| " + Object.values(r).join(" | ") + " |").join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, md);
