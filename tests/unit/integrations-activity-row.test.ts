import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"

const page = readFileSync(
  path.resolve(__dirname, "..", "..", "app/dashboard/integrations/page.tsx"),
  "utf8",
)

describe("integration activity row", () => {
  it("places the live activity, per-integration history, and 7-day chart in one responsive grid", () => {
    const activityIndex = page.indexOf("title=\"Integration activity feed\"")
    const rowStart = page.lastIndexOf('<div className={`${DASHBOARD_SECTION_GRID} lg:grid-cols-2`}>', activityIndex)
    const volumeIndex = page.indexOf("title=\"Integration event volume — last 7 days\"", activityIndex)
    const volumeCardEnd = page.indexOf("</SectionCard>", volumeIndex)
    const rowEnd = page.indexOf("\n      </div>", volumeCardEnd)
    const row = page.slice(rowStart, rowEnd)

    expect(rowStart).toBeGreaterThanOrEqual(0)
    expect(volumeIndex).toBeGreaterThan(activityIndex)
    expect(row).toContain("title=\"Event history per integration\"")
    expect(row).toContain("title=\"Integration event volume — last 7 days\"")
    expect(page.indexOf("{/* 12 — security & data note */}", rowEnd)).toBeGreaterThan(rowEnd)
  })
})
