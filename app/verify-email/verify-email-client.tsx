"use client"

import { useState } from "react"
import Link from "next/link"
import { CheckCircle2, MailCheck } from "lucide-react"
import { Button } from "@/components/ui/button"

type Result = { state: "ready" | "verifying" | "verified" | "error"; message?: string }

export default function VerifyEmailClient({ token }: { token: string }) {
  const [result, setResult] = useState<Result>(
    token ? { state: "ready" } : { state: "error", message: "This verification link is missing its token." },
  )

  const confirmEmail = async () => {
    setResult({ state: "verifying" })
    try {
      const response = await fetch("/api/auth/email-verification/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      })
      const body = (await response.json()) as { success?: boolean; message?: string }
      if (!response.ok || !body.success) {
        setResult({ state: "error", message: body.message ?? "This verification link could not be confirmed." })
        return
      }
      setResult({ state: "verified", message: body.message })
    } catch {
      setResult({ state: "error", message: "Could not verify your email right now. Try again shortly." })
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          {result.state === "verified" ? (
            <CheckCircle2 className="h-6 w-6 text-emerald-600" />
          ) : (
            <MailCheck className="h-6 w-6 text-primary" />
          )}
        </div>
        <h1 className="text-xl font-semibold">
          {result.state === "verified" ? "Email confirmed" : "Confirm your email"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {result.state === "error"
            ? result.message
            : result.state === "verified"
              ? result.message
              : "Confirm the current email address on your JiraVision account. The link can only be used once."}
        </p>
        {result.state === "ready" || result.state === "verifying" ? (
          <Button className="mt-6 w-full" onClick={() => void confirmEmail()} disabled={result.state === "verifying"}>
            {result.state === "verifying" ? "Verifying…" : "Confirm email address"}
          </Button>
        ) : (
          <Button asChild className="mt-6 w-full">
            <Link href="/dashboard/settings">Return to settings</Link>
          </Button>
        )}
      </section>
    </main>
  )
}
