import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Cada camada só usa as camadas que aparecem antes dela (docs/architecture.md, seção 3).
const LAYERS = ["core", "config", "storage", "repositories", "services"] as const;

describe("camadas do código", () => {
  for (const [index, layer] of LAYERS.entries()) {
    it(`${layer} só usa ${index === 0 ? "ela mesma" : `as camadas acima dela (${LAYERS.slice(0, index).join(", ")})`}`, () => {
      const allowed: readonly string[] = LAYERS.slice(0, index + 1);
      const files = readdirSync(`src/${layer}`).filter((file) => file.endsWith(".ts"));
      expect(files.length, `a pasta src/${layer} está vazia`).toBeGreaterThan(0);
      for (const file of files) {
        const text = readFileSync(`src/${layer}/${file}`, "utf8");
        for (const match of text.matchAll(/from "\.\.\/([a-z-]+)\//g)) {
          expect(allowed, `src/${layer}/${file} usa a camada "${match[1]}"`).toContain(match[1]);
        }
      }
    });
  }
});
