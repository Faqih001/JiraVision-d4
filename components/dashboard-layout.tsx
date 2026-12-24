"use client"

import type React from "react"
import { useEffect, useRef, useState } from "react"
import { useRouter, usePathname } from "next/navigation"
import { useAuth } from "@/context/auth-context"
import { useSettings } from "@/hooks/use-settings"
import { cn } from "@/lib/utils"
import Link from "next/link"
import Image from "next/image"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import NotificationsBell from "@/components/notifications-bell"
import { AssistantPanel } from "@/components/assistant-panel"
import { GoogleTranslateSelect } from "@/components/layout/google-translate"
import { ThemeSwitch } from "@/components/theme-switch"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { OPEN_A11Y_EVENT } from "@/lib/accessibility"
import { Badge } from "@/components/ui/badge"
import {
  Accessibility,
  Activity,
  BarChart3,
  BookOpenCheck,
  Bot,
  Brain,
  Calendar,
  CalendarCheck,
  ChevronDown,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FileBarChart2,
  FileText,
  GanttChartSquare,
  Gamepad2,
  Heart,
  Ticket,
  Home,
  Inbox,
  LayoutDashboard,
  Layers,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Moon,
  Plug,
  Repeat,
  Search,
  Settings,
  Settings2,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  Sun,
  Target,
  TrendingUp,
  Upload,
  Users,
  X,
} from "lucide-react"
import { useTheme } from "next-themes"
import { useMobile } from "@/hooks/use-mobile"
import { CircleJVLoader } from "@/components/ui/loader"

/** Nav entries that can carry a live "N new" count. */
type BadgeKey = "activity" | "chat"

type NavItem = {
  title: string
  icon: React.ReactNode
  href: string
  active: boolean
  badge?: BadgeKey
}

type NavCategory = { title: string; items: NavItem[] }

const badgeCount = (count: number) => (count > 99 ? "99+" : String(count))

