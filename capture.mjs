// TEMPORÁRIO. Baixa respostas reais e grava em capture-out/. Sem dependências.
import { mkdir, writeFile } from "node:fs/promises";

const UA = "NewsMonitor/0.2 (+https://github.com/JustAVibeCodingAddict/NewsMonitor; coleta pessoal)";
const OUT = "capture-out";
const MAX = 400_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const feeds = [
  // [id, url, grupo]
  ["g1", "https://g1.globo.com/rss/g1/", "pt"],
  ["folha", "https://feeds.folha.uol.com.br/emcimadahora/rss091.xml", "pt"],
  ["uol", "https://rss.uol.com.br/feed/noticias.xml", "pt"],
  ["bbc-pt", "https://feeds.bbci.co.uk/portuguese/rss.xml", "pt"],
  ["cnn-brasil-admin", "https://admin.cnnbrasil.com.br/feed/", "pt"],
  ["cnn-brasil-www", "https://www.cnnbrasil.com.br/feed/", "pt"],
  ["estadao", "https://www.estadao.com.br/rss/", "pt-reserva"],
  ["r7", "https://noticias.r7.com/feed.xml", "pt-reserva"],
  ["oglobo", "https://oglobo.globo.com/rss.xml", "pt-reserva"],
  ["poder360", "https://www.poder360.com.br/feed/", "pt-reserva"],
  ["cartacapital", "https://www.cartacapital.com.br/feed/", "pt-reserva"],
  ["sbtnews", "https://sbtnews.sbt.com.br/feed", "pt-reserva"],
  ["bbc-news", "https://feeds.bbci.co.uk/news/rss.xml", "en"],
  ["guardian", "https://www.theguardian.com/world/rss", "en"],
  ["aljazeera", "https://www.aljazeera.com/xml/rss/all.xml", "en"],
  ["npr", "https://feeds.npr.org/1001/rss.xml", "en"],
  ["dw-en", "https://rss.dw.com/xml/rss-en-all", "en"],
  ["france24", "https://www.france24.com/en/rss", "en-reserva"],
  ["euronews", "https://www.euronews.com/rss", "en-reserva"],
  ["sky", "https://feeds.skynews.com/feeds/rss/home.xml", "en-reserva"],
  ["pbs", "https://www.pbs.org/newshour/feeds/rss/headlines", "en-reserva"],
  ["cbs", "https://www.cbsnews.com/latest/rss/main", "en-reserva"],
  ["nbc", "https://feeds.nbcnews.com/nbcnews/public/news", "en-reserva"],
  ["agenciabrasil", "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml", "oficial"],
  ["onu-pt", "https://news.un.org/feed/subscribe/pt/news/all/rss.xml", "oficial"],
  ["onu-en", "https://news.un.org/feed/subscribe/en/news/all/rss.xml", "oficial"],
  ["oms", "https://www.who.int/rss-feeds/news-english.xml", "oficial"],
  ["nasa", "https://www.nasa.gov/feed/", "oficial-reserva"],
  ["camara-chute1", "https://www.camara.leg.br/noticias/rss/ultimas-noticias", "oficial-chute"],
  ["camara-chute2", "https://www.camara.leg.br/noticias/rss/dinamico/ULTIMAS", "oficial-chute"],
  ["senado-chute1", "https://www12.senado.leg.br/noticias/rss", "oficial-chute"],
  ["senado-chute2", "https://www12.senado.leg.br/noticias/feed", "oficial-chute"],
  ["bcb-chute1", "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/noticias", "oficial-chute"],
  ["ibge-chute1", "https://agenciadenoticias.ibge.gov.br/agencia-rss.xml", "oficial-chute"],
];
// Páginas para procurar o endereço do feed (<link rel="alternate">).
const discover = [
  ["camara", "https://www.camara.leg.br/noticias/rss"],
  ["camara-home", "https://www.camara.leg.br/noticias/"],
  ["senado", "https://www12.senado.leg.br/noticias"],
  ["senado-rss", "https://www12.senado.leg.br/noticias/rss-1"],
  ["bcb", "https://www.bcb.gov.br/"],
  ["ibge", "https://agenciadenoticias.ibge.gov.br/"],
  ["oms", "https://www.who.int/rss-feeds"],
];
const gdelt = (q, extra = "") =>
  `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=ArtList&format=json&sort=DateDesc${extra}`;
