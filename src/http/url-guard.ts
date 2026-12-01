/**
 * Proteção contra SSRF (Fase 2, §6.1): quais URLs e quais endereços IP a coleta
 * pode acessar. Toda URL é conferida antes do pedido e a cada redirecionamento,
 * e todo endereço resolvido pelo DNS é conferido antes da conexão.
 */

import { BlockList, isIP } from "node:net";
import { FetchError } from "../core/errors.js";

export const MAX_URL_LENGTH = 2048;
export const DEFAULT_PORTS: readonly number[] = [80, 443];

/** Redes que nunca são acessadas: internas, reservadas, de documentação e multicast. */
const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reservado (inclui 255.255.255.255)
] as const) {
  BLOCKED.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96], // NAT64 (pode apontar para IPv4 interno)
  ["100::", 64], // descarte
  ["2001:db8::", 32], // documentação
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8], // multicast
] as const) {
  BLOCKED.addSubnet(network, prefix, "ipv6");
}

/** true se o endereço IP é interno, reservado, multicast ou inválido. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  // IPv4 mapeado em IPv6 (::ffff:a.b.c.d): sempre recusado. Feito à mão porque o
  // BlockList do Node aplicaria a regra também aos endereços IPv4 comuns.
  if (family === 6 && /^(?:0{0,4}:){0,5}:?ffff:/i.test(address)) return true;
  return BLOCKED.check(address, family === 4 ? "ipv4" : "ipv6");
}

/**
 * Confere uma URL e devolve o objeto URL. Recusa: outro protocolo, usuário ou
 * senha, porta fora da lista, IP literal (em qualquer forma: o WHATWG URL já
 * converte decimal, octal e hexadecimal para a forma pontuada) e URL longa demais.
 */
export function checkUrl(raw: string, ports: readonly number[] = DEFAULT_PORTS): URL {
  const fail = (why: string): never => {
    throw new FetchError("ERR_URL_INVALID", `URL recusada: ${why}`);
  };
  if (typeof raw !== "string" || raw.length > MAX_URL_LENGTH) fail(`mais de ${MAX_URL_LENGTH} caracteres`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail("não é uma URL válida");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") fail(`protocolo ${url.protocol} não permitido`);
  if (url.username !== "" || url.password !== "") fail("tem usuário ou senha");
  const port = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);
  if (!ports.includes(port)) fail(`porta ${port} não permitida`);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0) fail("endereço IP no lugar do nome do site");
  if (!host.includes(".")) fail("nome de site sem domínio");
  return url;
}
