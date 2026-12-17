export default function Loading() {
  return (
    <div className="min-h-[60dvh] flex items-center justify-center" role="status" aria-label="Loading">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-foreground/20 border-t-primary" />
    </div>
  )
}
