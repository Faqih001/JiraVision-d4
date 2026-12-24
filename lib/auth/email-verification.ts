import { and, eq } from "drizzle-orm"
import { emailVerificationTokens, users } from "@/drizzle/schema"
import { db } from "@/lib/db"
import { emailVerificationTokenHash } from "./email-verification-token"

export async function issueEmailVerificationToken(
  userId: number,
  email: string,
  token: string,
  expiresAt: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(emailVerificationTokens).where(eq(emailVerificationTokens.userId, userId))
    await tx.insert(emailVerificationTokens).values({
      userId,
      email,
      tokenHash: emailVerificationTokenHash(token),
      expiresAt,
    })
  })
}

export async function clearEmailVerificationTokens(userId: number): Promise<void> {
  await db.delete(emailVerificationTokens).where(eq(emailVerificationTokens.userId, userId))
}

export async function verifyEmailAddress(
  token: string,
  now = new Date(),
): Promise<"verified" | "invalid" | "expired" | "email_changed"> {
  return db.transaction(async (tx) => {
    const [record] = await tx
      .select()
      .from(emailVerificationTokens)
      .where(eq(emailVerificationTokens.tokenHash, emailVerificationTokenHash(token)))
      .limit(1)
      .for("update")

    if (!record) return "invalid"

    await tx.delete(emailVerificationTokens).where(eq(emailVerificationTokens.id, record.id))
    if (record.expiresAt <= now) return "expired"

    const [updatedUser] = await tx
      .update(users)
      .set({ emailVerified: true, updatedAt: now })
      .where(and(eq(users.id, record.userId), eq(users.email, record.email)))
      .returning({ id: users.id })

    return updatedUser ? "verified" : "email_changed"
  })
}
