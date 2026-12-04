import { render, screen } from "@testing-library/react"
import { lazy } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PageBoundary } from "@/components/PageBoundary"

afterEach(() => vi.restoreAllMocks())

describe("PageBoundary", () => {
  it("explains a failed chunk load and offers Reload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const Broken = lazy(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module: /assets/x.js")))
    render(<PageBoundary resetKey="/"><Broken /></PageBoundary>)
    expect(await screen.findByRole("alert")).toHaveTextContent(/app was updated/i)
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument()
  })

  it("shows a generic message for other render errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const Boom = () => { throw new Error("boom") }
    render(<PageBoundary resetKey="/"><Boom /></PageBoundary>)
    expect(await screen.findByRole("alert")).toHaveTextContent(/went wrong/i)
  })
})
