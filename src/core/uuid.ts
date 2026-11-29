import { createHash } from "node:crypto";

/**
 * Identificador fixo do News Monitor, usado para calcular ids a partir de nomes (UUID v5).
 * Nunca mude este valor: todos os ids já calculados mudariam.
 */
export const RUN_ID_NAMESPACE = "755f7fcb-4d7b-4aa8-b6c3-14e33fc0552f";

/** UUID versão 5 (RFC 9562): o mesmo nome e o mesmo namespace sempre geram o mesmo UUID. */
export function uuidV5(name: string, namespace: string): string {
  const hash = createHash("sha1")
    .update(Buffer.from(namespace.replaceAll("-", ""), "hex"))
    .update(name, "utf8")
    .digest();
  hash.writeUInt8((hash.readUInt8(6) & 0x0f) | 0x50, 6); // versão 5
  hash.writeUInt8((hash.readUInt8(8) & 0x3f) | 0x80, 8); // variante RFC
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Id de uma execução que veio de fora (por exemplo, do GitHub Actions): a mesma execução externa gera sempre o mesmo id. */
export function runIdFromExternal(externalRunId: string): string {
  return uuidV5(externalRunId, RUN_ID_NAMESPACE);
}
