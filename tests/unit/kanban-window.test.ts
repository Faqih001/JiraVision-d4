import { describe, expect, it } from "vitest"
import {
  dayInMondayWeek,
  monthWeekBounds,
  monthWeekOf,
  weekdayIndex,
} from "@/lib/tasks/kanban-window"

describe("kanban month-week filters", () => {
  it("uses four consecutive day ranges and lets week four absorb the month end", () => {
    expect(monthWeekBounds("2026-12-18", 3)).toEqual({ from: "2026-12-15", to: "2026-12-21" })
    expect(monthWeekBounds("2026-12-18", 4)).toEqual({ from: "2026-12-22", to: "2026-12-31" })
    expect(monthWeekOf("2026-12-31")).toBe(4)
  })

  it("ends the final week on February 28 or 29 as appropriate", () => {
    expect(monthWeekBounds("2027-02-26", 4)).toEqual({ from: "2027-02-22", to: "2027-02-28" })
    expect(monthWeekBounds("2028-02-29", 4)).toEqual({ from: "2028-02-22", to: "2028-02-29" })
  })

  it("selects weekdays Monday through Sunday within the board's calendar week", () => {
    expect(weekdayIndex("2026-12-18")).toBe(4)
    expect(dayInMondayWeek("2026-12-18", 0)).toBe("2026-12-14")
    expect(dayInMondayWeek("2026-12-18", 6)).toBe("2026-12-20")
  })
})
