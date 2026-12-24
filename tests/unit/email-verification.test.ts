import { describe, expect, it } from "vitest"
import { createEmailVerificationToken, emailVerificationTokenHash } from "@/lib/auth/email-verification-token"

describe("email verification tokens", () => {
  it("uses an opaque URL-safe token and stores only a deterministic digest", () => {
    const token = createEmailVerificationToken()
    const hash = emailVerificationTokenHash(token)

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(hash).toMatch(/^[a-f0-9]{64}$/)
    expect(hash).not.toBe(token)
    expect(emailVerificationTokenHash(token)).toBe(hash)
    expect(emailVerificationTokenHash(createEmailVerificationToken())).not.toBe(hash)
  })
})
