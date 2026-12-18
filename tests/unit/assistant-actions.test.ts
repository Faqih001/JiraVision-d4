import { describe, expect, it } from "vitest"
import type { AssistantContext } from "@/lib/assistant/context"
import { validateWorkspaceAction, WorkspaceActionSchema } from "@/lib/assistant/actions"

const context: AssistantContext = {
  tasks: [{
    id: 17,
    title: "Sprint review",
    description: null,
    status: "todo",
    priority: "medium",
    dueDate: null,
    startDate: null,
    discipline: null,
    assigneeId: 3,
    createdAt: new Date("2026-12-17T00:00:00.000Z"),
  }],
  taskEvents: [],
  workLogEntries: [{
    id: 22,
    userId: 3,
    workedOn: "2026-12-17",
    taskId: 17,
    taskTitle: "Sprint review",
    kind: "action",
    title: "Reviewed pull requests",
    body: null,
    discipline: null,
    minutes: null,
    deliverableId: null,
    deliverableName: null,
    source: "manual",
    createdAt: new Date("2026-12-17T00:00:00.000Z"),
  }],
  deliverables: [{
    id: 31,
    name: "Release notes",
    type: "document",
    taskId: 17,
    taskTitle: "Sprint review",
    ownerId: 3,
    discipline: null,
    status: "draft",
    producedOn: null,
    link: null,
    createdAt: new Date("2026-12-17T00:00:00.000Z"),
  }],
  workReports: [],
  dataAsOf: "2026-12-18T00:00:00.000Z",
}

function action(input: unknown) {
  return WorkspaceActionSchema.parse(input)
}

describe("assistant workspace action proposals", () => {
  it("allows a validated task create proposal", () => {
    const proposal = action({
      entity: "task",
      operation: "create",
      id: null,
      summary: "Create a sprint review task",
      fields: { title: "Prepare sprint review", priority: "high" },
    })

    expect(validateWorkspaceAction(proposal, context, "2026-12-18")).toEqual(proposal)
  })

  it("only updates or deletes records present in the user's context", () => {
    const update = action({
      entity: "task",
      operation: "update",
      id: 17,
      summary: "Move the sprint review task to in progress",
      fields: { status: "in_progress" },
    })
    const deleteAction = action({
      entity: "worklog",
      operation: "delete",
      id: 22,
      summary: "Delete the duplicate work-log entry",
      fields: {},
    })

    expect(validateWorkspaceAction(update, context, "2026-12-18")).toEqual(update)
    expect(validateWorkspaceAction(deleteAction, context, "2026-12-18")).toEqual(deleteAction)
    expect(validateWorkspaceAction({ ...update, id: 99 }, context, "2026-12-18")).toBeNull()
  })

  it("fills today's local date for new work logs and rejects invalid or future data", () => {
    const proposal = action({
      entity: "worklog",
      operation: "create",
      id: null,
      summary: "Log the implementation work",
      fields: { title: "Implemented assistant actions", kind: "action", minutes: 45 },
    })

    expect(validateWorkspaceAction(proposal, context, "2026-12-18")?.fields.workedOn).toBe("2026-12-18")
    expect(validateWorkspaceAction({
      ...proposal,
      fields: { title: "Future work", kind: "action", workedOn: "2026-12-19" },
    }, context, "2026-12-18")).toBeNull()
  })

  it("rejects fields outside the write allow-list", () => {
    const proposal = action({
      entity: "task",
      operation: "update",
      id: 17,
      summary: "Change task owner",
      fields: { assigneeId: 4 },
    })

    expect(validateWorkspaceAction(proposal, context, "2026-12-18")).toBeNull()
  })
})
