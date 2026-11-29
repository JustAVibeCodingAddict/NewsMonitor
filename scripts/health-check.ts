/** Verificação de saúde: `npm run health`. É o que o workflow diário do GitHub executa. */

import { config } from "dotenv";
import { runRoutine } from "../src/app.js";

config({ quiet: true });
process.exitCode = await runRoutine("health-check");
