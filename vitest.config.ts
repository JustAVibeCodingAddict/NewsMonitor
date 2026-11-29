import { defineConfig } from "vitest/config";

// Os testes unitários (tests/unit) e os de integração (tests/integration) rodam
// separados: `npm test` e `npm run test:integration`.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
