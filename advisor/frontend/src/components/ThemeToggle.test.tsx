import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { ThemeToggle } from "./ThemeToggle"
import { setTheme } from "@/hooks/useTheme"

afterEach(() => act(() => setTheme("dark")))

describe("ThemeToggle", () => {
  it("keeps every toggle in agreement and applies the theme to the document", () => {
    render(<><ThemeToggle /><ThemeToggle /></>)
    const [first, second] = screen.getAllByRole("button")
    expect(first).toHaveAccessibleName("Switch to light theme")
    expect(second).toHaveAccessibleName("Switch to light theme")

    fireEvent.click(first)
    expect(second).toHaveAccessibleName("Switch to dark theme")
    expect(document.documentElement).not.toHaveClass("dark")
    expect(localStorage.getItem("advisor-theme")).toBe("light")

    fireEvent.click(second)
    expect(first).toHaveAccessibleName("Switch to light theme")
    expect(document.documentElement).toHaveClass("dark")
  })
})
