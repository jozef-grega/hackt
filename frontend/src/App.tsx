import { QueryClientProvider } from "@tanstack/react-query"
import { lazy, Suspense } from "react"
import { BrowserRouter, Route, Routes } from "react-router"
import { AppShell } from "@/components/AppShell"
import { createQueryClient } from "@/lib/queryClient"

const Dashboard = lazy(() => import("@/pages/Dashboard"))
const Explore = lazy(() => import("@/pages/Explore"))
const Ideas = lazy(() => import("@/pages/Ideas"))
const Instrument = lazy(() => import("@/pages/Instrument"))
const NotFound = lazy(() => import("@/pages/NotFound"))
const Portfolio = lazy(() => import("@/pages/Portfolio"))
const Settings = lazy(() => import("@/pages/Settings"))

const queryClient = createQueryClient()

function PageFallback() {
  return (
    <div aria-busy="true" className="grid gap-3 sm:grid-cols-3">
      <span className="sr-only">Loading…</span>
      <div aria-hidden className="h-34 animate-pulse rounded-lg border bg-card motion-reduce:animate-none" />
      <div aria-hidden className="h-34 animate-pulse rounded-lg border bg-card motion-reduce:animate-none" />
      <div aria-hidden className="h-34 animate-pulse rounded-lg border bg-card motion-reduce:animate-none" />
    </div>
  )
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Suspense fallback={<PageFallback />}><Dashboard /></Suspense>} />
        <Route path="ideas" element={<Suspense fallback={<PageFallback />}><Ideas /></Suspense>} />
        <Route path="explore" element={<Suspense fallback={<PageFallback />}><Explore /></Suspense>} />
        <Route path="instrument/:id" element={<Suspense fallback={<PageFallback />}><Instrument /></Suspense>} />
        <Route path="portfolio" element={<Suspense fallback={<PageFallback />}><Portfolio /></Suspense>} />
        <Route path="settings" element={<Suspense fallback={<PageFallback />}><Settings /></Suspense>} />
        <Route path="*" element={<Suspense fallback={<PageFallback />}><NotFound /></Suspense>} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  )
}
