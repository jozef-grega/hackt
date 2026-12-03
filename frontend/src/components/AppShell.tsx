import type { ComponentType, ReactNode } from "react"
import { Link, Outlet, useLocation } from "react-router"
import { Inbox, LayoutDashboard, Moon, Settings2, Sun, Telescope, Wallet } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Disclaimer } from "@/components/Disclaimer"
import { FreshnessBadge } from "@/components/FreshnessBadge"
import { useDashboard, useSignals } from "@/hooks/queries"
import { useTheme } from "@/hooks/useTheme"
import { cn } from "@/lib/utils"

interface NavItem {
  to: string
  label: string
  icon: ComponentType<{ className?: string }>
  /** Extra path prefixes that count as this section (e.g. instrument pages belong to Explore). */
  also?: string[]
}

const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/ideas", label: "Ideas", icon: Inbox },
  { to: "/explore", label: "Explore", icon: Telescope, also: ["/instrument/"] },
  { to: "/portfolio", label: "Portfolio", icon: Wallet },
  { to: "/settings", label: "Settings", icon: Settings2 },
]

function isActive(item: NavItem, pathname: string): boolean {
  if (item.to === "/") return pathname === "/"
  return pathname === item.to || pathname.startsWith(`${item.to}/`)
    || (item.also ?? []).some((p) => pathname.startsWith(p))
}

function Logomark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <rect width="32" height="32" rx="8" className="fill-brass/15" />
      <path d="M7 22 L13 15 L17 18 L25 9" fill="none" className="stroke-brass" strokeWidth="2.6"
            strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="25" cy="9" r="2.2" className="fill-brass" />
    </svg>
  )
}

function Wordmark() {
  return (
    <Link to="/" className="flex items-center gap-2.5 rounded-md" aria-label="Advisor, go to dashboard">
      <Logomark className="size-8" />
      <span className="font-display text-lg font-semibold tracking-tight">Advisor</span>
    </Link>
  )
}

function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const next = theme === "dark" ? "light" : "dark"
  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      {theme === "dark" ? <Sun /> : <Moon />}
    </Button>
  )
}

function NewCount({ count, className }: { count: number; className?: string }) {
  if (!count) return null
  return (
    <span className={cn("tabular text-[0.6875rem] font-semibold text-brass", className)}
          aria-label={`${count} new`}>
      {count > 99 ? "99+" : count}
    </span>
  )
}

function SideNav({ pathname, newIdeas }: { pathname: string; newIdeas: number }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {NAV.map((item) => {
        const active = isActive(item, pathname)
        const Icon = item.icon
        return (
          <Link
            key={item.to}
            to={item.to}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
              active
                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
            )}
          >
            <span aria-hidden className={cn("absolute inset-y-2 left-0 w-[2px] rounded-full", active ? "bg-brass" : "bg-transparent")} />
            <Icon className={cn("size-4", active && "text-brass")} />
            <span className="flex-1">{item.label}</span>
            {item.to === "/ideas" && <NewCount count={newIdeas} />}
          </Link>
        )
      })}
    </nav>
  )
}

function BottomNav({ pathname, newIdeas }: { pathname: string; newIdeas: number }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-sidebar/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {NAV.map((item) => {
          const active = isActive(item, pathname)
          const Icon = item.icon
          return (
            <li key={item.to}>
              <Link
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-16 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium",
                  active ? "text-foreground" : "text-muted-foreground",
                )}
              >
                <span aria-hidden className={cn("absolute top-0 h-[2px] w-8 rounded-full", active ? "bg-brass" : "bg-transparent")} />
                <span className="relative">
                  <Icon className={cn("size-5", active && "text-brass")} />
                  {item.to === "/ideas" && newIdeas > 0 && (
                    <span aria-hidden className="absolute -top-0.5 -right-1 size-2 rounded-full bg-brass ring-2 ring-sidebar" />
                  )}
                </span>
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function ServerNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
      <p className="text-foreground">
        Can't reach the advisor server at 127.0.0.1:8000. Start it with <code className="font-medium">start.ps1</code>, then retry.
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>Retry</Button>
    </div>
  )
}

/** App frame: sidebar on desktop, top bar + bottom nav on mobile, freshness and disclaimer on every screen. */
export function AppShell({ children }: { children?: ReactNode }) {
  const { pathname } = useLocation()
  const dashboard = useDashboard()
  const newIdeas = useSignals("new").data?.length ?? 0
  const freshness = (
    <FreshnessBadge dataAsOf={dashboard.data?.data_as_of} sources={dashboard.data?.sources} />
  )

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">
        Skip to content
      </a>

      <aside className="hidden border-r bg-sidebar lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:gap-8 lg:px-3 lg:py-5">
        <div className="px-2"><Wordmark /></div>
        <SideNav pathname={pathname} newIdeas={newIdeas} />
        <div className="mt-auto flex flex-col gap-3 px-1">
          {dashboard.isSuccess && freshness}
          <div className="flex items-center justify-between pl-2 text-xs text-muted-foreground">
            <span>Prices in EUR unless labelled</span>
            <ThemeToggle />
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b bg-background/90 px-4 backdrop-blur-md lg:hidden">
        <Wordmark />
        <div className="flex min-w-0 items-center gap-1">
          {dashboard.isSuccess && (
            <FreshnessBadge compact dataAsOf={dashboard.data.data_as_of} sources={dashboard.data.sources} className="py-1" />
          )}
          <ThemeToggle />
        </div>
      </header>

      <div className="flex min-w-0 flex-col">
        <main id="main" className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-6 pb-8 sm:px-6 lg:px-10 lg:pt-10">
          {dashboard.isError && <ServerNotice onRetry={() => void dashboard.refetch()} />}
          {children ?? <Outlet />}
        </main>
        <footer className="mx-auto w-full max-w-6xl px-4 pb-24 sm:px-6 lg:px-10 lg:pb-8">
          <Disclaimer className="border-t pt-4" />
        </footer>
      </div>

      <BottomNav pathname={pathname} newIdeas={newIdeas} />
    </div>
  )
}
