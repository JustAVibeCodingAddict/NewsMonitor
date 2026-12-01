/**
 * Atualiza o formato dos dados de uma pasta para a versão do código.
 *
 * Uso: npm run storage:migrate -- <pasta>
 *
 * Idempotente: se os dados já estão na versão atual, não muda nada.
 * Os workflows rodam este comando antes de usar a branch `data`.
 */

import { FileStore } from "../src/storage/file-store.js";
import { migrateData } from "../src/storage/migrations.js";

async function main(args: readonly string[]): Promise<number> {
  const [target] = args;
  if (target === undefined || args.length !== 1) {
    console.error("Uso: npm run storage:migrate -- <pasta>");
    return 2;
  }
  try {
    const done = await migrateData(new FileStore(target));
    console.log(done.length === 0 ? "Os dados já estão na versão atual. Nada a fazer." : done.join("\n"));
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
