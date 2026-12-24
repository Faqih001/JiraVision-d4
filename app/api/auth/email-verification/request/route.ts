import { NextResponse } from "next/server"
import { emailTemplate, sendEmail } from "@/lib/email"
import { clearEmailVerificationTokens, issueEmailVerificationToken } from "@/lib/auth/email-verification"
import { createEmailVerificationToken } from "@/lib/auth/email-verification-token"
import { SessionUnreachableError } from "@/lib/auth/session-state"
import { getCurrentUser } from "@/lib/session"
import { gate } from "../../_respond"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const { blocked } = gate(request, "verify-email-request")
  if (blocked) return blocked

  let user
  try {
    user = await getCurrentUser()
  } catch (error) {
    if (error instanceof SessionUnreachableError) {
      return NextResponse.json({ success: false, message: "Database unavailable. Try again shortly." }, { status: 503 })
    }
    console.error("Email verification session error:", error)
    return NextResponse.json({ success: false, message: "Could not check the current session." }, { status: 500 })
  }
  if (!user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (user.emailVerified) {
    return NextResponse.json({ success: true, message: "This email address is already verified." })
  }
  if (!process.env.JIRAVISION_RESEND_API) {
    return NextResponse.json(
      { success: false, message: "Email delivery is not configured. Set JIRAVISION_RESEND_API to send verification links." },
      { status: 503 },
    )
  }

  let tokenIssued = false
  try {
    const token = createEmailVerificationToken()
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
    await issueEmailVerificationToken(user.id, user.email, token, expiresAt)
    tokenIssued = true

    const baseUrl = new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000")
    const verificationUrl = new URL("/verify-email", baseUrl)
    verificationUrl.searchParams.set("token", token)
    const email = emailTemplate(
      "Confirm your JiraVision email",
      [["Account email", user.email]],
      "This link expires in 24 hours. If you did not request it, you can ignore this message.",
    )
    const sent = await sendEmail({
      to: user.email,
      subject: "Confirm your JiraVision email",
      html: `${email.html}<p><a href="${verificationUrl.toString().replace(/&/g, "&amp;")}">Confirm email address</a></p>`,
      text: `${email.text}\n\nConfirm your email address: ${verificationUrl.toString()}`,
    })
    if (!sent.ok) {
      await clearEmailVerificationTokens(user.id)
      return NextResponse.json(
        { success: false, message: "The verification email could not be sent. Try again shortly." },
        { status: 502 },
      )
    }

    return NextResponse.json({ success: true, message: "Verification link sent. Check your inbox." })
  } catch (error) {
    console.error("Email verification request failed:", error)
    if (tokenIssued) {
      try {
        await clearEmailVerificationTokens(user.id)
      } catch (cleanupError) {
        console.error("Could not remove unsent email verification token:", cleanupError)
      }
    }
    return NextResponse.json(
      { success: false, message: "Could not create or send a verification link. Try again shortly." },
      { status: 500 },
    )
  }
}
