/**
 * Atraso de uma execução agendada (D-026): compara o início real com o último
 * horário previsto pelo cron. Aceita o formato usado nos workflows:
 * "M H * * *", com M um número e H "*", um número ou uma lista (ex.: "0,12").
 */

export interface ScheduleDelay {
  cron: string;
  planned_at: string;
  delay_minutes: number;
}

export function scheduleDelay(cron: string, startedAt: Date): ScheduleDelay | null {
  const match = /^(\d{1,2}) (\*|\d{1,2}(?:,\d{1,2})*) \* \* \*$/.exec(cron.trim());
  if (match === null) return null;
  const minute = Number(match[1]);
  const hours = match[2] === "*" ? null : match[2]!.split(",").map(Number);
  if (minute > 59 || hours?.some((h) => h > 23)) return null;
  // Procura para trás, minuto a minuto não: hora a hora, nas últimas 48 h.
  const base = new Date(startedAt);
  base.setUTCSeconds(0, 0);
  base.setUTCMinutes(minute);
  for (let i = 0; i <= 48; i += 1) {
    const slot = new Date(base.getTime() - i * 3_600_000);
    if (slot.getTime() > startedAt.getTime()) continue;
    if (hours === null || hours.includes(slot.getUTCHours())) {
      return { cron, planned_at: slot.toISOString(), delay_minutes: Math.round((startedAt.getTime() - slot.getTime()) / 60_000) };
    }
  }
  return null;
}
