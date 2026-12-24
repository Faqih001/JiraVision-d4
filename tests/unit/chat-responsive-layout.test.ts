import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"

const repo = path.resolve(__dirname, "..", "..")
const chat = readFileSync(path.join(repo, "app/dashboard/chat/page.tsx"), "utf8")
const layout = readFileSync(path.join(repo, "components/dashboard-layout.tsx"), "utf8")

describe("responsive team chat layout", () => {
  it("fills the dashboard content area and scrolls the chat panes independently", () => {
    expect(chat).toContain('className="flex min-h-0 flex-1 flex-col gap-0 overflow-hidden"')
    expect(chat).toContain("min-h-0 flex-1 overflow-y-auto overscroll-contain")
    expect(layout).toContain('pathname === "/dashboard/chat" ? "overflow-hidden"')
    expect(layout).toContain('"flex h-full min-h-0 flex-col overflow-hidden p-0"')
  })

  it("uses a conversation-list layout on phones, two panes on tablets, and three panes on wide screens", () => {
    expect(chat).toContain("grid-cols-1 overflow-hidden md:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_340px]")
    expect(chat).toContain('selectedChat ? "hidden" : "flex"')
    expect(chat).toContain('selectedChat ? "flex" : "hidden md:flex"')
    expect(chat).toContain('aria-label="Back to conversations"')
  })

  it("keeps details and conversation controls available on touch layouts", () => {
    expect(chat).toContain('aria-label="Open chat details"')
    expect(chat).toContain('aria-label="Close chat details"')
    expect(chat).toContain("xl:hidden xl:group-hover:flex xl:group-focus-within:flex")
    expect(chat).toContain('aria-pressed={active}')
  })

  it("provides searchable emoji categories and inserts at the current cursor", () => {
    expect(chat).toContain('aria-label="Open emoji picker"')
    expect(chat).toContain('aria-label="Search emojis"')
    expect(chat).toContain('title="Recently used"')
    expect(chat).toContain('role="group"')
    expect(chat).toContain("textarea?.selectionStart")
    expect(chat).toContain("textarea?.selectionEnd")
    expect(chat).toContain("draft.slice(0, start)}${emoji}${draft.slice(end)")
  })

  it("keeps sending and multiline keyboard behavior accessible", () => {
    expect(chat).toContain('name="message"')
    expect(chat).toContain('aria-label={sending ? "Sending message" : "Send message"}')
    expect(chat).toContain('e.key === "Enter" && !e.shiftKey')
    expect(chat).toContain('placeholder={`Message ${selectedChat.name}…`}')
  })
})
