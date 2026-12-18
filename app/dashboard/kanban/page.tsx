"use client"

import { Suspense, useCallback, useEffect, useMemo, useState, type DragEvent as ReactDragEvent } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarClock,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  History,
  LayoutGrid,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Timer,
  Trash2,
  Users,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Progress } from "@/components/ui/progress"
import { Separator } from "@/components/ui/separator"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useToast } from "@/hooks/use-toast"
import { useSettings } from "@/hooks/use-settings"
import { taskCreateDefaults } from "@/lib/settings/preferences"
import { LIVE_REFRESH_MS, useLiveRefresh } from "@/hooks/use-live-refresh"
import { cn } from "@/lib/utils"
import {
  AXIS,
  AvatarCircle,
  DoneWindowSegment as BoardWindowSegment,
  EmptyNote,
  PRIORITIES,
  PriorityPill,
  PRIORITY_COLOR,
  SectionCard,
  STATUSES,
  STATUS_COLOR,
  STATUS_LABEL,
  StatusPill,
  TOOLTIP_STYLE,
  relativeTime,
  FILTER_BAR,
  FILTER_SEARCH,
  FILTER_TRIGGER,
  DASHBOARD_KPI_GRID,
  DASHBOARD_SECTION_GRID,
} from "@/components/dashboard-kit"
import {
  creatableStatusesFor,
  isCompletedTaskStatus,
  statusAfterCadenceChange,
} from "@/lib/tasks/statuses"
import { RECURRING_STATUS_HINT } from "@/lib/task-updates"
import { CADENCES, CADENCE_LABEL, isCadence, type Cadence } from "@/lib/cadence"
import { parseChecklistItems, type ChecklistItem } from "@/lib/tasks/checklist"
import { boardDayParam, boardDayTitle, resolveBoardDay } from "@/lib/tasks/board-day"
import {
  doneWindowParam,
  doneWindowPhrase,
  earlierDoneLabel,
  groupByCompletionDay,
  resolveDoneWindow,
  type CompletionGroup,
  type DoneWindow,
} from "@/lib/tasks/completed-on"
import { localDay, shiftDays } from "@/lib/worklog/local-day"
import {
  dayInMondayWeek,
  isMonthWeek,
  MONTH_WEEKS,
  monthWeekBounds,
  monthWeekOf,
  weekdayIndex,
} from "@/lib/tasks/kanban-window"
import { activeSprints, capacityPct, progressPct, summarizeActiveSprints } from "@/lib/sprints/active"
import { DateField } from "@/components/ui/date-range-picker"

/* ------------------------------------------------------------------ types */

type TaskRow = {
  id: number
  title: string
  description: string | null
  status: string
  priority: string
  storyPoints: number
  assigneeId: number | null
  sprintId: number | null
  dueDate: string | null
  cadence: string | null
  checklistItems?: unknown
  tags: unknown
  createdAt: string | null
  updatedAt: string | null
  /** The drawn day's occurrence of a schedule, or null when it is not due on that day. */
  dayInstance: { id: number; status: string } | null
  /** The day a finished one-off closed, in the member's own calendar day. Null when it is not done. */
  completedOn?: string | null
}

/** The server's verdict on the window it applied: which one, its bounds, and what it left out. */
type DoneWindowPayload = { window: string; from: string | null; to: string; earlier: number }

/** The server's verdict on the day it drew: which day, whose today, and whether it may be written. */
type BoardDayPayload = { date: string; today: string; readOnly: boolean }

type SprintRow = {
  id: number
  name: string
  status: string
  capacity: number
  totalPoints: number
  donePoints: number
  startDate: string
  endDate: string
}

type TeamMember = { id: number; name: string; avatar: string | null }

type ActivityItem = {
  id: number
  title: string
  body: string | null
  createdAt: string
  metadata: unknown
}

type TaskDraft = {
  id?: number
  title: string
  description: string
  status: string
  priority: string
  storyPoints: number
  assigneeId: number | ""
  sprintId: number | ""
  dueDate: string
  tags: string
  cadence: Cadence
  checklistItems: ChecklistItem[]
}

/* ---------------------------------------------------------------- helpers */

const tagList = (t: TaskRow) => (Array.isArray(t.tags) ? t.tags.map(String) : [])

/** The API hands back the checklist as JSON already-parsed or as text, depending on the driver. */
const readChecklist = (raw: unknown): ChecklistItem[] =>
  parseChecklistItems(typeof raw === "string" ? raw : JSON.stringify(raw ?? []))

// Overdue is read off the column the card draws in, not the row behind it: a schedule keeps its
// own status forever, so its original due date would paint every daily occurrence red.
const isOverdue = (t: TaskRow) => {
  const status = boardStatus(t)
  return (
    Boolean(t.dueDate) &&
    status !== null &&
    !isCompletedTaskStatus(status) &&
    new Date(t.dueDate as string) < new Date()
  )
}

/** A template is the schedule, so the board never offers to finish one — the day is what gets done. */
const isRecurring = (t: TaskRow) => Boolean(t.cadence) && t.cadence !== "one-off"

// An occurrence is its own row with its own vocabulary: task_instances accepts
// todo|in_progress|done|skipped, so `review` and `blocked` from the board's five columns have
// nowhere to go and must never be offered for a schedule's card.
const INSTANCE_STATUSES = ["todo", "in_progress", "done"]

// Names the fifth column, not a card's status. The page has to branch on which column it is
// drawing, and a bare `col.status === "done"` reads to the swept-page guard as a task-status
// comparison it correctly refuses.
const DONE_COLUMN = "done"

/**
 * What the board hides by default. A board is a look at one day, so the week behind it is the
 * context; the tasks page, which is a query tool, defaults to `all` instead.
 */
const KANBAN_DONE_DEFAULT: DoneWindow = "day"
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

/**
 * The column a card draws in, or null when the row draws no card at all.
 *
 * A schedule draws the browsed day's occurrence and nothing else: that is what puts a daily in
 * To do every morning and lets it be marked done once for that day. No row on that day means the
 * schedule is not due — a weekly read on the wrong day — and a `skipped` row (a weekend, or a day
 * somebody settled) is nobody's outstanding work, so neither draws a card.
 */
const boardStatus = (t: TaskRow): string | null => {
  if (!isRecurring(t)) return t.status
  const status = t.dayInstance?.status
  if (!status || status === "skipped") return null
  return status
}

/**
 * Every status this card may hold, current one included. An occurrence gets the three its row
 * can hold; a template gets the board minus every finished word (the day is what gets done, not
 * the schedule); a one-off gets the whole board.
 */
const allowedStatuses = (t: TaskRow): string[] => {
  if (t.dayInstance) return INSTANCE_STATUSES
  return creatableStatusesFor(t.cadence, STATUSES)
}

/** The move menu: the same list without the column the card already sits in. */
const moveTargets = (t: TaskRow): string[] => {
  const current = boardStatus(t)
  return allowedStatuses(t).filter((s) => s !== current)
}

/* ---------------------------------------------------------------- the page */

function BoardSkeleton() {
  return (
    <div className="space-y-5 p-4 md:p-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-9 w-40" />
      </div>
      <Skeleton className="h-16" />
      <Skeleton className="h-12" />
      <div className={`${DASHBOARD_KPI_GRID} md:grid-cols-3 xl:grid-cols-5`}>
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-72" />
        ))}
      </div>
    </div>
  )
}

// useSearchParams needs a boundary; without one the whole route bails out of prerendering.
export default function KanbanBoardPage() {
  return (
    <Suspense fallback={<BoardSkeleton />}>
      <KanbanBoard />
    </Suspense>
  )
}

