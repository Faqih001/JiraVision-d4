import { Skeleton } from "@/components/ui/skeleton"

export default function ChatLoading() {
  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-hidden p-3 sm:p-4">
      <Skeleton className="h-8 w-48" />
      <div className="min-h-0 flex-1 space-y-3 overflow-hidden">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full sm:h-20" />
        ))}
      </div>
    </div>
  )
}
