import { QueryClientProvider } from "@tanstack/react-query"
import { BrowserRouter, Route, Routes } from "react-router"
import { AppShell } from "@/components/AppShell"
import { createQueryClient } from "@/lib/queryClient"
import Dashboard from "@/pages/Dashboard"
import Explore from "@/pages/Explore"
import Ideas from "@/pages/Ideas"
import Instrument from "@/pages/Instrument"
import NotFound from "@/pages/NotFound"
import Portfolio from "@/pages/Portfolio"
import Settings from "@/pages/Settings"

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
