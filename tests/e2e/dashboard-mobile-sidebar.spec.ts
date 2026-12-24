import { expect, test } from "@playwright/test"
import { login } from "./helpers/auth"

test("mobile navigation is hidden until opened and then shows its labels", async ({ page }) => {
  await login(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/dashboard")

  const sidebar = page.locator(".jv-dashboard-sidebar")
  await expect.poll(() => sidebar.evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(1)

  await page.getByRole("button", { name: "Open sidebar" }).click()
  await expect(sidebar.getByRole("link", { name: "Kanban Board" })).toBeVisible()
  await expect(sidebar).toHaveCSS("width", "288px")
})