/** Account actions shown by the top-bar dropdown. */
function AccountMenuContent() {
  const { user, logout } = useAuth()
  // `theme` is the preference and is usually "system"; only resolvedTheme says what
  // the page actually looks like.
  const { resolvedTheme, setTheme } = useTheme()
  const isDark = resolvedTheme === "dark"

  return (
    <>
      <DropdownMenuLabel className="text-xs sm:text-sm">
        <span className="block truncate font-medium">{user?.name}</span>
        <span className="block truncate text-xs font-normal text-muted-foreground">{user?.email}</span>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild>
        <Link href="/" className="flex items-center">
          <Home className="mr-2 h-4 w-4" />
          <span className="text-sm">Home</span>
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <Link href="/dashboard/settings" className="flex items-center">
          <Settings className="mr-2 h-4 w-4" />
          <span className="text-sm">Settings</span>
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <Link href="/dashboard/billing" className="flex items-center">
          <CreditCard className="mr-2 h-4 w-4" />
          <span className="text-sm">Billing</span>
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => setTheme(isDark ? "light" : "dark")} className="flex items-center">
        {/* One icon, and it shows the mode the click is going to, not the one on screen. */}
        {isDark ? (
          <Sun className="mr-2 h-4 w-4" aria-hidden="true" />
        ) : (
          <Moon className="mr-2 h-4 w-4" aria-hidden="true" />
        )}
        <span className="text-sm">{isDark ? "Switch to light mode" : "Switch to dark mode"}</span>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={logout} className="flex items-center">
        <LogOut className="mr-2 h-4 w-4" />
        <span className="text-sm">Log out</span>
      </DropdownMenuItem>
    </>
  )
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const { user, isLoading, status, sessionReason, retrySession, logout } = useAuth()
  const { settings } = useSettings()
  const router = useRouter()
  const pathname = usePathname()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const isMobile = useMobile()
  const [sidebarUsesOverlay, setSidebarUsesOverlay] = useState(false)
  const sidebarIsCollapsed = sidebarCollapsed && !(sidebarUsesOverlay && mobileSidebarOpen)
  const [searchFocused, setSearchFocused] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const searchInputRef = useRef<HTMLInputElement>(null)
  // null while the first read is in flight (or failed) so a badge never claims zero.
  const [newCounts, setNewCounts] = useState<Record<BadgeKey, number | null>>({ activity: null, chat: null })
  // Set when a badge read came back 401: the browser is signed out, so the polling stops.
  const [sessionEnded, setSessionEnded] = useState(false)
  // Whether the member's pack has an opsConfig — gates the "My Operations" sidebar group.
  const [hasOpsConfig, setHasOpsConfig] = useState(false)

  useEffect(() => {
    const updateSidebarMode = () => setSidebarUsesOverlay(window.innerWidth < 1024)
    updateSidebarMode()
    window.addEventListener("resize", updateSidebarMode)
    return () => window.removeEventListener("resize", updateSidebarMode)
  }, [])

  // Toggle sidebar collapse
  const toggleSidebar = () => {
    setSidebarCollapsed(!sidebarCollapsed)
  }

  // Toggle mobile sidebar
  const toggleMobileSidebar = () => {
    setMobileSidebarOpen(!mobileSidebarOpen)
  }

  // Unread notifications and unread chat messages are the two stores with real
  // read-state, so they are the only items that can honestly say "new".
  useEffect(() => {
    if (!user || sessionEnded) return

    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    const read = async (url: string) => {
      try {
        const res = await fetch(url)
        if (res.status === 401) return { unauthorized: true, value: null }
        return { unauthorized: false, value: res.ok ? await res.json() : null }
      } catch {
        return { unauthorized: false, value: null }
      }
    }

    const load = async () => {
      const [notifications, chats] = await Promise.all([
        read("/api/notifications?limit=1"),
        read("/api/chat"),
      ])
      if (cancelled) return

      // 401 is terminal: this browser is signed out and another poll cannot change that. A 503
      // (the compute waking) or a dropped connection is not, and those keep polling.
      if (notifications.unauthorized || chats.unauthorized) {
        clearInterval(timer)
        setSessionEnded(true)
        router.refresh()
        return
      }

      const unread = notifications.value as { unreadCount?: number } | null
      const chatRows = chats.value as { unreadCount?: number }[] | null
      setNewCounts({
        activity: typeof unread?.unreadCount === "number" ? unread.unreadCount : null,
        chat: Array.isArray(chatRows)
          ? chatRows.reduce((sum, chat) => sum + (typeof chat.unreadCount === "number" ? chat.unreadCount : 0), 0)
          : null,
      })
    }

    void load()
    timer = setInterval(load, 30_000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [user, pathname, sessionEnded, router])

  // One-shot read: does the member's pack carry an opsConfig? Gates the sidebar group.
  useEffect(() => {
    if (!user || sessionEnded) return
    let cancelled = false
    fetch("/api/ops/pack")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return
        setHasOpsConfig(Boolean(json?.data?.hasOpsConfig))
      })
      .catch(() => {
        if (!cancelled) setHasOpsConfig(false)
      })
    return () => {
      cancelled = true
    }
  }, [user, sessionEnded])

  useEffect(() => {
    // Only a finished read that came back empty is a sign-out. `unavailable` means the database
    // did not answer, and bouncing on that is the fake 401 this path exists to stop.
    if (status === "ready" && !user) {
      const params = new URLSearchParams()
      const target = `${pathname}${window.location.search}`
      if (pathname && target !== "/dashboard") params.set("next", target)
      if (sessionReason) params.set("reason", sessionReason)
      const query = params.toString()
      router.push(query ? `/login?${query}` : "/login")
    }

    // Close mobile sidebar when changing routes
    setMobileSidebarOpen(false)

    // Auto-collapse sidebar on mobile
    if (isMobile) {
      setSidebarCollapsed(true)
    }
  }, [user, status, sessionReason, router, pathname, isMobile])

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener("keydown", focusSearch)
    return () => window.removeEventListener("keydown", focusSearch)
  }, [])

  if (status === "unavailable") {
    return (
      <div className="flex h-screen items-center justify-center px-6">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-semibold">Can&apos;t reach JiraVision right now</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your session could not be checked because the server did not answer. You have not been
            signed out — try again in a moment.
          </p>
          <Button className="mt-6" onClick={retrySession}>
            Try again
          </Button>
        </div>
      </div>
    )
  }

  if (isLoading || !user) {
    return (
      <div className="flex h-screen items-center justify-center">
        <CircleJVLoader size="md" showText={true} />
      </div>
    )
  }

  // Navigation categories
  const navCategories: NavCategory[] = [
    {
      title: "Main",
      items: [
        {
          title: "Dashboard",
          icon: <LayoutDashboard className="h-5 w-5" />,
          href: "/dashboard",
          active: pathname === "/dashboard",
        },
        {
          title: "Kanban Board",
          icon: <Layers className="h-5 w-5" />,
          href: "/dashboard/kanban",
          active: pathname === "/dashboard/kanban",
        },
        {
          title: "Sprints",
          icon: <Sprout className="h-5 w-5" />,
          href: "/dashboard/sprints",
          active: pathname === "/dashboard/sprints",
        },
        {
          title: "Tasks",
          icon: <ClipboardList className="h-5 w-5" />,
          href: "/dashboard/tasks",
          active: pathname === "/dashboard/tasks",
        },
        {
          title: "Tickets",
          icon: <Ticket className="h-5 w-5" />,
          href: "/dashboard/tickets",
          active: pathname === "/dashboard/tickets",
        },
        {
          title: "Work Log",
          icon: <CalendarCheck className="h-5 w-5" />,
          href: "/dashboard/worklog",
          active: pathname === "/dashboard/worklog",
        },
        {
          title: "Period Reports",
          icon: <FileText className="h-5 w-5" />,
          href: "/dashboard/reports-work",
          active: pathname === "/dashboard/reports-work",
        },
        {
          title: "Career",
          icon: <TrendingUp className="h-5 w-5" />,
          href: "/dashboard/career",
          active: pathname === "/dashboard/career" || pathname.startsWith("/dashboard/career/"),
        },
        {
          title: "Registers",
          icon: <ShieldCheck className="h-5 w-5" />,
          href: "/dashboard/registers",
          active: pathname === "/dashboard/registers",
        },
        {
          title: "Playbooks",
          icon: <BookOpenCheck className="h-5 w-5" />,
          href: "/dashboard/playbooks",
          active: pathname === "/dashboard/playbooks" || pathname.startsWith("/dashboard/playbooks"),
        },
        {
          title: "Agent",
          icon: <Bot className="h-5 w-5" />,
          href: "/dashboard/agent",
          active: pathname === "/dashboard/agent",
        },
        {
          title: "Backlog",
          icon: <Inbox className="h-5 w-5" />,
          href: "/dashboard/backlog",
          active: pathname === "/dashboard/backlog",
        },
      ],
    },
    ...(hasOpsConfig
      ? [
          {
            title: "My Operations",
            items: [
              {
                title: "Operations overview",
                icon: <Activity className="h-5 w-5" />,
                href: "/dashboard/ops",
                active: pathname === "/dashboard/ops",
              },
              {
                title: "Activity logs",
                icon: <FileText className="h-5 w-5" />,
                href: "/dashboard/ops/logs",
                active: pathname === "/dashboard/ops/logs",
              },
              {
                title: "KPIs",
                icon: <TrendingUp className="h-5 w-5" />,
                href: "/dashboard/ops/kpis",
                active: pathname === "/dashboard/ops/kpis",
              },
              {
                title: "Pack Reports",
                icon: <FileBarChart2 className="h-5 w-5" />,
                href: "/dashboard/ops/reports",
                active: pathname === "/dashboard/ops/reports",
              },
              {
                title: "Pack Playbooks",
                icon: <BookOpenCheck className="h-5 w-5" />,
                href: "/dashboard/ops/playbooks",
                active: pathname === "/dashboard/ops/playbooks",
              },
              {
                title: "Import document",
                icon: <Upload className="h-5 w-5" />,
                href: "/dashboard/ops/import",
                active: pathname === "/dashboard/ops/import",
              },
              {
                title: "Pack config",
                icon: <Settings2 className="h-5 w-5" />,
                href: "/dashboard/ops/config",
                active: pathname === "/dashboard/ops/config",
              },
            ],
          } satisfies NavCategory,
        ]
      : []),
    {
      title: "Planning",
      items: [
        {
          title: "Planner",
          icon: <GanttChartSquare className="h-5 w-5" />,
          href: "/dashboard/planner",
          active: pathname === "/dashboard/planner" || pathname.startsWith("/dashboard/planner/"),
        },
        {
          title: "Goals & OKRs",
          icon: <Target className="h-5 w-5" />,
          href: "/dashboard/goals",
          active: pathname === "/dashboard/goals",
        },
        {
          title: "Retrospectives",
          icon: <Repeat className="h-5 w-5" />,
          href: "/dashboard/retros",
          active: pathname === "/dashboard/retros",
        },
        {
          title: "Automation",
          icon: <Bot className="h-5 w-5" />,
          href: "/dashboard/automation",
          active: pathname === "/dashboard/automation",
        },
      ],
    },
    {
      title: "AI Features",
      items: [
        {
          title: "AI Scrum Master",
          icon: <Brain className="h-5 w-5" />,
          href: "/dashboard/ai-scrum-master",
          active: pathname === "/dashboard/ai-scrum-master",
        },
        {
          // The top-bar popover is the quick path on a wide screen and is hidden on mobile, so
          // this is the entry that works everywhere.
          title: "AI Assistant",
          icon: <Sparkles className="h-5 w-5" />,
          href: "/dashboard/assistant",
          active: pathname === "/dashboard/assistant" || pathname.startsWith("/dashboard/assistant/"),
        },
      ],
    },
    {
      title: "Team",
      items: [
        {
          title: "Team Wellbeing",
          icon: <Heart className="h-5 w-5" />,
          href: "/dashboard/team-wellbeing",
          active: pathname === "/dashboard/team-wellbeing",
        },
        {
          title: "Team Members",
          icon: <Users className="h-5 w-5" />,
          href: "/dashboard/team",
          active: pathname === "/dashboard/team",
        },
        {
          title: "Team Settings",
          icon: <SlidersHorizontal className="h-5 w-5" />,
          href: "/dashboard/team/settings",
          active: pathname === "/dashboard/team/settings",
        },
        {
          title: "Chat",
          icon: <MessageSquare className="h-5 w-5" />,
          href: "/dashboard/chat",
          active: pathname === "/dashboard/chat",
          badge: "chat",
        },
      ],
    },
    {
      title: "Metrics",
      items: [
        {
          title: "Gamification",
          icon: <Gamepad2 className="h-5 w-5" />,
          href: "/dashboard/gamification",
          active: pathname === "/dashboard/gamification",
        },
        {
          title: "Ethical Metrics",
          icon: <Shield className="h-5 w-5" />,
          href: "/dashboard/ethical-metrics",
          active: pathname === "/dashboard/ethical-metrics",
        },
        {
          title: "Analytics",
          icon: <BarChart3 className="h-5 w-5" />,
          href: "/dashboard/analytics",
          active: pathname === "/dashboard/analytics",
        },
        {
          title: "Report Builder",
          icon: <FileSpreadsheet className="h-5 w-5" />,
          href: "/dashboard/reports",
          active: pathname === "/dashboard/reports",
        },
        {
          title: "Activity",
          icon: <Activity className="h-5 w-5" />,
          href: "/dashboard/activity",
          active: pathname === "/dashboard/activity",
          badge: "activity",
        },
      ],
    },
    {
      title: "Applications",
      items: [
        {
          title: "Email",
          icon: <Mail className="h-5 w-5" />,
          href: "/dashboard/email",
          active: pathname === "/dashboard/email",
        },
        {
          title: "Calendar",
          icon: <Calendar className="h-5 w-5" />,
          href: "/dashboard/calendar",
          active: pathname === "/dashboard/calendar",
        },
        {
          title: "Billing",
          icon: <CreditCard className="h-5 w-5" />,
          href: "/dashboard/billing",
          active: pathname === "/dashboard/billing",
        },
        {
          title: "Integrations",
          icon: <Plug className="h-5 w-5" />,
          href: "/dashboard/integrations",
          active: pathname === "/dashboard/integrations",
        },
        {
          title: "Settings",
          icon: <Settings className="h-5 w-5" />,
          href: "/dashboard/settings",
          active: pathname === "/dashboard/settings",
        },
      ],
    },
  ]

  const activeCategory = navCategories.find((category) => category.items.some((item) => item.active))
  const activeNavItem = activeCategory?.items.find((item) => item.active)

  return (
    <div className="jv-dashboard-shell flex h-screen h-dvh gap-2 overflow-hidden p-2 sm:gap-3 sm:p-3">
      {/* Sidebar - Always visible on desktop, toggleable on mobile */}
      <aside
        className={cn(
          "jv-dashboard-sidebar fixed inset-y-2 left-2 z-50 flex h-[calc(100vh-1rem)] h-[calc(100dvh-1rem)] shrink-0 flex-col rounded-[1.25rem] border transition-all duration-300 ease-in-out lg:relative lg:inset-auto lg:h-full",
          mobileSidebarOpen && sidebarUsesOverlay
            ? "w-[min(18rem,calc(100vw-1rem))]"
            : sidebarIsCollapsed
              ? "w-[70px]"
              : "w-[250px]",
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-[calc(100%+0.5rem)] lg:translate-x-0",
        )}
      >
        {/* Sidebar Header */}
        <div className="jv-dashboard-sidebar-header flex h-16 items-center justify-between border-b px-4">
          <Link href="/dashboard" className="jv-dashboard-brand flex items-center gap-2">
            <div className={cn("rounded-xl bg-white/10 p-1 shadow-inner", sidebarIsCollapsed ? "mx-auto" : "")}>
              <Image 
                src="/jiravision_logo.png" 
                alt="JiraVision"
                width={32}
                height={32}
                className="rounded-lg object-contain"
                loading="eager"
              />
            </div>
            {!sidebarIsCollapsed && <span className="font-bold text-xl">JiraVision</span>}
          </Link>
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={toggleMobileSidebar}
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        {/* Sidebar Navigation */}
        <div className="jv-dashboard-nav flex-1 overflow-y-auto py-4">
          {navCategories.map((category, idx) => (
            <div key={idx} className={cn("mb-4", sidebarIsCollapsed ? "px-2" : "px-4")}>
              {!sidebarIsCollapsed && (
                <h3 className="jv-dashboard-nav-label mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.16em]">
                  {category.title}
                </h3>
              )}
              <ul className={cn("space-y-1", sidebarIsCollapsed && "border-t pt-2 first:border-t-0")}>
                {category.items.map((item, itemIdx) => {
                  const count = item.badge ? newCounts[item.badge] : null
                  return (
                    <li key={itemIdx}>
                      <Link
                        href={item.href}
                        className={cn(
                          "jv-dashboard-nav-link flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-all",
                          item.active && "is-active",
                          sidebarIsCollapsed && "justify-center px-0",
                        )}
                        aria-current={item.active ? "page" : undefined}
                        title={sidebarIsCollapsed ? item.title : undefined}
                      >
                        <div className="relative">
                          <span className="text-current">{item.icon}</span>
                          {sidebarIsCollapsed && count ? (
                            <Badge
                              aria-hidden="true"
                              className="absolute -right-2.5 -top-2 h-4 min-w-4 justify-center border-0 px-1 text-[10px] leading-none"
                            >
                              {badgeCount(count)}
                            </Badge>
                          ) : null}
                        </div>
                        <span className={cn(sidebarIsCollapsed && "sr-only")}>{item.title}</span>
                        {!sidebarIsCollapsed && count ? (
                          <Badge
                            aria-hidden="true"
                            className="ml-auto h-5 min-w-5 justify-center border-0 px-1.5 text-[11px] leading-none"
                          >
                            {badgeCount(count)}
                          </Badge>
                        ) : null}
                        {count ? <span className="sr-only">{`${count} new`}</span> : null}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>

        {/* Sidebar Footer */}
        <div className="jv-dashboard-sidebar-footer border-t p-4">
          {/* Below 768px the top bar has no room for the language dropdown, so the
              drawer carries it instead — and only one of the two is ever mounted. */}
          {isMobile && (
            <div className="mb-3 flex justify-center">
              <GoogleTranslateSelect />
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={() => void logout()}
            aria-label="Log out"
            title={sidebarIsCollapsed ? "Log out" : undefined}
            className={cn(
              "jv-dashboard-logout h-10 w-full justify-start gap-3 rounded-xl px-3",
              sidebarIsCollapsed && "justify-center px-0",
            )}
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className={cn("truncate", sidebarIsCollapsed && "sr-only")}>Log out</span>
          </Button>
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileSidebarOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 cursor-default bg-black/50 backdrop-blur-[2px] lg:hidden"
          onClick={toggleMobileSidebar}
          aria-label="Close navigation"
        />
      )}

      {/* Main Content */}
      <div className="jv-dashboard-main flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden sm:gap-3">
        {/* Top Navbar */}
        <header className="jv-dashboard-header sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-2 rounded-[1.25rem] border px-2.5 sm:gap-3 sm:px-4 lg:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <TooltipProvider delayDuration={250}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 rounded-xl"
                    onClick={sidebarUsesOverlay ? toggleMobileSidebar : toggleSidebar}
                    aria-label={sidebarUsesOverlay ? "Open sidebar" : sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                    aria-expanded={sidebarUsesOverlay ? mobileSidebarOpen : !sidebarCollapsed}
                  >
                    {sidebarUsesOverlay || sidebarCollapsed ? (
                      <Menu className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-5 w-5 -rotate-90" aria-hidden="true" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side={sidebarUsesOverlay ? "right" : "bottom"}>
                  {sidebarUsesOverlay
                    ? mobileSidebarOpen ? "Close navigation" : "Open navigation"
                    : sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <div className="hidden min-w-0 flex-col leading-tight xl:flex">
              <span className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                {activeCategory?.title ?? "Workspace"}
              </span>
              <span className="truncate text-sm font-semibold">
                {activeNavItem?.title ?? "Overview"}
              </span>
            </div>
            <form
              role="search"
              onSubmit={(event) => {
                event.preventDefault()
                const target = searchQuery.trim()
                router.push(
                  target ? `/dashboard/playbooks?q=${encodeURIComponent(target)}` : "/dashboard/playbooks",
                )
              }}
              className={cn(
                "jv-dashboard-search relative flex min-w-0 items-center transition-[width] duration-200",
                searchFocused
                  ? "w-[min(48vw,22rem)] sm:w-[min(42vw,25rem)] lg:w-[min(20vw,14rem)] xl:w-[min(30vw,22rem)]"
                  : "w-[min(40vw,18rem)] sm:w-[min(34vw,20rem)] lg:w-[min(20vw,13rem)] xl:w-[min(34vw,20rem)]",
              )}
            >
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search playbooks..."
                aria-label="Search playbooks"
                aria-keyshortcuts="Control+K Meta+K"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setSearchQuery("")
                    event.currentTarget.blur()
                  }
                }}
                className="jv-dashboard-search-input h-9 rounded-xl border border-border bg-muted/40 pl-9 pr-16 text-sm shadow-sm transition-colors placeholder:text-muted-foreground/80 hover:bg-muted/60 focus-visible:bg-background"
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setSearchQuery("")
                    searchInputRef.current?.focus()
                  }}
                  className="absolute right-10 flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
              <kbd className="pointer-events-none absolute right-2 hidden rounded border bg-background/80 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shadow-sm sm:inline-flex">
                ⌘K
              </kbd>
            </form>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2 lg:gap-2.5">
            {/*
              Tablet portrait (768-1023) is the tight row: the nav is a drawer so the bar has
              the whole viewport, but the language switch, assistant, bell and avatar all
              mount at once. The pill switch, the full language label and the name wait for
              lg; the icon switch takes the pill's place, not an extra stop.
            */}
            {!isMobile && <ThemeToggle className="h-9 w-9 lg:hidden" />}

            {!isMobile && <ThemeSwitch className="hidden lg:inline-flex" />}

            {!isMobile && <GoogleTranslateSelect className="w-[7.5rem] lg:w-auto" />}

            {!isMobile && <AssistantPanel />}

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(OPEN_A11Y_EVENT))}
              aria-label="Open accessibility menu"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card text-sm font-medium shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Accessibility className="h-4 w-4" aria-hidden="true" />
            </button>

            <NotificationsBell />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-9 gap-2 rounded-full border border-border bg-card px-1 hover:bg-muted sm:px-2"
                >
                  <Avatar className="h-7 w-7 border border-border sm:h-8 sm:w-8">
                    <AvatarImage src={user.avatar || "/placeholder.svg"} alt={user.name} />
                    <AvatarFallback>{user.name.charAt(0)}</AvatarFallback>
                  </Avatar>
                  <span className="hidden max-w-36 truncate text-sm lg:inline">{user.name}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 sm:w-60">
                <AccountMenuContent />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Page Content */}
        <main className="jv-dashboard-page min-h-0 min-w-0 flex-1 overflow-hidden rounded-[1.25rem] border bg-background shadow-sm">
          <div
            className={cn(
              "h-full rounded-[1.25rem]",
              pathname === "/dashboard/chat" ? "overflow-hidden" : "overflow-y-auto overflow-x-hidden",
            )}
            data-density={settings.density === "compact" ? "compact" : "comfortable"}
          >
            <div
              className={cn(
                "dashboard-content jv-dashboard-content w-full min-w-0",
                pathname === "/dashboard/chat"
                  ? "flex h-full min-h-0 flex-col overflow-hidden p-0"
                  : "px-3 pb-5 sm:px-4 lg:px-6",
                pathname === "/dashboard/settings"
                  ? "pt-2"
                  : pathname === "/dashboard/chat"
                    ? ""
                    : "pt-5",
              )}
            >
              {children}
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
