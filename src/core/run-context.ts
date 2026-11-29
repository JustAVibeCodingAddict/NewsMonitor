/**
 * Contexto de uma execução: identificador, rotina, origem, início, estado,
 * métricas e erros. É criado no começo do processo e vira o registro guardado
 * em `runs` (veja docs/data-model.md).
 */

import { randomUUID } from "node:crypto";
import { InvalidTransitionError, describeError } from "./errors.js";
import { canTransition, type FinalRunStatus, type RunStatus, type TriggerType } from "./run-state.js";
import { runIdFromExternal } from "./uuid.js";

/** A execução como é guardada. Tem os mesmos campos de `RunRecord`, na mesma ordem. */
export interface RunSnapshot {
  id: string;
  workflow_name: string;
  trigger_type: TriggerType;
  status: RunStatus;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  summary: Record<string, unknown>;
  error_summary: string | null;
  external_run_id: string | null;
  created_at: string;
}

export interface RunContextOptions {
  workflowName: string;
  triggerType: TriggerType;
  /** Identificador da execução fora do sistema, por exemplo "github-actions:123:1". Gera sempre o mesmo id. */
  externalRunId?: string | null;
  now?: () => Date;
}

const MAX_ERRORS = 20;

export class RunContext {
  readonly id: string;
  readonly workflowName: string;
  readonly triggerType: TriggerType;
  readonly externalRunId: string | null;
  readonly startedAt: Date;
  /** Contadores da execução (por exemplo, verificações feitas). */
  readonly metrics: Record<string, number> = {};
  /** Erros encontrados, já em texto seguro (veja `describeError`). */
  readonly errors: string[] = [];

  private currentStatus: RunStatus = "pending";
  private finishedAt: Date | null = null;
  private finalSummary: Record<string, unknown> = {};
  private finalErrorSummary: string | null = null;
  private readonly now: () => Date;

  private constructor(options: RunContextOptions) {
    this.now = options.now ?? (() => new Date());
    this.workflowName = options.workflowName;
    this.triggerType = options.triggerType;
    this.externalRunId = options.externalRunId ?? null;
    // A mesma execução externa gera sempre o mesmo id: assim ela nunca é registrada duas vezes.
    this.id = this.externalRunId === null ? randomUUID() : runIdFromExternal(this.externalRunId);
    this.startedAt = this.now();
  }

  static create(options: RunContextOptions): RunContext {
    return new RunContext(options);
  }

  get status(): RunStatus {
    return this.currentStatus;
  }

  /** Duração em milissegundos. Só existe depois que a execução termina. */
  get durationMs(): number | null {
    return this.finishedAt === null ? null : Math.max(0, this.finishedAt.getTime() - this.startedAt.getTime());
  }

  /** pending → running. Só se começa uma vez. */
  start(): void {
    if (this.currentStatus !== "pending") {
      throw new InvalidTransitionError(`Só uma execução "pending" pode começar (estado atual: "${this.currentStatus}")`);
    }
    this.moveTo("running");
  }

  addMetric(name: string, value: number): void {
    if (!Number.isFinite(value)) {
      throw new RangeError(`A métrica "${name}" precisa ser um número finito`);
    }
    this.metrics[name] = value;
  }

  recordError(error: unknown): void {
    if (this.errors.length < MAX_ERRORS) {
      this.errors.push(describeError(error));
    }
  }

  /**
   * Encerra a execução. Sem `errorSummary`, os erros registrados viram o resumo do erro.
   * Uma execução encerrada não muda mais.
   */
  finish(status: FinalRunStatus, options: { summary?: Record<string, unknown>; errorSummary?: string } = {}): void {
    this.moveTo(status);
    this.finishedAt = this.now();
    this.finalSummary = options.summary ?? {};
    const errorSummary = options.errorSummary ?? (this.errors.length > 0 ? this.errors.join(" | ") : null);
    this.finalErrorSummary = errorSummary === null ? null : describeError(errorSummary);
  }

  snapshot(): RunSnapshot {
    return {
      id: this.id,
      workflow_name: this.workflowName,
      trigger_type: this.triggerType,
      status: this.currentStatus,
      started_at: this.startedAt.toISOString(),
      finished_at: this.finishedAt?.toISOString() ?? null,
      duration_ms: this.durationMs,
      summary: {
        ...this.finalSummary,
        metrics: { ...this.metrics },
        ...(this.errors.length > 0 ? { errors: [...this.errors] } : {}),
      },
      error_summary: this.finalErrorSummary,
      external_run_id: this.externalRunId,
      created_at: this.startedAt.toISOString(),
    };
  }

  private moveTo(status: RunStatus): void {
    if (!canTransition(this.currentStatus, status)) {
      throw new InvalidTransitionError(`Uma execução "${this.currentStatus}" não pode passar para "${status}"`);
    }
    this.currentStatus = status;
  }
}