const gnews = (q, hl, gl, ceid) =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${hl}&gl=${gl}&ceid=${encodeURIComponent(ceid)}`;
const services = [
  ["gdelt-1-brasil", gdelt("(brasil OR brazil)", "&maxrecords=75&timespan=60min"), 6500],
  ["gdelt-2-rapido", gdelt("(brasil OR brazil)", "&maxrecords=75&timespan=60min"), 0], // sem pausa: ver o aviso de limite
  ["gdelt-3-vazio", gdelt("zzqqxxnaoexistezzqq", "&maxrecords=75&timespan=60min"), 6500],
  ["gdelt-4-curto", gdelt("a", "&maxrecords=75&timespan=60min"), 6500],
  ["gdelt-5-pt-br", gdelt("sourcelang:portuguese sourcecountry:brazil", "&maxrecords=250&timespan=120min"), 6500],
  ["gnews-1-pt", gnews("brasil when:1h", "pt-BR", "BR", "BR:pt-419"), 3500],
  ["gnews-2-en", gnews("economy when:6h", "en-US", "US", "US:en"), 3500],
  ["gnews-3-vazio", gnews("zzqqxxnaoexistezzqq when:1h", "en-US", "US", "US:en"), 3500],
];

const HDR = ["content-type", "content-length", "content-encoding", "etag", "last-modified", "cache-control", "retry-after", "server", "x-ratelimit-remaining", "x-ratelimit-limit", "location"];

async function grab(id, url, dir, accept) {
  const t0 = Date.now();
  const meta = { id, url, capturado_em: new Date().toISOString() };
  try {
    const res = await fetch(url, {
      headers: { "user-agent": UA, accept },
      redirect: "follow",
      signal: AbortSignal.timeout(30_000),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    Object.assign(meta, {
      status: res.status,
      url_final: res.url,
      redirecionou: res.redirected,
      bytes: buf.length,
      truncado: buf.length > MAX,
      ms: Date.now() - t0,
      headers: Object.fromEntries(HDR.filter((h) => res.headers.has(h)).map((h) => [h, res.headers.get(h)])),
    });
    await writeFile(`${OUT}/${dir}/${id}.body`, buf.subarray(0, MAX));
  } catch (e) {
    Object.assign(meta, { erro: String(e?.cause?.code ?? e?.name ?? e), ms: Date.now() - t0 });
  }
  await writeFile(`${OUT}/${dir}/${id}.meta.json`, JSON.stringify(meta, null, 2));
  return meta;
}

const ACCEPT_FEED = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5";
const rows = [];
for (const d of ["feeds", "robots", "discover", "services"]) await mkdir(`${OUT}/${d}`, { recursive: true });

for (const [id, url, grupo] of feeds) {
  const m = await grab(id, url, "feeds", ACCEPT_FEED);
  rows.push({ tipo: "feed", grupo, ...m });
  await sleep(1500);
}
const hosts = [...new Set([...feeds, ...discover].map(([, u]) => new URL(u).host))];
for (const h of hosts) {
  rows.push({ tipo: "robots", ...(await grab(h, `https://${h}/robots.txt`, "robots", "text/plain")) });
  await sleep(500);
}
for (const [id, url] of discover) {
  rows.push({ tipo: "discover", ...(await grab(id, url, "discover", "text/html")) });
  await sleep(1500);
}
for (const [id, url, pausa] of services) {
  rows.push({ tipo: "service", ...(await grab(id, url, "services", "application/json, application/rss+xml, */*")) });
  await sleep(pausa);
}
await writeFile(`${OUT}/summary.json`, JSON.stringify(rows.map(({ headers, ...r }) => r), null, 2));
const linhas = rows.map((r) => `| ${r.tipo} | ${r.id} | ${r.status ?? r.erro} | ${r.bytes ?? ""} | ${r.headers?.["content-type"] ?? ""} |`);
const md = ["| tipo | id | status | bytes | content-type |", "|---|---|---|---|---|", ...linhas].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, md);
