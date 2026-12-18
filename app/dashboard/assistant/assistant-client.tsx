"use client"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { Bot, Check, Clock3, Loader2, Pencil, Plus, Send, Sparkles, Trash2, User, X } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "@/hooks/use-toast"

type WorkspaceAction = {
  entity: "task" | "worklog" | "deliverable"
  operation: "create" | "update" | "delete"
  id: number | null
  summary: string
  fields: Record<string, unknown>
}

type Thread = {
  id: string
  title: string | null
  scope: string
  createdAt: Date
  updatedAt: Date
  messageCount: number
}

type Message = {
  id: number
  threadId: string
  role: "user" | "assistant"
  content: string
  references: Array<{ kind: string; label: string; count: number }>
  tokens: number
  createdAt: Date
  action?: WorkspaceAction | null
}

const ACTION_FIELD_LABELS: Record<string, string> = {
  title: "Title",
  description: "Description",
  status: "Status",
  priority: "Priority",
  storyPoints: "Story points",
  dueDate: "Due date",
  startDate: "Start date",
  tags: "Tags",
  workedOn: "Date",
  kind: "Type",
  body: "Notes",
  discipline: "Discipline",
  minutes: "Minutes",
  taskId: "Task ID",
  deliverableId: "Deliverable ID",
  name: "Name",
  type: "Type",
  producedOn: "Produced on",
  link: "Link",
  evidence: "Evidence",
}

function displayActionValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Clear"
  if (Array.isArray(value)) return value.join(", ")
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

const STARTER_PROMPTS = [
  "What should I focus on this week?",
  "Create a task to prepare the sprint review",
  "Log 30 minutes on my current task today",
  "Summarize my recent deliverables",
]

