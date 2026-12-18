// Workspace assistant — Gemini call with context (design §7)
// Returns structured response with answer, references, and dataAsOf.

import { geminiJson, GeminiError } from "@/lib/ai/gemini"
import { z } from "zod"
import { assembleWorkspaceContext, formatContextForPrompt } from "./context"
import { WORKSPACE_ACTION_JSON_SCHEMA, WorkspaceActionSchema, validateWorkspaceAction } from "./actions"
import { localDay } from "@/lib/worklog/local-day"

const WorkspaceResponseSchema = z.object({
  answer: z.string(),
  references: z.array(
    z.object({
      kind: z.string(),
      label: z.string(),
      count: z.number(),
    })
  ),
  action: WorkspaceActionSchema.nullable().default(null),
  dataAsOf: z.string(),
})

export type WorkspaceAssistantResponse = z.infer<typeof WorkspaceResponseSchema> & {
  usage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
}

function workspaceResponseJsonSchema(): Record<string, unknown> {
  return {
    type: "OBJECT",
    properties: {
      answer: { type: "STRING" },
      references: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            kind: { type: "STRING" },
            label: { type: "STRING" },
            count: { type: "INTEGER" },
          },
          required: ["kind", "label", "count"],
        },
      },
      action: WORKSPACE_ACTION_JSON_SCHEMA,
      dataAsOf: { type: "STRING" },
    },
    required: ["answer", "references", "action", "dataAsOf"],
  }
}

/**
 * Call workspace assistant with user's context.
 * Returns structured response with answer and references.
 */
export async function callWorkspaceAssistant(
  userId: number,
  question: string,
  timezone?: string | null,
): Promise<WorkspaceAssistantResponse> {
  // Assemble context from 5 core tables
  const context = await assembleWorkspaceContext(userId, {
    daysBack: 30,
    limit: 50,
  })

  // Format context for prompt
  const contextText = formatContextForPrompt(context)

  // If context is empty, short-circuit before calling Gemini
  const asksToManageRecords = /\b(create|add|log|update|edit|change|delete|remove|mark|record)\b/i.test(question)
  if (contextText.includes("No work data found") && !asksToManageRecords) {
    return {
      answer:
        "I don't have any work data for you in the last 30 days. Start by logging some work in the daily worklog or creating tasks.",
      references: [],
      action: null,
      dataAsOf: new Date().toISOString(),
    }
  }

  // System prompt
  const systemPrompt = `You are a helpful workspace assistant for a project management system.
Answer questions about the user's work based ONLY on the context provided.
Be concise and specific. Reference actual task names, dates, and deliverables from the context.
If the context doesn't contain enough information to answer, say so clearly.
Never invent data that isn't in the context.

For an explicit request to create, update, or delete exactly one task, work-log entry, or deliverable, return one action proposal with the exact entity, operation, record id, a concise summary, and only the requested mutable fields. Do not execute it or claim it is completed; the user must confirm it. For create, id must be null; for update/delete, use an exact id shown in the context. If the record is ambiguous, not in context, or required information is missing, return action null and ask a clarifying question. Never propose changing another user's records. For ordinary questions, return action null.

Context:
${contextText}`

  // Call Gemini with structured output
  try {
    const result = await geminiJson(
      {
        system: systemPrompt,
        contents: [{ text: question }],
        responseSchema: workspaceResponseJsonSchema(),
        temperature: 0.3,
        timeoutMs: 20_000,
      },
      (raw) => WorkspaceResponseSchema.parse(raw)
    )

    const today = localDay(new Date(), timezone)
    const action = validateWorkspaceAction(result.data.action, context, today)
    const actionWasRejected = result.data.action !== null && action === null

    // Override dataAsOf with actual context timestamp
    return {
      answer: actionWasRejected
        ? `${result.data.answer}\n\nI couldn't safely prepare that change from the available records. Please clarify the record or provide the missing details.`
        : result.data.answer,
      references: result.data.references,
      action,
      dataAsOf: context.dataAsOf,
      usage: result.usage,
    }
  } catch (error) {
    if (error instanceof GeminiError) {
      // Map Gemini errors to user-friendly messages
      switch (error.kind) {
        case "auth":
          throw new Error("AI service not configured. Contact your administrator.")
        case "quota":
          throw new Error("AI quota exceeded. Try again later.")
        case "timeout":
          throw new Error("AI request timed out. Try again.")
        case "blocked":
          throw new Error("Your question was blocked by safety filters. Try rephrasing.")
        default:
          throw new Error("AI service unavailable. Try again later.")
      }
    }
    throw error
  }
}
