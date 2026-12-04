import { QueryClientProvider } from "@tanstack/react-query"
import { lazy } from "react"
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
const XtbCheck = lazy(() => import("@/pages/XtbCheck"))

const queryClient = createQueryClient()

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Dashboard />} />
        <Route path="ideas" element={<Ideas />} />
        <Route path="explore" element={<Explore />} />
        <Route path="instrument/:id" element={<Instrument />} />
        <Route path="portfolio" element={<Portfolio />} />
        <Route path="settings" element={<Settings />} />
        <Route path="setup/xtb" element={<XtbCheck />} />
        <Route path="*" element={<NotFound />} />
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
