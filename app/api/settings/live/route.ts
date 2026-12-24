import { NextResponse } from "next/server"
import { SessionUnreachableError } from "@/lib/auth/session-state"
import { getCurrentUser } from "@/lib/session"
import { neonRealtimeEnabled, sealSettingsQuery } from "@/lib/neon-realtime"

export const dynamic = "force-dynamic"

export async function GET() {
  let user
  try {
    user = await getCurrentUser()
  } catch (error) {
    if (error instanceof SessionUnreachableError) {
      return NextResponse.json({ error: "Waking up. Try again shortly." }, { status: 503 })
    }
    console.error("Settings live session error:", error)
    return NextResponse.json({ error: "Could not check the current session." }, { status: 500 })
  }
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const realtimeUrl = process.env.NEXT_PUBLIC_NEON_REALTIME_URL ?? process.env.NEON_REALTIME_URL
  if (!neonRealtimeEnabled() || !realtimeUrl) {
    return NextResponse.json({ error: "Realtime is not configured." }, { status: 503 })
  }

  try {
    const sealed = await sealSettingsQuery(user.id)
    if (!sealed) {
      return NextResponse.json({ error: "Could not seal the settings query." }, { status: 503 })
    }
    return NextResponse.json({ sealed, realtimeUrl })
  } catch (error) {
    console.error("Settings live query error:", error)
    return NextResponse.json({ error: "Could not start live settings sync." }, { status: 503 })
  }
}
