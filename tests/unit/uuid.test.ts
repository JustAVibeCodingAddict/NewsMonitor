import { describe, expect, it } from "vitest";
import { RUN_ID_NAMESPACE, runIdFromExternal, uuidV5 } from "../../src/core/uuid.js";
import { UUID_REGEX } from "../../src/storage/layout.js";

const NAMESPACE_DNS = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

describe("uuidV5", () => {
  it("bate com o exemplo conhecido (python.org no namespace DNS)", () => {
    expect(uuidV5("python.org", NAMESPACE_DNS)).toBe("886313e1-3b8a-5372-9b90-0c9aee199e5d");
  });

  it("o mesmo nome dá sempre o mesmo UUID, e nomes diferentes dão UUIDs diferentes", () => {
    expect(uuidV5("a", NAMESPACE_DNS)).toBe(uuidV5("a", NAMESPACE_DNS));
    expect(uuidV5("a", NAMESPACE_DNS)).not.toBe(uuidV5("b", NAMESPACE_DNS));
  });
});

describe("runIdFromExternal", () => {
  it("gera um UUID válido para o formato dos dados", () => {
    expect(runIdFromExternal("github-actions:123456789:1")).toMatch(UUID_REGEX);
  });

  it("cada tentativa de uma execução externa tem o seu id", () => {
    expect(runIdFromExternal("github-actions:123456789:1")).not.toBe(runIdFromExternal("github-actions:123456789:2"));
  });

  it("não muda nunca: mudar o namespace trocaria todos os ids já gravados", () => {
    expect(RUN_ID_NAMESPACE).toBe("755f7fcb-4d7b-4aa8-b6c3-14e33fc0552f");
    expect(runIdFromExternal("github-actions:123456789:1")).toBe(uuidV5("github-actions:123456789:1", RUN_ID_NAMESPACE));
  });
});
