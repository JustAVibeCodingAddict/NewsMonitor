/**
 * Datas dos feeds e serviços (Fase 2, §8.2): RFC 822 (com dia da semana em
 * inglês ou português, opcional), RFC 3339 / ISO 8601 (com ou sem hora) e o
 * formato do GDELT (20261130T223000Z). Tudo vira UTC.
 *
 * Sem fuso informado, a hora é considerada UTC.
 */

export interface ParsedDate {
  date: Date;
  /** Só a data, sem hora (comum em fontes oficiais). */
  dateOnly: boolean;
}

const MONTHS: Readonly<Record<string, number>> = {
  jan: 0, feb: 1, fev: 1, mar: 2, apr: 3, abr: 3, may: 4, mai: 4, jun: 5, jul: 6,
  aug: 7, ago: 7, sep: 8, set: 8, oct: 9, out: 9, nov: 10, dec: 11, dez: 11,
};

const ZONES: Readonly<Record<string, number>> = {
  gmt: 0, ut: 0, utc: 0, z: 0,
  est: -300, edt: -240, cst: -360, cdt: -300, mst: -420, mdt: -360, pst: -480, pdt: -420,
};

/** Desvio em minutos de "+hhmm", "-hh:mm" ou nome de fuso; `null` se desconhecido. */
function zoneOffset(zone: string | undefined): number | null {
  if (zone === undefined || zone === "") return 0;
  const numeric = /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
  if (numeric) {
    const minutes = Number(numeric[2]) * 60 + Number(numeric[3]);
    return minutes > 14 * 60 ? null : (numeric[1] === "-" ? -1 : 1) * minutes;
  }
  return ZONES[zone.toLowerCase()] ?? null;
}

/** Monta a data e confere que ela existe (31/02 não vira 03/03). */
function build(y: number, mo: number, d: number, h: number, mi: number, s: number, ms: number, offsetMin: number): Date | null {
  if (h > 23 || mi > 59 || s > 60) return null;
  const local = Date.UTC(y, mo, d, h, mi, Math.min(s, 59), ms);
  const check = new Date(local);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo || check.getUTCDate() !== d) return null;
  return new Date(local - offsetMin * 60_000);
}

const RFC822 =
  /^(?:[a-zà-ú]{2,9}\.?,?\s*)?(\d{1,2})\s+([a-zç]{3,9})\.?\s+(\d{2}|\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*([a-z]{1,5}|[+-]\d{2}:?\d{2})?$/i;
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[t\s](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*(z|[+-]\d{2}:?\d{2})?)?$/i;
const GDELT = /^(\d{4})(\d{2})(\d{2})t(\d{2})(\d{2})(\d{2})z$/i;

export function parseDate(raw: string | null | undefined): ParsedDate | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (text === "" || text.length > 64) return null;

  let m = GDELT.exec(text);
  if (m) {
    const date = build(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!, 0, 0);
    return date && { date, dateOnly: false };
  }

  m = ISO.exec(text);
  if (m) {
    const hasTime = m[4] !== undefined;
    const offset = zoneOffset(m[8]);
    if (offset === null) return null;
    const ms = m[7] ? Number(m[7].slice(0, 3).padEnd(3, "0")) : 0;
    const date = build(+m[1]!, +m[2]! - 1, +m[3]!, hasTime ? +m[4]! : 0, hasTime ? +m[5]! : 0, m[6] ? +m[6] : 0, ms, offset);
    return date && { date, dateOnly: !hasTime };
  }

  m = RFC822.exec(text);
  if (m) {
    const month = MONTHS[m[2]!.slice(0, 3).toLowerCase()];
    const offset = zoneOffset(m[7]);
    if (month === undefined || offset === null) return null;
    let year = +m[3]!;
    if (m[3]!.length === 2) year += year < 50 ? 2000 : 1900;
    const hasTime = m[4] !== undefined;
    const date = build(year, month, +m[1]!, hasTime ? +m[4]! : 0, hasTime ? +m[5]! : 0, m[6] ? +m[6] : 0, 0, offset);
    return date && { date, dateOnly: !hasTime };
  }
  return null;
}