export default function AssistantClient() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [threads, setThreads] = useState<Thread[]>([])
  const [currentThreadId, setCurrentThreadId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [isThreadsLoading, setIsThreadsLoading] = useState(true)
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState("")
  const [applyingActionFor, setApplyingActionFor] = useState<number | null>(null)

  const chatScrollAreaRef = useRef<HTMLDivElement>(null)
  const autoSentRef = useRef(false)

  // Load threads on mount
  useEffect(() => {
    loadThreads()
  }, [])

  // Load messages when thread changes
  useEffect(() => {
    if (currentThreadId) {
      loadThread(currentThreadId)
    }
  }, [currentThreadId])

  // Scroll to bottom on new messages
  useEffect(() => {
    const viewport = chatScrollAreaRef.current?.querySelector<HTMLDivElement>(
      "[data-radix-scroll-area-viewport]",
    )
    viewport?.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" })
  }, [messages, isLoading])

  const sendQuestion = useCallback(
    async (question: string) => {
      if (isLoading) return

      // Optimistically add user message
      const tempUserMessage: Message = {
        id: Date.now(),
        threadId: currentThreadId ?? "",
        role: "user",
        content: question,
        references: [],
        tokens: 0,
        createdAt: new Date(),
      }
      setMessages((prev) => [...prev, tempUserMessage])

      try {
        setIsLoading(true)
        const res = await fetch("/api/assistant/workspace", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question,
            threadId: currentThreadId ?? undefined,
          }),
        })

        const json = await res.json()
        if (!res.ok) {
          throw new Error(json.error || "Failed to get response")
        }

        // Add assistant message
        const assistantMessage: Message = {
          id: Date.now() + 1,
          threadId: json.data.threadId,
          role: "assistant",
          content: json.data.answer,
          references: json.data.references,
          tokens: 0,
          createdAt: new Date(),
          action: json.data.action ?? null,
        }
        setMessages((prev) => [...prev, assistantMessage])

        // Update thread ID if new
        if (!currentThreadId) {
          setCurrentThreadId(json.data.threadId)
        }

        // Reload threads to update list
        loadThreads()
      } catch (error) {
        console.error("Failed to send message:", error)
        toast({
          title: "Error",
          description: error instanceof Error ? error.message : "Failed to get response",
          variant: "destructive",
        })
        // Remove optimistic message on error
        setMessages((prev) => prev.filter((m) => m.id !== tempUserMessage.id))
      } finally {
        setIsLoading(false)
      }
    },
    [isLoading, currentThreadId],
  )

  // A deep link like /dashboard/assistant?q=... asks the question once, then
  // drops the param so a refresh does not re-ask it.
  useEffect(() => {
    const question = searchParams.get("q")?.trim()
    if (!question || autoSentRef.current) return
    autoSentRef.current = true
    router.replace("/dashboard/assistant", { scroll: false })
    void sendQuestion(question)
  }, [searchParams, sendQuestion, router])

  function handleSend() {
    const question = input.trim()
    if (!question) return
    setInput("")
    void sendQuestion(question)
  }

  async function loadThreads() {
    try {
      setIsThreadsLoading(true)
      const res = await fetch("/api/assistant/workspace/threads")
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load conversation threads")
      }
      setThreads(json.data.threads)
    } catch (error) {
      console.error("Failed to load threads:", error)
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to load conversation threads",
        variant: "destructive",
      })
    } finally {
      setIsThreadsLoading(false)
    }
  }

  async function loadThread(threadId: string) {
    try {
      setIsLoading(true)
      const res = await fetch(`/api/assistant/workspace/threads/${threadId}`)
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to load conversation")
      setMessages(json.data.messages)
    } catch (error) {
      console.error("Failed to load thread:", error)
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to load conversation",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }

  async function handleNewThread() {
    setCurrentThreadId(null)
    setMessages([])
    setInput("")
  }

  async function handleDeleteThread(threadId: string) {
    if (!confirm("Delete this conversation?")) return

    try {
      const res = await fetch(`/api/assistant/workspace/threads/${threadId}`, {
        method: "DELETE",
      })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to delete conversation")
      setThreads((prev) => prev.filter((t) => t.id !== threadId))
      if (currentThreadId === threadId) {
        handleNewThread()
      }
      toast({ title: "Conversation deleted" })
    } catch (error) {
      console.error("Failed to delete thread:", error)
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to delete conversation",
        variant: "destructive",
      })
    }
  }

  async function handleRenameThread(threadId: string) {
    const title = renameDraft.trim()
    if (!title) return

    try {
      const res = await fetch(`/api/assistant/workspace/threads/${threadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to rename conversation")
      setThreads((prev) => prev.map((thread) => thread.id === threadId ? { ...thread, title } : thread))
      setRenamingThreadId(null)
      setRenameDraft("")
    } catch (error) {
      console.error("Failed to rename thread:", error)
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to rename conversation",
        variant: "destructive",
      })
    }
  }

  async function handleConfirmAction(message: Message) {
    const action = message.action
    if (!action || applyingActionFor !== null) return

    const paths = {
      task: "/api/tasks",
      worklog: "/api/worklog/entries",
      deliverable: "/api/worklog/deliverables",
    }
    if (action.operation !== "create" && action.id === null) {
      toast({
        title: "Could not apply change",
        description: "The assistant did not identify a valid record to change.",
        variant: "destructive",
      })
      return
    }
    const basePath = paths[action.entity]
    const url = action.operation === "create" ? basePath : `${basePath}/${action.id}`
    const method = action.operation === "create" ? "POST" : action.operation === "update" ? "PUT" : "DELETE"

    try {
      setApplyingActionFor(message.id)
      const res = await fetch(url, {
        method,
        ...(action.operation !== "delete"
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(action.fields),
            }
          : {}),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || json.message || "The change could not be applied")
      }

      setMessages((prev) => prev.map((item) => item.id === message.id
        ? { ...item, content: `${item.content}\n\nConfirmed and applied: ${action.summary}`, action: null }
        : item))
      toast({ title: "Change applied", description: action.summary })
      await loadThreads()
    } catch (error) {
      console.error("Failed to apply assistant proposal:", error)
      toast({
        title: "Could not apply change",
        description: error instanceof Error ? error.message : "The change could not be applied",
        variant: "destructive",
      })
    } finally {
      setApplyingActionFor(null)
    }
  }

  function startRename(thread: Thread) {
    setRenamingThreadId(thread.id)
    setRenameDraft(thread.title ?? "")
  }

  function cancelRename() {
    setRenamingThreadId(null)
    setRenameDraft("")
  }

  return (
    <div className="container mx-auto max-w-7xl px-4 py-6">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/15">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Your work, in context</p>
            <h1 className="text-2xl font-semibold tracking-tight">AI Assistant</h1>
          </div>
        </div>
        <Button onClick={handleNewThread} className="gap-2">
          <Plus className="h-4 w-4" aria-hidden="true" />
          New conversation
        </Button>
      </header>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:h-[calc(100vh-12rem)] lg:grid-cols-[minmax(240px,300px)_minmax(0,1fr)] lg:gap-6">
        {/* Sidebar: Thread list */}
        <Card className="flex min-h-0 flex-col overflow-hidden border-border/70 bg-card/95 p-4 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold">History</h2>
              <p className="text-xs text-muted-foreground">Your conversations</p>
            </div>
            <span className="rounded-full bg-muted px-2 py-1 text-[11px] text-muted-foreground">
              {threads.length}
            </span>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            {isThreadsLoading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            ) : threads.length === 0 ? (
              <div className="rounded-xl border border-dashed p-4 text-center">
                <Clock3 className="mx-auto mb-2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm font-medium">Nothing here yet</p>
                <p className="mt-1 text-xs text-muted-foreground">Your chats will show up here.</p>
              </div>
            ) : (
              <div className="space-y-1.5 pr-2">
                {threads.map((thread) => (
                  <div
                    key={thread.id}
                    className={`group rounded-xl border p-2.5 transition-colors ${
                      currentThreadId === thread.id
                        ? "border-primary/30 bg-primary/5"
                        : "border-transparent hover:border-border hover:bg-muted/50"
                    }`}
                  >
                    {renamingThreadId === thread.id ? (
                      <form
                        className="flex items-center gap-1"
                        onSubmit={(event) => {
                          event.preventDefault()
                          void handleRenameThread(thread.id)
                        }}
                      >
                        <Input
                          autoFocus
                          value={renameDraft}
                          onChange={(event) => setRenameDraft(event.target.value)}
                          aria-label="Conversation name"
                          maxLength={100}
                          className="h-8 min-w-0 text-xs"
                        />
                        <Button type="submit" size="icon" variant="ghost" aria-label="Save conversation name" className="h-8 w-8 shrink-0">
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button type="button" size="icon" variant="ghost" aria-label="Cancel rename" onClick={cancelRename} className="h-8 w-8 shrink-0">
                          <X className="h-4 w-4" />
                        </Button>
                      </form>
                    ) : (
                      <div className="flex items-start gap-1">
                        <button
                          type="button"
                          className="min-w-0 flex-1 text-left"
                          onClick={() => setCurrentThreadId(thread.id)}
                        >
                          <span className="block truncate text-sm font-medium">{thread.title || "Untitled conversation"}</span>
                          <span className="mt-1 block text-xs text-muted-foreground">{thread.messageCount} messages</span>
                        </button>
                        <div className="flex shrink-0">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Rename ${thread.title || "conversation"}`}
                            onClick={() => startRename(thread)}
                            className="h-8 w-8 text-muted-foreground hover:text-foreground"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete ${thread.title || "conversation"}`}
                            onClick={() => handleDeleteThread(thread.id)}
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </Card>

        {/* Main: Chat interface */}
        <Card className="flex min-h-0 flex-col overflow-hidden border-border/70 bg-card/95 shadow-sm">
          <div className="flex items-center justify-between gap-4 border-b bg-muted/20 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Bot className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold">{currentThreadId ? "Conversation" : "New conversation"}</h2>
                <p className="text-xs text-muted-foreground">Tasks, work logs, and deliverables</p>
              </div>
            </div>
            <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Work data stays private to your account
            </span>
          </div>

          <ScrollArea ref={chatScrollAreaRef} className="min-h-0 flex-1 p-4">
            {messages.length === 0 ? (
              <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center py-8">
                <div className="mb-6 text-center">
                  <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/15">
                    <Sparkles className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-semibold">How can I help with your work?</h3>
                  <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                    Ask a question or request a change. I’ll show you a preview and wait for your confirmation before updating anything.
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <Button
                      key={prompt}
                      type="button"
                      variant="outline"
                      className="h-auto min-h-12 justify-start whitespace-normal rounded-xl px-3 py-2.5 text-left text-xs leading-relaxed"
                      disabled={isLoading}
                      onClick={() => void sendQuestion(prompt)}
                    >
                      {prompt}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={`flex gap-3 ${
                      message.role === "user" ? "justify-end" : "justify-start"
                    }`}
                  >
                    {message.role === "assistant" && (
                      <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary flex items-center justify-center">
                        <Bot className="h-4 w-4 text-primary-foreground" />
                      </div>
                    )}
                    <div
                      className={`max-w-[70%] rounded-lg p-3 ${
                        message.role === "user"
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted"
                      }`}
                    >
                      <p className="text-sm whitespace-pre-wrap">{message.content}</p>
                      {message.references && message.references.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-border/20">
                          <p className="text-xs opacity-70">
                            Sources:{" "}
                            {message.references
                              .map((ref) => `${ref.count} ${ref.label}`)
                              .join(", ")}
                          </p>
                        </div>
                      )}
                      {message.action && (
                        <div className={`mt-3 rounded-xl border p-3 ${
                          message.action.operation === "delete"
                            ? "border-destructive/30 bg-destructive/5"
                            : "border-primary/20 bg-primary/5"
                        }`}>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {message.action.operation} {message.action.entity} · confirmation required
                          </p>
                          <p className="mt-1 text-sm font-medium">{message.action.summary}</p>
                          {Object.entries(message.action.fields).length > 0 && (
                            <dl className="mt-2 space-y-1.5 border-t border-border/50 pt-2">
                              {Object.entries(message.action.fields).map(([field, value]) => (
                                <div key={field} className="flex items-start justify-between gap-3 text-xs">
                                  <dt className="shrink-0 text-muted-foreground">{ACTION_FIELD_LABELS[field] ?? field}</dt>
                                  <dd className="min-w-0 break-words text-right font-medium">{displayActionValue(value)}</dd>
                                </div>
                              ))}
                            </dl>
                          )}
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant={message.action.operation === "delete" ? "destructive" : "default"}
                              disabled={applyingActionFor !== null}
                              onClick={() => void handleConfirmAction(message)}
                              className="gap-1.5"
                            >
                              {applyingActionFor === message.id
                                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                : <Check className="h-3.5 w-3.5" />}
                              {applyingActionFor === message.id
                                ? "Applying…"
                                : message.action.operation === "delete"
                                  ? "Confirm delete"
                                  : "Confirm change"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={applyingActionFor !== null}
                              onClick={() => setMessages((prev) => prev.map((item) =>
                                item.id === message.id ? { ...item, action: null } : item,
                              ))}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                    {message.role === "user" && (
                      <div className="flex-shrink-0 w-8 h-8 rounded-full bg-muted flex items-center justify-center">
                        <User className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                ))}
                {isLoading && (
                  <div className="flex gap-3 justify-start">
                    <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary flex items-center justify-center">
                      <Bot className="h-4 w-4 text-primary-foreground" />
                    </div>
                    <div className="bg-muted rounded-lg p-3">
                      <div className="flex gap-1">
                        <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce [animation-delay:0ms]" />
                        <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce [animation-delay:150ms]" />
                        <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce [animation-delay:300ms]" />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </ScrollArea>

          <div className="border-t bg-muted/20 p-4">
            <p className="mb-2 text-[11px] text-muted-foreground">
              Changes are previewed first and only applied after you confirm.
            </p>
            <div className="flex gap-2">
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault()
                    handleSend()
                  }
                }}
                placeholder="Ask about your work..."
                aria-label="Ask about your work or request a change"
                disabled={isLoading}
                maxLength={2000}
                className="h-10 flex-1 rounded-xl"
              />
              <Button onClick={handleSend} disabled={isLoading || !input.trim()} className="h-10 gap-2 rounded-xl px-4">
                {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span className="hidden sm:inline">{isLoading ? "Thinking" : "Send"}</span>
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}
