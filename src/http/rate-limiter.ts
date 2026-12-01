/**
 * Limite de ritmo (Fase 2, §6.3): no máximo `maxConcurrency` pedidos ao mesmo
 * tempo no total e um intervalo mínimo entre dois pedidos ao mesmo host.
 */

import type { Clock } from "../core/clock.js";

export class RateLimiter {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  /** Próximo horário em que cada host pode receber um pedido. */
  private readonly nextSlot = new Map<string, number>();

  constructor(
    private readonly clock: Clock,
    private readonly maxConcurrency: number,
  ) {}

  /** Roda `task` respeitando a concorrência global e o intervalo do host. */
  async run<T>(host: string, minIntervalMs: number, task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      // Reserva o horário antes de esperar, para que pedidos simultâneos ao mesmo host fiquem em fila.
      const now = this.clock.now();
      const slot = Math.max(now, this.nextSlot.get(host) ?? 0);
      this.nextSlot.set(host, slot + minIntervalMs);
      if (slot > now) await this.clock.sleep(slot - now);
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.maxConcurrency) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active -= 1;
  }
}