function KanbanBoard() {
  const { toast } = useToast()
  const { settings } = useSettings()
  const router = useRouter()
  const urlParams = useSearchParams()
  const requestedDay = urlParams.get("date")
  // A window the member never chose is the page's own default; junk in the address resolves to it
  // too, so a typo hides nothing rather than hiding everything.
  const doneWindow = useMemo(
    () => resolveDoneWindow(urlParams.get("doneWindow"), KANBAN_DONE_DEFAULT),
    [urlParams],
  )
  const cardSort = urlParams.get("sort") === "oldest" ? "oldest" : "latest"

  // data
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [sprints, setSprints] = useState<SprintRow[]>([])
  const [members, setMembers] = useState<TeamMember[]>([])
  const [me, setMe] = useState<{ id: number; name: string; avatar: string | null } | null>(null)
  const [activity, setActivity] = useState<ActivityItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  // The browser's zone is the best guess until the first response names the member's own today.
  // The server's verdict on the window behind the rows on screen, including what it left out.
  const [serverDay, setServerDay] = useState<BoardDayPayload | null>(null)
  const [donePayload, setDonePayload] = useState<DoneWindowPayload | null>(null)
  const [dayLoading, setDayLoading] = useState(false)

  const todayIso = serverDay?.today ?? localDay(new Date(), null)
  const boardDay = useMemo(() => resolveBoardDay(requestedDay, todayIso), [requestedDay, todayIso])
  // The server owns the verdict for the day it actually drew. While a new day is in flight the
  // same pure rule answers, so a future day is never briefly writable.
  const readOnly = serverDay?.date === boardDay.iso ? serverDay.readOnly : boardDay.readOnly

  // filters + view
  const [boardScope, setBoardScope] = useState<"mine" | "workspace">("mine")
  const [search, setSearch] = useState("")
  const [priorityFilter, setPriorityFilter] = useState("all")
  const [assigneeFilter, setAssigneeFilter] = useState("all")
  const [sprintFilter, setSprintFilter] = useState("all")
  const [view, setView] = useState<"board" | "lanes">("board")
  const scopeParam = boardScope === "mine" ? "scope=mine" : "scope=all"
  // The raw URL value travels to the API, which resolves junk to today. Resolving it here first
  // would make the query depend on the response, and the read would chase its own tail.
  const dateQuery = requestedDay ? `&date=${encodeURIComponent(requestedDay)}` : ""
  const monthWeek = useMemo(() => monthWeekOf(boardDay.iso), [boardDay.iso])
  const selectedWeek = useMemo(
    () => (doneWindow === "week" ? monthWeekBounds(boardDay.iso, monthWeek) : null),
    [doneWindow, boardDay.iso, monthWeek],
  )
  const doneQuery = [
    `doneWindow=${doneWindow}`,
    selectedWeek ? `doneFrom=${selectedWeek.from}&doneTo=${selectedWeek.to}` : "",
  ]
    .filter(Boolean)
    .map((param) => `&${param}`)
    .join("")

  // drag state
  const [dragOverStatus, setDragOverStatus] = useState<string | null>(null)

  // dialogs
  const [formOpen, setFormOpen] = useState(false)
  const [draft, setDraft] = useState<TaskDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [detailTask, setDetailTask] = useState<TaskRow | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  /* ------------------------------------------------------------- loading */

  const load = useCallback(async () => {
    const [tasksRes, sprintsRes, overviewRes, notifRes] = await Promise.all([
      fetch(`/api/tasks?pageSize=200&${scopeParam}${dateQuery}${doneQuery}`),
      fetch("/api/sprints?scope=all"),
      fetch("/api/dashboard/overview?scope=member"),
      fetch("/api/notifications?limit=30"),
    ])
    const tasksJson = await tasksRes.json()
    if (!tasksJson.success) throw new Error(tasksJson.message ?? "Failed to load tasks")
    setTasks((tasksJson.data ?? []) as TaskRow[])
    setServerDay((tasksJson.day ?? null) as BoardDayPayload | null)
    setDonePayload((tasksJson.doneWindow ?? null) as DoneWindowPayload | null)
    setLoadError(null)

    const sprintsJson = await sprintsRes.json().catch(() => null)
    if (sprintsJson?.success)
      setSprints(
        (sprintsJson.data as SprintRow[]).map((s) => ({
          id: s.id,
          name: s.name,
          status: s.status,
          capacity: s.capacity ?? 0,
          totalPoints: s.totalPoints ?? 0,
          donePoints: s.donePoints ?? 0,
          startDate: s.startDate,
          endDate: s.endDate,
        })),
      )

    const overviewJson = await overviewRes.json().catch(() => null)
    if (overviewJson?.success) {
      setMe(overviewJson.data.user)
      setMembers(
        (overviewJson.data.workload as TeamMember[]).map((w) => ({ id: w.id, name: w.name, avatar: w.avatar })),
      )
    }

    const notifJson = await notifRes.json().catch(() => null)
    if (notifJson && Array.isArray(notifJson.items)) setActivity(notifJson.items as ActivityItem[])
  }, [scopeParam, dateQuery, doneQuery])

  const reloadTasks = useCallback(async () => {
    try {
      const [tasksRes, notifRes] = await Promise.all([
        fetch(`/api/tasks?pageSize=200&${scopeParam}${dateQuery}${doneQuery}`),
        fetch("/api/notifications?limit=30"),
      ])
      const tasksJson = await tasksRes.json()
      if (tasksJson.success) {
        setTasks((tasksJson.data ?? []) as TaskRow[])
        setServerDay((tasksJson.day ?? null) as BoardDayPayload | null)
        setDonePayload((tasksJson.doneWindow ?? null) as DoneWindowPayload | null)
      }
      const notifJson = await notifRes.json().catch(() => null)
      if (notifJson && Array.isArray(notifJson.items)) setActivity(notifJson.items as ActivityItem[])
    } catch {
      /* the board on screen stays; the refresh button reports failures */
    }
  }, [scopeParam, dateQuery, doneQuery])

  useLiveRefresh(reloadTasks, { intervalMs: LIVE_REFRESH_MS })

  useEffect(() => {
    let cancelled = false
    setDayLoading(true)
    load().catch((err: Error) => {
      if (!cancelled) setLoadError(err.message)
    }).finally(() => {
      if (!cancelled) {
        setLoading(false)
        setDayLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [load])

  // One builder for both navigation moves, because the day and the window live in one address: a
  // `goToDay` that rewrote the whole query would silently drop a window the member chose, and vice
  // versa. Each param writes itself only when it differs from what the page defaults to.
  const boardPath = useCallback(
    (dayIso: string, window: DoneWindow, sort: "latest" | "oldest" = cardSort) => {
      const params = new URLSearchParams()
      const day = boardDayParam(dayIso, todayIso)
      if (day) params.set("date", day)
      const done = doneWindowParam(window, KANBAN_DONE_DEFAULT)
      if (done) params.set("doneWindow", done)
      if (window === "week") {
        const range = monthWeekBounds(dayIso, monthWeekOf(dayIso))
        params.set("doneFrom", range.from)
        params.set("doneTo", range.to)
      }
      if (window === "all" && sort === "oldest") params.set("sort", sort)
      const query = params.toString()
      return query ? `/dashboard/kanban?${query}` : "/dashboard/kanban"
    },
    [todayIso, cardSort],
  )

  const goToDay = useCallback(
    (iso: string) => {
      router.replace(boardPath(iso, doneWindow, cardSort), { scroll: false })
    },
    [router, boardPath, doneWindow, cardSort],
  )

  const goToWindow = useCallback(
    (window: DoneWindow) => {
      router.replace(boardPath(boardDay.iso, window, cardSort), { scroll: false })
    },
    [router, boardPath, boardDay.iso, cardSort],
  )

  const goToSort = useCallback(
    (sort: "latest" | "oldest") => {
      router.replace(boardPath(boardDay.iso, doneWindow, sort), { scroll: false })
    },
    [router, boardPath, boardDay.iso, doneWindow],
  )

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await load()
      toast({ title: "Board refreshed" })
    } catch (err) {
      setLoadError((err as Error).message)
    } finally {
      setRefreshing(false)
    }
  }, [load, toast])

  /* ----------------------------------------------------------- mutations */

  const moveTask = useCallback(
    async (task: TaskRow, status: string) => {
      if (readOnly) {
        toast({
          title: "This day is a preview",
          description: `${boardDayTitle(boardDay.iso, todayIso)} has not arrived. Come back to it, or move the card on today's board.`,
        })
        return
      }
      // The card on the board for a schedule is the drawn day's occurrence, so the move writes the
      // occurrence and leaves the template alone. That is what makes a daily land back in To do
      // tomorrow: the row that moved is dated to the day drawn and nothing else changes.
      const occurrence = task.dayInstance
      if (occurrence) {
        if (occurrence.status === status) return
        if (!INSTANCE_STATUSES.includes(status)) {
          toast({
            variant: "destructive",
            title: "A day's work has three states",
            description: `${STATUS_LABEL[status] ?? status} belongs to a one-off card. A day's occurrence can be To do, In progress or Done.`,
          })
          await reloadTasks()
          return
        }
        const before = occurrence.status
        const patch = (t: TaskRow): TaskRow =>
          t.id === task.id ? { ...t, dayInstance: { ...occurrence, status } } : t
        setTasks((prev) => prev.map(patch))
        setDetailTask((d) => (d ? patch(d) : d))
        try {
          const res = await fetch(`/api/task-instances/${occurrence.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status }),
          })
          const json = await res.json()
          if (!json.success) throw new Error(json.message ?? "Update failed")
          toast({
            title: status === "done" ? "Day marked done" : "Card moved",
            description: `${task.title} · ${STATUS_LABEL[before] ?? before} → ${STATUS_LABEL[status] ?? status}`,
          })
        } catch (err) {
          toast({ variant: "destructive", title: "Move failed", description: (err as Error).message })
        }
        await reloadTasks()
        return
      }

      if (task.status === status) return
      if (isRecurring(task) && isCompletedTaskStatus(status)) {
        toast({
          variant: "destructive",
          title: "Recurring tasks stay open",
          description: RECURRING_STATUS_HINT,
        })
        await reloadTasks()
        return
      }
      const before = task.status
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status, updatedAt: new Date().toISOString() } : t)))
      setDetailTask((d) => (d && d.id === task.id ? { ...d, status } : d))
      try {
        const res = await fetch(`/api/tasks/${task.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        })
        const json = await res.json()
        if (!json.success) throw new Error(json.message ?? "Update failed")
        toast({
          title: "Card moved",
          description: `${task.title} · ${STATUS_LABEL[before] ?? before} → ${STATUS_LABEL[status] ?? status}`,
        })
        await reloadTasks()
      } catch (err) {
        toast({ variant: "destructive", title: "Move failed", description: (err as Error).message })
        await reloadTasks()
      }
    },
    [reloadTasks, toast, readOnly, boardDay.iso, todayIso],
  )

  const openCreate = (status = "todo") => {
    const defaults = taskCreateDefaults(settings)
    // The board's sprint filter is an explicit on-screen choice, so it outranks the stored default.
    const sprintId =
      sprintFilter !== "all" && sprintFilter !== "backlog"
        ? Number(sprintFilter)
        : defaults.sprintId ?? 0
    setDraft({
      title: "",
      description: "",
      status,
      priority: defaults.priority,
      storyPoints: defaults.storyPoints,
      assigneeId: me?.id ?? "",
      sprintId,
      dueDate: "",
      tags: "",
      cadence: "one-off",
      checklistItems: [],
    })
    setConfirmDelete(false)
    setFormOpen(true)
  }

  const openEdit = (t: TaskRow) => {
    setDraft({
      id: t.id,
      title: t.title,
      description: t.description ?? "",
      status: t.status,
      priority: t.priority,
      storyPoints: t.storyPoints,
      assigneeId: t.assigneeId ?? "",
      sprintId: t.sprintId ?? 0,
      dueDate: t.dueDate ?? "",
      tags: tagList(t).join(", "),
      cadence: isCadence(t.cadence) ? t.cadence : "one-off",
      checklistItems: readChecklist(t.checklistItems),
    })
    setConfirmDelete(false)
    setDetailTask(null)
    setFormOpen(true)
  }

  const saveTask = async () => {
    if (!draft || !draft.title.trim()) {
      toast({ variant: "destructive", title: "Card", description: "A title is required." })
      return
    }
    setSaving(true)
    try {
      const payload = {
        title: draft.title.trim(),
        description: draft.description,
        status: draft.status,
        priority: draft.priority,
        storyPoints: draft.storyPoints,
        assigneeId: draft.assigneeId === "" ? undefined : Number(draft.assigneeId),
        // sprintId 0 (or "") is the "Backlog (none)" sentinel → null in the DB
        sprintId: !draft.sprintId ? null : Number(draft.sprintId),
        dueDate: draft.dueDate || null,
        tags: draft.tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        cadence: draft.cadence,
        checklistItems: draft.cadence !== "one-off" ? draft.checklistItems : [],
      }
      const res = draft.id
        ? await fetch(`/api/tasks/${draft.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/tasks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
      const json = await res.json()
      if (!json.success) throw new Error(json.message ?? "Save failed")
      toast({ title: draft.id ? "Card updated" : "Card created", description: payload.title })
      setFormOpen(false)
      setDraft(null)
      await reloadTasks()
    } catch (err) {
      toast({ variant: "destructive", title: "Card", description: (err as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const deleteTask = async (t: TaskRow) => {
    try {
      const res = await fetch(`/api/tasks/${t.id}`, { method: "DELETE" })
      const json = await res.json()
      if (!json.success) throw new Error(json.message ?? "Delete failed")
      toast({ title: "Card deleted", description: t.title })
      setDetailTask(null)
      setConfirmDelete(false)
      await reloadTasks()
    } catch (err) {
      toast({ variant: "destructive", title: "Card", description: (err as Error).message })
    }
  }

  /* ------------------------------------------------------------ derived */

  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members])
  const sprintById = useMemo(() => new Map(sprints.map((s) => [s.id, s])), [sprints])
  const running = useMemo(() => activeSprints(sprints), [sprints])
  const runningSummary = useMemo(() => summarizeActiveSprints(running), [running])

  const visibleTasks = useMemo(() => {
    const q = search.trim().toLowerCase()
    const range =
      doneWindow === "day"
        ? { from: boardDay.iso, to: boardDay.iso }
        : doneWindow === "week"
          ? selectedWeek
          : null
    const filtered = tasks.filter((t) => {
      if (sprintFilter === "backlog") {
        if (t.sprintId !== null) return false
      } else if (sprintFilter !== "all" && String(t.sprintId ?? "") !== sprintFilter) {
        return false
      }
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false
      if (assigneeFilter === "none") {
        if (t.assigneeId !== null) return false
      } else if (assigneeFilter !== "all" && String(t.assigneeId ?? "") !== assigneeFilter) {
        return false
      }
      if (q && !`${t.title} ${t.description ?? ""} ${tagList(t).join(" ")}`.toLowerCase().includes(q)) return false
      if (range && !isRecurring(t)) {
        const date = isCompletedTaskStatus(t.status) ? t.completedOn : t.dueDate
        if (!date) return isCompletedTaskStatus(t.status)
        if (date < range.from || date > range.to) return false
      }
      return true
    })
    if (doneWindow === "all") {
      filtered.sort((a, b) => {
        const timestamp = (task: TaskRow) => {
          const value = task.updatedAt ?? task.createdAt
          return value ? Date.parse(value) || 0 : 0
        }
        const difference = timestamp(b) - timestamp(a)
        return cardSort === "latest" ? difference : -difference
      })
    }
    return filtered
  }, [tasks, search, sprintFilter, priorityFilter, assigneeFilter, doneWindow, boardDay.iso, selectedWeek, cardSort])

  // Cards the board actually draws. A schedule with no occurrence on the drawn day is filtered out
  // rather than parked in To do, and counted separately so it does not read as vanished.
  const boardTasks = useMemo(() => visibleTasks.filter((t) => boardStatus(t) !== null), [visibleTasks])

  // A hidden card should not read as a lost one, so the board names how many schedules it is
  // holding back. Only schedules: a one-off with no occurrence is simply a task in its column.
  const notDueOnDay = useMemo(
    () => visibleTasks.filter((t) => isRecurring(t) && boardStatus(t) === null).length,
    [visibleTasks],
  )

  const columns = useMemo(
    () =>
      STATUSES.map((status) => {
        const colTasks = boardTasks.filter((t) => boardStatus(t) === status)
        return {
          status,
          tasks: colTasks,
          points: colTasks.reduce((sum, t) => sum + (t.storyPoints || 0), 0),
        }
      }),
    [boardTasks],
  )

  // The Done column split by the day each card closed. A schedule's card is dated by the day being
  // drawn, which is the day the column is already drawing, and a card the read could not date at
  // all stays listed rather than vanishing through a missing bucket.
  const doneView = useMemo<{ groups: CompletionGroup<TaskRow>[]; undated: TaskRow[] }>(() => {
    const rows = columns.find((c) => c.status === DONE_COLUMN)?.tasks ?? []
    const doneDayOf = (t: TaskRow): string | null => t.completedOn ?? (isRecurring(t) ? boardDay.iso : null)
    return {
      groups: groupByCompletionDay(rows, doneDayOf, todayIso),
      undated: rows.filter((t) => doneDayOf(t) === null),
    }
  }, [columns, boardDay.iso, todayIso])

  // What the capacity panel meters: the sprint you filtered to, else every sprint actually running.
  // Four running sprints are one load, so their points are added rather than one being quoted as
  // "the" sprint.
  const capacityMeter = useMemo(() => {
    const picked =
      sprintFilter === "all" || sprintFilter === "backlog" ? null : sprintById.get(Number(sprintFilter)) ?? null
    const rows = picked ? [picked] : running
    if (rows.length === 0) return null

    const only = rows.length === 1 ? rows[0] : null
    const totals = only
      ? {
          committed: only.totalPoints,
          done: only.donePoints,
          capacity: only.capacity,
          detail: `${only.startDate} → ${only.endDate}`,
        }
      : {
          committed: runningSummary.committed,
          done: runningSummary.done,
          capacity: runningSummary.capacity,
          detail: `next closes ${runningSummary.nextEnds ?? "—"}`,
        }
    const pct = capacityPct({ capacity: totals.capacity, totalPoints: totals.committed })

    return {
      label: only ? only.name : `${rows.length} active sprints`,
      status: only ? only.status : "active",
      detail: totals.detail,
      rows: rows.map((s) => ({
        id: s.id,
        name: s.name,
        committed: s.totalPoints,
        done: s.donePoints,
        capacity: s.capacity,
        endDate: s.endDate,
      })),
      committed: totals.committed,
      done: totals.done,
      capacity: totals.capacity,
      capacityPct: pct,
      fillPct: pct === null ? (totals.committed > 0 ? 100 : 0) : Math.min(100, pct),
      overCapacity: pct !== null && pct > 100,
      progressPct: progressPct({ totalPoints: totals.committed, donePoints: totals.done }),
    }
  }, [sprintFilter, sprintById, running, runningSummary])

  const atRisk = useMemo(
    () => visibleTasks.filter((t) => t.status === "blocked" || isOverdue(t)),
    [visibleTasks],
  )

  const myCards = useMemo(
    () =>
      me
        ? tasks.filter((t) => {
            if (t.assigneeId !== me.id) return false
            const status = boardStatus(t)
            return status !== null && !isCompletedTaskStatus(status)
          })
        : [],
    [tasks, me],
  )

  const recentlyMoved = useMemo(() => {
    const cutoff = Date.now() - 48 * 3_600_000
    return tasks
      .filter((t) => t.updatedAt && new Date(t.updatedAt).getTime() >= cutoff)
      .sort((a, b) => new Date(b.updatedAt as string).getTime() - new Date(a.updatedAt as string).getTime())
      .slice(0, 8)
  }, [tasks])

  const taskFeed = useMemo(() => {
    const boardTaskIds = new Set(tasks.map((t) => t.id))
    return activity
      .filter((a) => {
        const meta = a.metadata as Record<string, unknown> | null
        const taskId = Number(meta?.taskId)
        return Number.isFinite(taskId) && boardTaskIds.has(taskId)
      })
      .slice(0, 8)
  }, [activity, tasks])

  const throughput = useMemo(() => {
    const days: { label: string; done: number }[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
      const done = tasks.filter(
        (t) =>
          isCompletedTaskStatus(t.status) &&
          t.updatedAt &&
          new Date(t.updatedAt).toLocaleDateString("en-CA").slice(0, 10) === key,
      ).length
      days.push({ label: d.toLocaleDateString("en-US", { weekday: "short" }), done })
    }
    return days
  }, [tasks])

  const lanes = useMemo(() => {
    const byAssignee = new Map<string, TaskRow[]>()
    for (const t of boardTasks) {
      const key = t.assigneeId === null ? "__unassigned__" : String(t.assigneeId)
      const list = byAssignee.get(key)
      if (list) list.push(t)
      else byAssignee.set(key, [t])
    }
    return [...byAssignee.entries()]
      .map(([key, list]) => {
        const member = key === "__unassigned__" ? null : memberById.get(Number(key))
        return {
          key,
          name: member?.name ?? "Unassigned",
          avatar: member?.avatar ?? null,
          points: list.reduce((sum, t) => sum + (t.storyPoints || 0), 0),
          tasks: [...list].sort((a, b) => STATUSES.indexOf(boardStatus(a) ?? "") - STATUSES.indexOf(boardStatus(b) ?? "")),
        }
      })
      .sort((a, b) => (a.key === "__unassigned__" ? 1 : b.key === "__unassigned__" ? -1 : a.name.localeCompare(b.name)))
  }, [boardTasks, memberById])

  /* ------------------------------------------------------- drag and drop */

  const handleColumnDrop = (status: string) => (e: ReactDragEvent) => {
    e.preventDefault()
    setDragOverStatus(null)
    if (readOnly) return
    const id = Number(e.dataTransfer.getData("text/plain"))
    if (!Number.isFinite(id)) return
    const task = tasks.find((t) => t.id === id)
    if (task) void moveTask(task, status)
  }

  /* ------------------------------------------------------------- render */

  if (loading) return <BoardSkeleton />

  if (loadError) {
    return (
      <div className="flex flex-col items-center gap-4 p-10 text-center">
        <p className="text-sm text-muted-foreground">{loadError}</p>
        <p className="text-sm text-muted-foreground">Your session may have expired.</p>
        <Link href="/login">
          <Button>Sign in again</Button>
        </Link>
        <Button
          variant="outline"
          onClick={() => {
            setLoading(true)
            load().catch((err: Error) => setLoadError(err.message)).finally(() => setLoading(false))
          }}
        >
          Retry
        </Button>
      </div>
    )
  }

  const renderCard = (t: TaskRow, draggable: boolean) => (
    <article
      key={t.id}
      draggable={draggable}
      onDragStart={
        draggable
          ? (e) => {
              e.dataTransfer.setData("text/plain", String(t.id))
              e.dataTransfer.effectAllowed = "move"
            }
          : undefined
      }
      className={cn(
        "group rounded-lg border bg-card p-2.5 shadow-sm transition-colors hover:border-primary/40",
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-default",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <button className="min-w-0 text-left text-sm font-medium leading-snug hover:underline" onClick={() => setDetailTask(t)}>
          {t.title}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 shrink-0 p-0 opacity-60 group-hover:opacity-100"
              aria-label={`Actions for ${t.title}`}
              onClick={(e) => e.stopPropagation()}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={() => setDetailTask(t)}>
              <Eye className="mr-2 h-4 w-4" /> View details
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openEdit(t)}>
              <Pencil className="mr-2 h-4 w-4" /> Edit card
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
              {readOnly ? "Read-only day" : "Move to"}
            </DropdownMenuLabel>
            {readOnly ? (
              <DropdownMenuItem disabled>
                <Lock className="mr-2 h-4 w-4" /> This day has not arrived
              </DropdownMenuItem>
            ) : (
              moveTargets(t).map((s) => (
                <DropdownMenuItem key={s} onClick={() => void moveTask(t, s)}>
                  <span className="mr-2 h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[s] }} />
                  {STATUS_LABEL[s]}
                </DropdownMenuItem>
              ))
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-red-600 focus:text-red-600"
              onClick={() => {
                setDetailTask(t)
                setConfirmDelete(true)
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {t.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t.description}</p>}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-2">
          <PriorityPill priority={t.priority} />
          <span className="tabular-nums">{t.storyPoints} pts</span>
          {t.dayInstance && isCadence(t.cadence) && (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
              {CADENCE_LABEL[t.cadence]}{boardDay.isToday ? " · today" : ""}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          {t.dueDate && (
            <span className={cn("tabular-nums", isOverdue(t) && "font-semibold text-red-500")}>{t.dueDate}</span>
          )}
          {t.assigneeId !== null && (
            <AvatarCircle name={memberById.get(t.assigneeId)?.name ?? `User ${t.assigneeId}`} avatar={memberById.get(t.assigneeId)?.avatar} size={20} />
          )}
        </div>
      </div>
      {tagList(t).length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {tagList(t)
            .slice(0, 4)
            .map((tag) => (
              <Badge key={tag} variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                {tag}
              </Badge>
            ))}
        </div>
      )}
    </article>
  )

  return (
    <div className="space-y-5 p-4 md:p-6">
      {/* 1 — Board header: sprint selector + new card + refresh */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Kanban board</h1>
          <p className="text-sm text-muted-foreground">
            {visibleTasks.length} of {tasks.length} cards
            {running.length === 0
              ? " · no active sprint"
              : running.length === 1
                ? ` · ${running[0].name} · ends ${running[0].endDate}`
                : ` · ${running.length} active sprints · next closes ${runningSummary.nextEnds}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={sprintFilter} onValueChange={setSprintFilter}>
            <SelectTrigger className={FILTER_TRIGGER} aria-label="Filter by sprint">
              <CalendarClock className="mr-1 h-4 w-4 text-muted-foreground" />
              <SelectValue placeholder="Sprint" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sprints</SelectItem>
              <SelectItem value="backlog">Backlog</SelectItem>
              {sprints.map((s) => (
                <SelectItem key={s.id} value={String(s.id)}>
                  {s.name}
                  {s.status === "active" ? " · active" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button className="h-8 text-xs" size="sm" onClick={() => openCreate()}>
            <Plus className="mr-1 h-4 w-4" /> New card
          </Button>
          <Button className="h-8 text-xs" size="sm" variant="ghost" onClick={refresh} disabled={refreshing}>
            <RefreshCw className={cn("mr-1 h-4 w-4", refreshing && "animate-spin")} /> Refresh
          </Button>
        </div>
      </div>

      {/* 1b — Day navigator: which day the board is drawing */}
      <Card className={cn(readOnly && "border-amber-500/40 bg-amber-500/5")}>
        <CardContent className={FILTER_BAR}>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              className="h-8 w-8 p-0"
              aria-label="Previous day"
              onClick={() => goToDay(shiftDays(boardDay.iso, -1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <DateField
              value={boardDay.iso}
              onChange={(iso) => goToDay(iso ?? todayIso)}
              className="h-8 w-auto text-xs"
              aria-label="Board day"
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8 w-8 p-0"
              aria-label="Next day"
              onClick={() => goToDay(shiftDays(boardDay.iso, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <Button
            size="sm"
            variant={boardDay.isToday ? "secondary" : "outline"}
            className="h-8 px-2.5 text-xs"
            aria-label="Jump to today"
            disabled={boardDay.isToday}
            onClick={() => goToDay(todayIso)}
          >
            Today
          </Button>
          <p aria-live="polite" className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight">
            {boardDayTitle(boardDay.iso, todayIso)}
          </p>
          {dayLoading ? (
            <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-label="Loading this day" />
          ) : readOnly ? (
            <Badge variant="outline" className="shrink-0 border-amber-500/50 text-[10px] text-amber-700 dark:text-amber-400">
              <Lock className="mr-1 h-3 w-3" /> Preview
            </Badge>
          ) : boardDay.relation === "past" ? (
            <Badge variant="outline" className="shrink-0 text-[10px]">
              <History className="mr-1 h-3 w-3" /> Past day
            </Badge>
          ) : null}
        </CardContent>
        {readOnly && (
          <p className="border-t border-amber-500/30 px-4 py-2 text-[11px] text-muted-foreground">
            Future days are a preview. Cards cannot be dragged or marked done here — come back on the day,
            or jump to Today. Editing a card&rsquo;s details still changes the task itself.
          </p>
        )}
      </Card>

      {/* 2 — WIP / capacity bar */}
      <Card>
        <CardContent className="space-y-4 p-4">
          {capacityMeter ? (
            <>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-base font-semibold">{capacityMeter.label}</p>
                    <Badge variant="secondary" className="capitalize">
                      {capacityMeter.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {capacityMeter.committed} pts committed · {capacityMeter.done} pts done ·{" "}
                    {capacityMeter.capacity > 0 ? `${capacityMeter.capacity} pts capacity` : "no capacity set"} ·{" "}
                    {capacityMeter.detail}
                  </p>
                </div>
                <Button asChild size="sm" variant="outline" className="shrink-0">
                  <Link href="/dashboard/sprints">
                    Sprints <ArrowRight className="ml-1 h-4 w-4" />
                  </Link>
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border bg-muted/20 p-3">
                  <p className="text-xl font-semibold tabular-nums">
                    {capacityMeter.capacityPct === null ? "—" : `${capacityMeter.capacityPct}%`}
                  </p>
                  <p className="text-[11px] text-muted-foreground">of capacity</p>
                </div>
                <div className="rounded-lg border bg-muted/20 p-3">
                  <p className="text-xl font-semibold tabular-nums">{capacityMeter.progressPct}%</p>
                  <p className="text-[11px] text-muted-foreground">done</p>
                </div>
                <div className="rounded-lg border bg-muted/20 p-3">
                  <p className="text-xl font-semibold tabular-nums">
                    {boardTasks.filter((t) => !isCompletedTaskStatus(t.dayInstance?.status ?? t.status)).length}
                  </p>
                  <p className="text-[11px] text-muted-foreground">open here</p>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>Overall sprint progress</span>
                  <span className="tabular-nums">{capacityMeter.progressPct}%</span>
                </div>
                <Progress
                  value={capacityMeter.fillPct}
                  className={cn("h-2", capacityMeter.overCapacity && "[&>div]:bg-red-500")}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {capacityMeter.rows.map((row) => {
                  const donePct = progressPct({ totalPoints: row.committed, donePoints: row.done })
                  return (
                    <div key={row.id} className="min-w-0 rounded-lg border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 text-sm font-medium leading-snug">{row.name}</p>
                        <Badge variant="outline" className="shrink-0 text-[10px]">
                          {donePct}%
                        </Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {row.done}/{row.committed} pts done · {row.capacity > 0 ? `${row.capacity} pts capacity` : "no capacity"}
                      </p>
                      <Progress value={donePct} className="mt-2 h-1.5" />
                      <p className="mt-2 text-[11px] text-muted-foreground">Closes {row.endDate}</p>
                    </div>
                  )
                })}
              </div>
            </>
          ) : (
            <EmptyNote>No active sprint — pick one above or plan one in the sprint board.</EmptyNote>
          )}
        </CardContent>
      </Card>

      {/* 3 — Card filters */}
      <Card>
        <CardContent className={FILTER_BAR}>
          <div className="flex items-center gap-1 rounded-md border p-0.5" role="group" aria-label="Board scope">
            <Button
              size="sm"
              variant={boardScope === "mine" ? "secondary" : "ghost"}
              className="h-8 px-2 text-xs"
              onClick={() => setBoardScope("mine")}
            >
              My board
            </Button>
            <Button
              size="sm"
              variant={boardScope === "workspace" ? "secondary" : "ghost"}
              className="h-8 px-2 text-xs"
              onClick={() => setBoardScope("workspace")}
            >
              Workspace
            </Button>
          </div>
          <div className={FILTER_SEARCH}>
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search cards…"
              aria-label="Search cards"
              className="h-8 pl-8 text-xs"
            />
          </div>
          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger className={FILTER_TRIGGER} aria-label="Filter by priority">
              <SelectValue placeholder="Priority" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All priorities</SelectItem>
              {PRIORITIES.map((p) => (
                <SelectItem key={p} value={p} className="capitalize">
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {boardScope === "workspace" ? (
            <Select value={assigneeFilter} onValueChange={setAssigneeFilter}>
              <SelectTrigger className={FILTER_TRIGGER} aria-label="Filter by assignee">
                <SelectValue placeholder="Assignee" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Everyone</SelectItem>
                <SelectItem value="none">Unassigned</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.id} value={String(m.id)}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <div className="ml-auto flex items-center gap-1 rounded-md border p-0.5" role="group" aria-label="View mode">
            <Button
              size="sm"
              variant={view === "board" ? "secondary" : "ghost"}
              className="h-8 px-2"
              onClick={() => setView("board")}
              aria-label="Board view"
            >
              <LayoutGrid className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              variant={view === "lanes" ? "secondary" : "ghost"}
              className="h-8 px-2"
              onClick={() => setView("lanes")}
              aria-label="Swimlane view, grouped by assignee"
            >
              <Users className="h-4 w-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 4 — Five-column board by status, HTML5 drag and drop */}
      {view === "board" ? (
        <div className={`${DASHBOARD_KPI_GRID} md:grid-cols-3 xl:grid-cols-5`}>
          {columns.map((col) => (
            <section
              key={col.status}
              aria-labelledby={`kanban-col-${col.status}`}
              className={cn(
                "flex min-h-40 flex-col rounded-xl border bg-muted/30 p-2 transition-colors",
                dragOverStatus === col.status && "border-primary/60 bg-muted/60",
              )}
              onDragOver={(e) => {
                e.preventDefault()
                e.dataTransfer.dropEffect = "move"
                if (dragOverStatus !== col.status) setDragOverStatus(col.status)
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverStatus(null)
              }}
              onDrop={handleColumnDrop(col.status)}
            >
              <header className="flex items-center justify-between gap-2 px-1 pb-2">
                <h2 id={`kanban-col-${col.status}`} className="flex items-center gap-1.5 text-sm font-semibold">
                  <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[col.status] }} />
                  {STATUS_LABEL[col.status]}
                </h2>
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="tabular-nums">{col.tasks.length} cards</span>
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px] tabular-nums">
                    {col.points} pts
                  </Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    onClick={() => openCreate(col.status)}
                    aria-label={`New card in ${STATUS_LABEL[col.status]}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </header>
              <div className="space-y-1 px-1 pb-2">
                <BoardWindowSegment
                  value={doneWindow}
                  onChange={goToWindow}
                  className="w-full justify-between"
                />
                {doneWindow === "day" ? (
                  <Tabs
                    value={String(weekdayIndex(boardDay.iso))}
                    onValueChange={(value) => goToDay(dayInMondayWeek(boardDay.iso, Number(value)))}
                    aria-label={`${STATUS_LABEL[col.status]} weekday filter`}
                  >
                    <TabsList className="grid h-8 w-full grid-cols-7 p-0.5">
                      {WEEKDAYS.map((day, index) => (
                        <TabsTrigger
                          key={day}
                          value={String(index)}
                          aria-label={day}
                          className="h-7 min-w-0 px-0 text-[10px]"
                        >
                          {day.slice(0, 3)}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                ) : null}
                {doneWindow === "week" ? (
                  <Tabs
                    value={String(monthWeek)}
                    onValueChange={(value) => {
                      const week = Number(value)
                      if (isMonthWeek(week)) goToDay(monthWeekBounds(boardDay.iso, week).from)
                    }}
                    aria-label={`${STATUS_LABEL[col.status]} week of month filter`}
                  >
                    <TabsList className="grid h-8 w-full grid-cols-4 p-0.5">
                      {MONTH_WEEKS.map((week) => {
                        const range = monthWeekBounds(boardDay.iso, week)
                        const start = Number(range.from.slice(-2))
                        const end = Number(range.to.slice(-2))
                        return (
                          <TabsTrigger
                            key={week}
                            value={String(week)}
                            aria-label={`Week ${week}, days ${start} through ${end}`}
                            className="h-7 min-w-0 px-0.5 text-[10px]"
                          >
                            Week {week}
                          </TabsTrigger>
                        )
                      })}
                    </TabsList>
                  </Tabs>
                ) : null}
                {doneWindow === "all" ? (
                  <Select
                    value={cardSort}
                    onValueChange={(value) => {
                      if (value === "latest" || value === "oldest") goToSort(value)
                    }}
                  >
                    <SelectTrigger className="h-8 w-full text-xs" aria-label={`Sort ${STATUS_LABEL[col.status]} cards`}>
                      <SelectValue placeholder="Sort by update date" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="latest">Latest updated</SelectItem>
                      <SelectItem value="oldest">Oldest updated</SelectItem>
                    </SelectContent>
                  </Select>
                ) : null}
              </div>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
                {col.status === DONE_COLUMN ? (
                  <>
                    {doneView.groups.map((group) => (
                      <div key={group.dayIso} className="flex flex-col gap-2">
                        <p className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {group.label} · {group.rows.length}
                        </p>
                        {group.rows.map((t) => renderCard(t, !readOnly))}
                      </div>
                    ))}
                    {doneView.undated.map((t) => renderCard(t, !readOnly))}
                  </>
                ) : (
                  col.tasks.map((t) => renderCard(t, !readOnly))
                )}
                {col.tasks.length === 0 && (
                  <p className="rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">
                    {readOnly ? "Nothing scheduled" : "Drop cards here"}
                  </p>
                )}
                {col.status === "todo" && notDueOnDay > 0 && (
                  <p className="px-1 pt-1 text-[11px] text-muted-foreground">
                    {notDueOnDay} {notDueOnDay === 1 ? "schedule" : "schedules"} not due on this day
                  </p>
                )}
                {col.status === DONE_COLUMN && donePayload?.window === doneWindow && (donePayload?.earlier ?? 0) > 0 && (
                  <p className="px-1 pt-1 text-[11px] text-muted-foreground">
                    {earlierDoneLabel(donePayload.earlier)} —{" "}
                    <button
                      type="button"
                      className="font-medium text-primary underline-offset-2 hover:underline"
                      onClick={() => goToWindow("all")}
                    >
                      Show all
                    </button>
                  </p>
                )}
              </div>
            </section>
          ))}
        </div>
      ) : (
        /* 5 — Swimlane view grouped by assignee */
        <div className="space-y-4">
          {lanes.map((lane) => (
            <Card key={lane.key}>
              <CardContent className="py-3">
                <div className="flex items-center gap-2 border-b pb-2">
                  <AvatarCircle name={lane.name} avatar={lane.avatar} size={24} />
                  <p className="text-sm font-semibold">{lane.name}</p>
                  <Badge variant="outline" className="ml-auto text-[10px] tabular-nums">
                    {lane.tasks.length} cards · {lane.points} pts
                  </Badge>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {lane.tasks.map((t) => (
                    <div key={t.id}>
                      {renderCard(t, false)}
                      <div className="mt-1">
                        <StatusPill status={boardStatus(t) ?? t.status} />
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
          {lanes.length === 0 && (
            <Card>
              <EmptyNote>No cards match these filters.</EmptyNote>
            </Card>
          )}
        </div>
      )}

      {/* 6 — At-risk strip (overdue or blocked) */}
      <Card className="border-l-4 border-l-red-500">
        <CardContent className="py-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-red-500" />
            <h2 className="text-sm font-semibold">At risk</h2>
            <Badge variant="destructive" className="text-[10px]">
              {atRisk.length}
            </Badge>
          </div>
          {atRisk.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {atRisk.slice(0, 10).map((t) => (
                <button
                  key={t.id}
                  className="flex items-center gap-2 rounded-md border border-red-200 bg-red-500/5 px-2 py-1 text-xs hover:border-red-400"
                  onClick={() => setDetailTask(t)}
                >
                  <span className="max-w-40 truncate font-medium">{t.title}</span>
                  {t.status === "blocked" ? (
                    <Badge variant="destructive" className="px-1 py-0 text-[10px]">
                      blocked
                    </Badge>
                  ) : (
                    <span className="font-semibold text-red-500">due {t.dueDate}</span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <EmptyNote>Nothing overdue or blocked — the board is healthy.</EmptyNote>
          )}
        </CardContent>
      </Card>

      {/* 7 — Cycle snapshot: priority donut per column */}
      <SectionCard title="Cycle snapshot" icon={<Flag className="h-4 w-4" />}>
        <div className={`${DASHBOARD_KPI_GRID} sm:grid-cols-3 xl:grid-cols-5`}>
          {columns.map((col) => {
            const data = PRIORITIES.map((p) => ({ name: p, value: col.tasks.filter((t) => t.priority === p).length })).filter(
              (d) => d.value > 0,
            )
            return (
              <div key={col.status} className="rounded-lg border p-2 text-center">
                <p className="text-xs font-semibold">{STATUS_LABEL[col.status]}</p>
                {data.length > 0 ? (
                  <>
                    <ResponsiveContainer width="100%" height={90}>
                      <PieChart>
                        <Pie data={data} dataKey="value" nameKey="name" innerRadius={20} outerRadius={36} paddingAngle={2}>
                          {data.map((d) => (
                            <Cell key={d.name} fill={PRIORITY_COLOR[d.name]} />
                          ))}
                        </Pie>
                        <Tooltip {...TOOLTIP_STYLE} />
                      </PieChart>
                    </ResponsiveContainer>
                    <p className="text-[10px] text-muted-foreground">
                      {data.map((d) => `${d.name}:${d.value}`).join(" · ")}
                    </p>
                  </>
                ) : (
                  <p className="py-8 text-[11px] text-muted-foreground">Empty</p>
                )}
              </div>
            )
          })}
        </div>
      </SectionCard>

      {/* 8-10 — My cards, activity and recently moved */}
      <div className={`${DASHBOARD_SECTION_GRID} md:grid-cols-2 lg:grid-cols-3`}>
      <SectionCard
        title={me ? `My cards (${myCards.length})` : "My cards"}
        icon={<Timer className="h-4 w-4" />}
        action={
          <Button asChild size="sm" variant="ghost" className="h-7 text-xs">
            <Link href="/dashboard/tasks">All tasks</Link>
          </Button>
        }
      >
        {myCards.length > 0 ? (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {myCards.slice(0, 14).map((t) => (
              <button
                key={t.id}
                className="flex w-48 shrink-0 flex-col gap-1 rounded-lg border bg-card p-2.5 text-left transition-colors hover:border-primary/40"
                onClick={() => setDetailTask(t)}
              >
                <span className="truncate text-sm font-medium">{t.title}</span>
                <span className="flex items-center justify-between">
                  <StatusPill status={boardStatus(t) ?? t.status} />
                  <span className="text-[11px] tabular-nums text-muted-foreground">{t.storyPoints} pts</span>
                </span>
                {t.dueDate && (
                  <span className={cn("text-[11px] text-muted-foreground", isOverdue(t) && "font-semibold text-red-500")}>
                    due {t.dueDate}
                  </span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <EmptyNote>Nothing assigned to you right now.</EmptyNote>
        )}
      </SectionCard>

        <SectionCard title="Activity" icon={<Activity className="h-4 w-4" />}>
          {taskFeed.length > 0 ? (
            <ul className="max-h-64 space-y-1 overflow-y-auto">
              {taskFeed.map((a) => (
                <li key={a.id} className="flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{a.title}</span>
                    {a.body && <span className="block truncate text-xs text-muted-foreground">{a.body}</span>}
                  </span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">{relativeTime(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No board activity yet. Status changes and assignments land here.</EmptyNote>
          )}
        </SectionCard>

        <SectionCard title="Recently moved (48h)" icon={<ArrowRight className="h-4 w-4" />}>
          {recentlyMoved.length > 0 ? (
            <ul className="divide-y">
              {recentlyMoved.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                  <button className="min-w-0 flex-1 truncate text-left text-sm hover:underline" onClick={() => setDetailTask(t)}>
                    {t.title}
                  </button>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusPill status={t.status} />
                    <span className="text-[10px] text-muted-foreground">{relativeTime(t.updatedAt as string)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>Nothing moved in the last 48 hours.</EmptyNote>
          )}
        </SectionCard>
      </div>

      {/* 11 — Board insights: throughput of completed cards per day */}
      <SectionCard title="Board insights · completions (7 days)" icon={<BarChart3 className="h-4 w-4" />}>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={throughput}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="label" tick={AXIS} />
            <YAxis tick={AXIS} width={26} allowDecimals={false} />
            <Tooltip {...TOOLTIP_STYLE} cursor={{ fill: "hsl(var(--muted))" }} />
            <Bar dataKey="done" name="Cards done" fill="hsl(var(--chart-pine))" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
        <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <CheckCheck className="h-3.5 w-3.5" />{" "}
            {/* The count comes from the windowed read, so the phrase has to name that window. */}
            {tasks.filter((t) => isCompletedTaskStatus(t.dayInstance?.status ?? t.status)).length} done{" "}
            {doneWindow === "week" ? `in week ${monthWeek}` : doneWindowPhrase(doneWindow, boardDay.isToday)}
          </span>
          <span className="flex items-center gap-1">
            <Timer className="h-3.5 w-3.5" /> {tasks.filter((t) => t.status === "blocked").length} blocked
          </span>
          <span className="flex items-center gap-1">
            <LayoutGrid className="h-3.5 w-3.5" /> {visibleTasks.filter((t) => t.status === "in_progress").length} in progress
          </span>
        </div>
      </SectionCard>

      {/* 12 — Footer links */}
      <Separator />
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 text-sm">
        <div className="flex gap-4">
          <Link href="/dashboard/tasks" className="text-muted-foreground underline-offset-4 hover:underline">
            Task list
          </Link>
          <Link href="/dashboard/sprints" className="text-muted-foreground underline-offset-4 hover:underline">
            Sprint board
          </Link>
          <Link href="/dashboard" className="text-muted-foreground underline-offset-4 hover:underline">
            Home dashboard
          </Link>
        </div>
        <p className="text-xs text-muted-foreground">Drag cards between columns, or use the ⋯ menu → “Move to” with the keyboard.</p>
      </div>

      {/* ---- card detail dialog ---- */}
      <Dialog open={detailTask !== null} onOpenChange={(o) => !o && setDetailTask(null)}>
        {detailTask && (
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="pr-8 text-base">{detailTask.title}</DialogTitle>
              <DialogDescription className="text-xs">
                Task #{detailTask.id}
                {detailTask.dueDate ? ` · due ${detailTask.dueDate}` : ""}
                {` · ${detailTask.sprintId ? sprintById.get(detailTask.sprintId)?.name ?? `sprint #${detailTask.sprintId}` : "backlog"}`}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <StatusPill status={boardStatus(detailTask) ?? detailTask.status} />
                <PriorityPill priority={detailTask.priority} />
                <Badge variant="outline">{detailTask.storyPoints} pts</Badge>
                {detailTask.assigneeId !== null && (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <AvatarCircle name={memberById.get(detailTask.assigneeId)?.name ?? `User ${detailTask.assigneeId}`} avatar={memberById.get(detailTask.assigneeId)?.avatar} size={20} />
                    {memberById.get(detailTask.assigneeId)?.name ?? `User ${detailTask.assigneeId}`}
                  </span>
                )}
              </div>
              <p className="whitespace-pre-wrap text-xs text-muted-foreground">{detailTask.description || "No description."}</p>
              {tagList(detailTask).length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {tagList(detailTask).map((tag) => (
                    <Badge key={tag} variant="secondary" className="text-[10px]">
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}
              {detailTask.updatedAt && (
                <p className="text-[11px] text-muted-foreground">Updated {relativeTime(detailTask.updatedAt)}</p>
              )}
              <div>
                <Label className="text-xs">
                  {readOnly
                    ? "Status — this day is a preview"
                    : detailTask.dayInstance
                      ? `Change the status for ${boardDayTitle(boardDay.iso, todayIso)}`
                      : "Change status"}
                </Label>
                <div className="mt-1 flex flex-wrap gap-1">
                  {allowedStatuses(detailTask).map((s) => (
                    <Button
                      key={s}
                      size="sm"
                      variant={boardStatus(detailTask) === s ? "default" : "outline"}
                      className="h-7 text-xs"
                      disabled={readOnly}
                      onClick={() => void moveTask(detailTask, s)}
                    >
                      {STATUS_LABEL[s]}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
            <DialogFooter className="flex gap-2 sm:justify-between">
              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-red-500">Delete permanently?</span>
                  <Button size="sm" variant="destructive" onClick={() => deleteTask(detailTask)}>
                    Confirm delete
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                    Keep
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="ghost" className="text-red-500" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                </Button>
              )}
              <Button size="sm" onClick={() => openEdit(detailTask)}>
                <Pencil className="mr-1 h-3.5 w-3.5" /> Edit card
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {/* ---- create/edit card dialog ---- */}
      <Dialog open={formOpen && draft !== null} onOpenChange={(o) => !o && setFormOpen(false)}>
        {draft && (
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>{draft.id ? `Edit card #${draft.id}` : "New card"}</DialogTitle>
              <DialogDescription>Assignees get a live notification in their bell feed.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="kf-title">Title</Label>
                <Input id="kf-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="What needs doing?" />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="kf-desc">Description</Label>
                <Textarea id="kf-desc" rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="kf-status">Status</Label>
                <p className="text-[10px] text-muted-foreground">
                  Where the card lands. This pick — not the column you pressed “+ New card” in — is
                  what the board and the tasks page both show.
                </p>
                <Select
                  value={draft.status}
                  onValueChange={(v) => setDraft({ ...draft, status: v })}
                >
                  <SelectTrigger id="kf-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {creatableStatusesFor(draft.cadence, STATUSES).map((s) => (
                      <SelectItem key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Priority</Label>
                <Select value={draft.priority} onValueChange={(v) => setDraft({ ...draft, priority: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p} className="capitalize">
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Assignee</Label>
                <Select value={String(draft.assigneeId)} onValueChange={(v) => setDraft({ ...draft, assigneeId: v === "" ? "" : Number(v) })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Assign to…" />
                  </SelectTrigger>
                  <SelectContent>
                    {members.map((m) => (
                      <SelectItem key={m.id} value={String(m.id)}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Sprint</Label>
                <Select value={String(draft.sprintId)} onValueChange={(v) => setDraft({ ...draft, sprintId: v === "" ? "" : Number(v) })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Backlog" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Backlog (none)</SelectItem>
                    {sprints.map((s) => (
                      <SelectItem key={s.id} value={String(s.id)}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="kf-due">Due date</Label>
                <DateField id="kf-due" allowWeekends value={draft.dueDate || null} onChange={(value) => setDraft({ ...draft, dueDate: value ?? "" })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="kf-points">Story points</Label>
                <Input
                  id="kf-points"
                  type="number"
                  min={0}
                  value={draft.storyPoints}
                  onChange={(e) => setDraft({ ...draft, storyPoints: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="kf-tags">Tags (comma separated)</Label>
                <Input id="kf-tags" value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder="frontend, bug" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="kf-cadence">Cadence</Label>
                <p className="text-[10px] text-muted-foreground">
                  Anything but one-off turns the card into a schedule: the board then shows one card
                  per day, and each day is completed on its own.
                </p>
                <Select
                  value={draft.cadence}
                  onValueChange={(v) =>
                    setDraft({
                      ...draft,
                      cadence: v as Cadence,
                      status: statusAfterCadenceChange(v, draft.status, STATUSES),
                      checklistItems: v === "one-off" ? [] : draft.checklistItems,
                    })
                  }
                >
                  <SelectTrigger id="kf-cadence">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CADENCES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {CADENCE_LABEL[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {draft.cadence !== "one-off" && (
                <div className="space-y-2 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">Checklist items</Label>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          checklistItems: [
                            ...draft.checklistItems,
                            { id: `item-${Date.now()}`, label: "", type: "yes-no-na" as const },
                          ],
                        })
                      }
                    >
                      <Plus className="mr-1 h-3 w-3" /> Add item
                    </Button>
                  </div>
                  {draft.checklistItems.length === 0 && (
                    <p className="text-xs text-muted-foreground">No checklist items. Add items to track recurring checks.</p>
                  )}
                  {draft.checklistItems.map((item, idx) => (
                    <div key={item.id} className="flex items-center gap-2">
                      <Input
                        className="h-8 text-xs"
                        value={item.label}
                        onChange={(e) => {
                          const updated = [...draft.checklistItems]
                          updated[idx] = { ...updated[idx], label: e.target.value }
                          setDraft({ ...draft, checklistItems: updated })
                        }}
                        placeholder={`Item ${idx + 1}`}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 w-8 p-0 text-red-500"
                        aria-label="Remove checklist item"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            checklistItems: draft.checklistItems.filter((_, i) => i !== idx),
                          })
                        }
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setFormOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={saveTask} disabled={saving}>
                {saving ? "Saving…" : draft.id ? "Save changes" : "Create card"}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}
