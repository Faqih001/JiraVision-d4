import { isIsoDate, shiftDays, weekStartIso } from "@/lib/worklog/local-day"

export const MONTH_WEEKS = [1, 2, 3, 4] as const
export type MonthWeek = (typeof MONTH_WEEKS)[number]

export function isMonthWeek(value: number): value is MonthWeek {
  return MONTH_WEEKS.some((week) => week === value)
}

function dayParts(dayIso: string): { year: number; month: number; day: number } {
  if (!isIsoDate(dayIso)) throw new RangeError("Expected a valid ISO calendar date")
  const [year, month, day] = dayIso.split("-").map(Number)
  return { year, month, day }
}

export function monthWeekOf(dayIso: string): MonthWeek {
  const { day } = dayParts(dayIso)
  return Math.min(4, Math.floor((day - 1) / 7) + 1) as MonthWeek
}

export function monthWeekBounds(dayIso: string, week: MonthWeek): { from: string; to: string } {
  const { year, month } = dayParts(dayIso)
  if (!isMonthWeek(week)) throw new RangeError("Month week must be between 1 and 4")
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const fromDay = (week - 1) * 7 + 1
  const toDay = week === 4 ? lastDay : Math.min(week * 7, lastDay)
  const date = (day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  return { from: date(fromDay), to: date(toDay) }
}

/** Monday is index 0 and Sunday is index 6. */
export function weekdayIndex(dayIso: string): number {
  const { year, month, day } = dayParts(dayIso)
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7
}

export function dayInMondayWeek(dayIso: string, index: number): string {
  if (!Number.isInteger(index) || index < 0 || index > 6) {
    throw new RangeError("Weekday index must be between 0 and 6")
  }
  return shiftDays(weekStartIso(dayIso), index)
}
