import { z } from "zod"
import { pickTaskUpdates } from "@/lib/task-updates"
import { isDeliverableStatus, isWorkLogKind } from "@/lib/worklog/entries"
import {
  pickDeliverableUpdates,
  pickEntryUpdates,
  readDeliverableCreate,
  readEntryCreate,
} from "@/lib/worklog/entry-fields"
import type { AssistantContext } from "./context"

export const WorkspaceActionSchema = z.object({
  entity: z.enum(["task", "worklog", "deliverable"]),
  operation: z.enum(["create", "update", "delete"]),
  id: z.number().int().positive().nullable(),
  summary: z.string().trim().min(1).max(240),
  fields: z.record(z.unknown()),
}).strict()

export type WorkspaceAction = z.infer<typeof WorkspaceActionSchema>

const MUTABLE_FIELDS = {
  task: ["title", "description", "status", "priority", "storyPoints", "dueDate", "startDate", "tags"],
  worklog: ["workedOn", "title", "kind", "body", "discipline", "minutes", "taskId", "deliverableId"],
  deliverable: ["name", "type", "status", "taskId", "producedOn", "link", "evidence", "discipline"],
} as const

export const WORKSPACE_ACTION_JSON_SCHEMA: Record<string, unknown> = {
  type: "OBJECT",
  nullable: true,
  properties: {
    entity: { type: "STRING", enum: ["task", "worklog", "deliverable"] },
    operation: { type: "STRING", enum: ["create", "update", "delete"] },
    id: { type: "INTEGER", nullable: true },
    summary: { type: "STRING" },
    fields: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING" },
        description: { type: "STRING", nullable: true },
        status: { type: "STRING" },
        priority: { type: "STRING" },
        storyPoints: { type: "INTEGER" },
        dueDate: { type: "STRING", nullable: true },
        startDate: { type: "STRING", nullable: true },
        tags: { type: "ARRAY", items: { type: "STRING" } },
        workedOn: { type: "STRING" },
        kind: { type: "STRING" },
        body: { type: "STRING", nullable: true },
        discipline: { type: "STRING", nullable: true },
        minutes: { type: "INTEGER", nullable: true },
        taskId: { type: "INTEGER", nullable: true },
        deliverableId: { type: "INTEGER", nullable: true },
        name: { type: "STRING" },
        type: { type: "STRING" },
        producedOn: { type: "STRING", nullable: true },
        link: { type: "STRING", nullable: true },
        evidence: { type: "STRING", nullable: true },
      },
    },
  },
  required: ["entity", "operation", "id", "summary", "fields"],
}

function recordIsInContext(action: WorkspaceAction, context: AssistantContext): boolean {
  if (action.id === null) return false
  if (action.entity === "task") return context.tasks.some((task) => task.id === action.id)
  if (action.entity === "worklog") return context.workLogEntries.some((entry) => entry.id === action.id)
  return context.deliverables.some((deliverable) => deliverable.id === action.id)
}

function hasOnlyMutableFields(action: WorkspaceAction): boolean {
  const allowed = MUTABLE_FIELDS[action.entity] as readonly string[]
  return Object.keys(action.fields).every((key) => allowed.includes(key))
}

/**
 * Keep model output as a proposal until the member confirms it. IDs must come from the
 * current, user-scoped context and field validation reuses the same readers as the APIs.
 */
export function validateWorkspaceAction(
  candidate: WorkspaceAction | null,
  context: AssistantContext,
  today: string,
): WorkspaceAction | null {
  if (!candidate || !hasOnlyMutableFields(candidate)) return null

  if (candidate.operation === "create") {
    if (candidate.id !== null) return null
    if (candidate.entity === "task") {
      if (typeof candidate.fields.title !== "string" || !candidate.fields.title.trim()) return null
      return "error" in pickTaskUpdates(candidate.fields) ? null : candidate
    }

    if (candidate.entity === "worklog") {
      const fields = {
        ...candidate.fields,
        workedOn: candidate.fields.workedOn ?? today,
      }
      const result = readEntryCreate(fields)
      if ("error" in result || result.value.workedOn > today) return null
      return { ...candidate, fields }
    }

    const result = readDeliverableCreate(candidate.fields)
    if ("error" in result || (result.value.producedOn && result.value.producedOn > today)) return null
    return candidate
  }

  if (!recordIsInContext(candidate, context)) return null
  if (candidate.operation === "delete") {
    return Object.keys(candidate.fields).length === 0 ? candidate : null
  }

  if (candidate.entity === "task") {
    return "error" in pickTaskUpdates(candidate.fields) ? null : candidate
  }
  if (candidate.entity === "worklog") {
    const current = context.workLogEntries.find((entry) => entry.id === candidate.id)
    if (!current || !isWorkLogKind(current.kind)) return null
    const result = pickEntryUpdates(candidate.fields, {
      workedOn: current.workedOn,
      minutes: current.minutes,
      kind: current.kind,
      deliverableId: current.deliverableId,
    })
    if ("error" in result) return null
    if (result.patch.workedOn && result.patch.workedOn > today) return null
    return candidate
  }

  const current = context.deliverables.find((deliverable) => deliverable.id === candidate.id)
  if (!current || !isDeliverableStatus(current.status)) return null
  const result = pickDeliverableUpdates(candidate.fields, current.status)
  if ("error" in result) return null
  if (typeof result.patch.producedOn === "string" && result.patch.producedOn > today) return null
  return candidate
}
