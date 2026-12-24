import { NextResponse } from "next/server"
import { verifyEmailAddress } from "@/lib/auth/email-verification"
import { gate } from "../../_respond"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const { blocked } = gate(request, "verify-email-token")
  if (blocked) return blocked

  const body = (await request.json().catch(() => null)) as { token?: unknown } | null
  if (typeof body?.token !== "string" || body.token.length > 128) {
    return NextResponse.json({ success: false, message: "Invalid or expired verification link." }, { status: 400 })
  }

  try {
    const result = await verifyEmailAddress(body.token)
    if (result === "verified") {
      return NextResponse.json({ success: true, message: "Your email address is verified." })
    }
    const message =
      result === "expired"
        ? "This verification link has expired. Request a new one from Settings."
        : result === "email_changed"
          ? "This link no longer matches your account email. Request a new one from Settings."
          : "This verification link is invalid or has already been used."
    return NextResponse.json({ success: false, message }, { status: 400 })
  } catch (error) {
    console.error("Email verification confirmation failed:", error)
    return NextResponse.json(
      { success: false, message: "Could not verify your email right now. Try again shortly." },
      { status: 500 },
    )
  }
}
