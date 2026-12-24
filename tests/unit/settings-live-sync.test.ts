import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"

const repo = path.resolve(__dirname, "..", "..")
const read = (relative: string) => readFileSync(path.join(repo, relative), "utf8")

describe("settings live sync", () => {
  it("seals only the authenticated user's profile and preference row", () => {
    const realtime = read("lib/neon-realtime.ts")
    const route = read("app/api/settings/live/route.ts")

    expect(realtime).toContain(".where(eq(users.id, userId))")
    expect(realtime).toContain("return realtime.seal({ query: settingsLiveQuery(userId) })")
    expect(route).toContain("getCurrentUser()")
    expect(route).toContain("sealSettingsQuery(user.id)")
  })

  it("keeps settings usable with an explicit 30-second polling fallback", () => {
    const sync = read("components/settings-live-sync.tsx")
    const settings = read("app/dashboard/settings/page.tsx")

    expect(sync).toContain("useLiveQuery(sealed, { refreshQuery })")
    expect(sync).toContain("setInterval(() => void refresh(), 30_000)")
    expect(settings).toContain("<SettingsLiveSync")
    expect(settings).toContain("Polling every 30 seconds")
  })

  it("offers an optional signed-in email confirmation action", () => {
    const settings = read("app/dashboard/settings/page.tsx")
    const request = read("app/api/auth/email-verification/request/route.ts")
    const confirm = read("app/api/auth/email-verification/confirm/route.ts")

    expect(settings).toContain("/api/auth/email-verification/request")
    expect(settings).toContain("dashboard access is not blocked")
    expect(request).toContain("getCurrentUser()")
    expect(request).toContain("JIRAVISION_RESEND_API")
    expect(confirm).toContain("verifyEmailAddress(body.token)")
  })
})
