import { createHash } from "node:crypto";

export const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** SHA-256 da URL canônica: é a chave do artigo. */
export const urlHash = (canonicalUrl: string): string => sha256(canonicalUrl);

/** SHA-256 de `title_normalized` + quebra de linha + trecho normalizado (vazio se não houver). */
export const contentHash = (titleNormalized: string, excerptNormalized: string | null): string =>
  sha256(`${titleNormalized}\n${excerptNormalized ?? ""}`);
