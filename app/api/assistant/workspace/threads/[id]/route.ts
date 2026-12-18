// /api/assistant/workspace/threads/[id] — get thread messages (design §7)
// GET → returns thread details and all messages
// DELETE → deletes thread and its messages

import { NextRequest, NextResponse } from "next/server"
import { eq, and, asc } from "drizzle-orm"
import { db } from "@/lib/db"
import { getSession } from "@/lib/auth-actions"
import { assistantThreads, assistantMessages } from "@/drizzle/schema"
import { z } from "zod"

export const dynamic = "force-dynamic"

const RenameThreadSchema = z.object({
  title: z.string().trim().min(1).max(100),
}).strict()

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession()
  if (!session?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid thread id" }, { status: 400 })
  }

  try {
    const body = await request.json().catch(() => null)
    const parsed = RenameThreadSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: "Title must contain 1 to 100 characters" }, { status: 400 })
    }

    const [thread] = await db
      .update(assistantThreads)
      .set({ title: parsed.data.title, updatedAt: new Date() })
      .where(and(eq(assistantThreads.id, id), eq(assistantThreads.userId, session.id)))
      .returning({ id: assistantThreads.id, title: assistantThreads.title })

    if (!thread) return NextResponse.json({ error: "Thread not found" }, { status: 404 })
    return NextResponse.json({ success: true, data: { thread } })
  } catch (error) {
    console.error("Rename thread error:", error)
    return NextResponse.json({ error: "Failed to rename thread" }, { status: 500 })
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession()
  if (!session?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params

  try {
    // Verify thread belongs to user
    const [thread] = await db
      .select()
      .from(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, id),
          eq(assistantThreads.userId, session.id)
        )
      )
      .limit(1)

    if (!thread) {
      return NextResponse.json({ error: "Thread not found" }, { status: 404 })
    }

    // Get all messages
    const messages = await db
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.threadId, id))
      .orderBy(asc(assistantMessages.createdAt))

    return NextResponse.json({
      success: true,
      data: { thread, messages },
    })
  } catch (error) {
    console.error("Get thread error:", error)
    return NextResponse.json(
      { error: "Failed to get thread" },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession()
  if (!session?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params

  try {
    // Verify thread belongs to user
    const [thread] = await db
      .select()
      .from(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, id),
          eq(assistantThreads.userId, session.id)
        )
      )
      .limit(1)

    if (!thread) {
      return NextResponse.json({ error: "Thread not found" }, { status: 404 })
    }

    // Delete thread (messages cascade)
    await db.delete(assistantThreads).where(eq(assistantThreads.id, id))

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Delete thread error:", error)
    return NextResponse.json(
      { error: "Failed to delete thread" },
      { status: 500 }
    )
  }
}
