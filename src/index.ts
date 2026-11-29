import { config } from "dotenv";
import { runRoutine } from "./app.js";

// Fase 1: a aplicação só confere que está tudo pronto para as próximas fases
// (configuração, armazenamento e registro de execuções). Os coletores chegam na Fase 2.
config({ quiet: true });
process.exitCode = await runRoutine("app-startup");
