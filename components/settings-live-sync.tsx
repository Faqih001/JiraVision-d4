"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { createRealtimeClient, type SealedLiveQuery } from "@neon/realtime/client"
import { drizzleParsers } from "@neon/realtime-drizzle/client"
import { RealtimeProvider, useLiveQuery } from "@neon/realtime-react"
import { DEFAULT_SETTINGS } from "@/lib/settings/preferences"
import type { SettingsLiveRow } from "@/lib/neon-realtime"

export type SettingsLiveSnapshot = {
  profile: {
    id: number
    name: string
    email: string
    role: string
    avatar: string | null
    jobTitle: string | null
    department: string | null
    location: string | null
    bio: string | null
    language: string | null
    timezone: string | null
    emailVerified: boolean
    createdAt: string | Date | null
  }
  settings: Record<string, unknown>
}

type LiveStatus = "connecting" | "live" | "polling" | "error"
type Config = { sealed: SealedLiveQuery<SettingsLiveRow>; realtimeUrl: string }

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function fromLiveRow(row: SettingsLiveRow): SettingsLiveSnapshot {
  const preferences = objectValue(row.preferences)
  return {
    profile: {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      avatar: row.avatar,
      jobTitle: row.job_title,
      department: row.department,
      location: row.location,
      bio: row.bio,
      language: row.language,
      timezone: row.timezone,
      emailVerified: row.email_verified ?? false,
      createdAt: row.created_at,
    },
    settings: { ...DEFAULT_SETTINGS, ...objectValue(preferences.settings) },
  }
}

async function fetchSnapshot(): Promise<SettingsLiveSnapshot> {
  const [profileResponse, settingsResponse] = await Promise.all([
    fetch("/api/user/profile", { cache: "no-store" }),
    fetch("/api/settings", { cache: "no-store" }),
  ])
  if (profileResponse.status === 401 || settingsResponse.status === 401) {
    throw new Error("AUTH_REQUIRED")
  }
  if (!profileResponse.ok || !settingsResponse.ok) {
    throw new Error(`Settings refresh failed (${profileResponse.status}/${settingsResponse.status})`)
  }
  const [profileBody, settingsBody] = (await Promise.all([
    profileResponse.json(),
    settingsResponse.json(),
  ])) as [
    { success?: boolean; profile?: SettingsLiveSnapshot["profile"] },
    { success?: boolean; settings?: Record<string, unknown> },
  ]
  if (!profileBody.success || !profileBody.profile || !settingsBody.success || !settingsBody.settings) {
    throw new Error("Settings refresh returned an invalid response")
  }
  return { profile: profileBody.profile, settings: settingsBody.settings }
}

function PollingSync({
  onSnapshot,
  onStatus,
}: {
  onSnapshot: (snapshot: SettingsLiveSnapshot) => void
  onStatus: (status: LiveStatus) => void
}) {
  const router = useRouter()

  useEffect(() => {
    let cancelled = false
    const refresh = async () => {
      try {
        const snapshot = await fetchSnapshot()
        if (cancelled) return
        onSnapshot(snapshot)
        onStatus("polling")
      } catch (error) {
        if (cancelled) return
        if (error instanceof Error && error.message === "AUTH_REQUIRED") router.refresh()
        onStatus("error")
      }
    }

    void refresh()
    const interval = setInterval(() => void refresh(), 30_000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [onSnapshot, onStatus, router])

  return null
}

function LiveSubscription({
  sealed,
  onSnapshot,
  onStatus,
}: {
  sealed: Config["sealed"]
  onSnapshot: (snapshot: SettingsLiveSnapshot) => void
  onStatus: (status: LiveStatus) => void
}) {
  const lastSealed = useRef(sealed)
  const lastFetch = useRef(0)
  const backoffMs = useRef(5_000)

  const refreshQuery = useCallback(async () => {
    const now = Date.now()
    if (now - lastFetch.current < backoffMs.current) return lastSealed.current
    lastFetch.current = now

    try {
      const response = await fetch("/api/settings/live", { cache: "no-store" })
      if (response.status === 503) {
        backoffMs.current = Math.min(30_000, backoffMs.current * 2)
        return lastSealed.current
      }
      if (!response.ok) throw new Error(`Could not renew settings query (${response.status})`)
      const body = (await response.json()) as { sealed: Config["sealed"] }
      lastSealed.current = body.sealed
      backoffMs.current = 5_000
      return body.sealed
    } catch (error) {
      backoffMs.current = Math.min(30_000, backoffMs.current * 2)
      throw error
    }
  }, [])

  const { data, status } = useLiveQuery(sealed, { refreshQuery })

  useEffect(() => {
    if (data?.[0]) onSnapshot(fromLiveRow(data[0]))
  }, [data, onSnapshot])

  useEffect(() => {
    if (status === "live") onStatus("live")
    else if (status === "error") onStatus("error")
    else if (status === "stale" || status === "closed") onStatus("polling")
    else onStatus("connecting")
  }, [status, onStatus])

  return null
}

export function SettingsLiveSync({
  onSnapshot,
  onStatus,
}: {
  onSnapshot: (snapshot: SettingsLiveSnapshot) => void
  onStatus: (status: LiveStatus) => void
}) {
  const [config, setConfig] = useState<Config | null>(null)
  const [checked, setChecked] = useState(false)
  const [polling, setPolling] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch("/api/settings/live", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Realtime setup unavailable (${response.status})`)
        return (await response.json()) as { sealed: Config["sealed"]; realtimeUrl: string | null }
      })
      .then((body) => {
        if (cancelled) return
        if (!body.sealed || !body.realtimeUrl) throw new Error("Realtime settings are incomplete")
        setConfig({ sealed: body.sealed, realtimeUrl: body.realtimeUrl })
      })
      .catch(() => {
        if (!cancelled) {
          setPolling(true)
          onStatus("polling")
          retryTimer.current = setTimeout(() => {
            retryTimer.current = null
            setAttempt((value) => value + 1)
          }, 30_000)
        }
      })
      .finally(() => {
        if (!cancelled) setChecked(true)
      })
    return () => {
      cancelled = true
      if (retryTimer.current) clearTimeout(retryTimer.current)
    }
  }, [attempt, onStatus])

  const client = useMemo(() => {
    if (!config) return null
    return createRealtimeClient({ url: config.realtimeUrl, parsers: { ...drizzleParsers } })
  }, [config])

  const handleStatus = useCallback(
    (status: LiveStatus) => {
      onStatus(status)
      setPolling(status === "error" || status === "polling")
      if (status === "error" && !retryTimer.current) {
        retryTimer.current = setTimeout(() => {
          retryTimer.current = null
          setAttempt((value) => value + 1)
        }, 30_000)
      }
    },
    [onStatus],
  )

  if (!checked) return null
  if (!config || !client) {
    return <PollingSync onSnapshot={onSnapshot} onStatus={onStatus} />
  }

  return (
    <RealtimeProvider key={attempt} client={client}>
      <LiveSubscription sealed={config.sealed} onSnapshot={onSnapshot} onStatus={handleStatus} />
      {polling ? <PollingSync onSnapshot={onSnapshot} onStatus={onStatus} /> : null}
    </RealtimeProvider>
  )
}
