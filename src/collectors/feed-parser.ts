/**
 * Leitura de RSS 2.0, Atom 1.0 e RSS 1.0 (Fase 2, §7.4).
 *
 * Segurança: documento com <!DOCTYPE ou <!ENTITY é recusado ANTES da leitura
 * (evita bombas de entidades e leitura de arquivos); o XML é validado antes de
 * ser interpretado, então documento truncado ou malformado vira ERR_PARSE, e
 * nunca dado pela metade. Mídia e anexos são ignorados.
 */

import { XMLParser, XMLValidator } from "fast-xml-parser";
import { FetchError } from "../core/errors.js";

export interface FeedItem {
  title: string;
  link: string | null;
  date: string | null;
  updated: string | null;
  description: string | null;
  language: string | null;
  /** Google News: veículo de origem (<source url="...">nome</source>). */
  sourceName: string | null;
  sourceUrl: string | null;
}

export interface ParsedFeed {
  format: "rss2" | "atom" | "rss1";
  items: FeedItem[];
}

type Node = unknown;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: false,
  isArray: (name) => name === "item" || name === "entry" || name === "link",
});

/** Texto de um nó (o parser devolve texto puro, objeto com "#text" ou lista). */
function text(node: Node): string | null {
  if (Array.isArray(node)) return text(node[0]);
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (node && typeof node === "object" && "#text" in node) return text((node as Record<string, Node>)["#text"]);
  return null;
}

function attr(node: Node, name: string): string | null {
  return node && typeof node === "object" && !Array.isArray(node) ? text((node as Record<string, Node>)[`@_${name}`]) : null;
}

/** Decodifica os bytes: declaração XML, depois o charset do HTTP, depois UTF-8. */
export function decodeFeed(body: Buffer, httpCharset: string | null): string {
  const head = body.subarray(0, 300).toString("latin1");
  const declared = /<\?xml[^>]*encoding=["']([\w.:-]+)["']/i.exec(head)?.[1] ?? null;
  for (const label of [declared, httpCharset, "utf-8"]) {
    if (!label) continue;
    try {
      return new TextDecoder(label).decode(body).replace(/^﻿/, "");
    } catch {
      // rótulo desconhecido: tenta o próximo
    }
  }
  return body.toString("utf8");
}

function itemFromRss(node: Record<string, Node>, language: string | null): FeedItem {
  const guid = node["guid"];
  const guidIsLink = attr(guid, "isPermaLink") !== "false" && /^https?:\/\//i.test(text(guid) ?? "");
  const source = node["source"];
  return {
    title: text(node["title"]) ?? "",
    link: text(node["link"]) ?? (guidIsLink ? text(guid) : null),
    date: text(node["pubDate"]) ?? text(node["dc:date"]),
    updated: text(node["atom:updated"]),
    description: text(node["description"]),
    language: text(node["dc:language"]) ?? language,
    sourceName: source === undefined ? null : text(source),
    sourceUrl: source === undefined ? null : attr(source, "url"),
  };
}

function itemFromAtom(node: Record<string, Node>, language: string | null): FeedItem {
  const links = Array.isArray(node["link"]) ? (node["link"] as Node[]) : [];
  const alternate = links.find((l) => (attr(l, "rel") ?? "alternate") === "alternate") ?? links[0];
  return {
    title: text(node["title"]) ?? "",
    link: attr(alternate, "href") ?? text(alternate),
    date: text(node["published"]) ?? text(node["updated"]),
    updated: text(node["updated"]),
    description: text(node["summary"]) ?? text(node["content"]),
    language: attr(node, "xml:lang") ?? language,
    sourceName: null,
    sourceUrl: null,
  };
}

const asArray = (node: Node): Record<string, Node>[] =>
  (Array.isArray(node) ? node : node === undefined ? [] : [node]).filter((n): n is Record<string, Node> => !!n && typeof n === "object");

export function parseFeed(xml: string): ParsedFeed {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new FetchError("ERR_PARSE", "Documento com DOCTYPE ou ENTITY recusado");
  }
  const valid = XMLValidator.validate(xml);
  if (valid !== true) {
    throw new FetchError("ERR_PARSE", `XML malformado (linha ${valid.err.line})`);
  }
  const doc = parser.parse(xml) as Record<string, Node>;

  const rss = doc["rss"] as Record<string, Node> | undefined;
  if (rss && typeof rss === "object") {
    const channel = (asArray(rss["channel"])[0] ?? {}) as Record<string, Node>;
    const language = text(channel["language"]) ?? text(channel["dc:language"]);
    return { format: "rss2", items: asArray(channel["item"]).map((item) => itemFromRss(item, language)) };
  }
  const feed = doc["feed"] as Record<string, Node> | undefined;
  if (feed && typeof feed === "object") {
    const language = attr(feed, "xml:lang");
    return { format: "atom", items: asArray(feed["entry"]).map((entry) => itemFromAtom(entry, language)) };
  }
  const rdf = doc["rdf:RDF"] as Record<string, Node> | undefined;
  if (rdf && typeof rdf === "object") {
    const channel = (asArray(rdf["channel"])[0] ?? {}) as Record<string, Node>;
    const language = text(channel["dc:language"]);
    return { format: "rss1", items: asArray(rdf["item"]).map((item) => itemFromRss(item, language)) };
  }
  throw new FetchError("ERR_CONTENT_TYPE", "O documento não é RSS 2.0, Atom 1.0 nem RSS 1.0");
}
