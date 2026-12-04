import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Term, TermHint } from "@/components/Term"
import { GLOSSARY } from "@/lib/glossary"
import { DETECTOR_LABELS } from "@/lib/labels"

afterEach(() => vi.useRealTimers())

const bubble = () => screen.queryByRole("dialog")

describe("Term", () => {
  it("shows the term as a button and no bubble at first", () => {
    render(<p>Its <Term k="rsi">RSI</Term> is low</p>)
    expect(screen.getByRole("button", { name: "RSI" })).toHaveAttribute("aria-expanded", "false")
    expect(bubble()).toBeNull()
  })

  it("defaults its text to the glossary title", () => {
    render(<Term k="ter" />)
    expect(screen.getByRole("button", { name: GLOSSARY.ter.title })).toBeInTheDocument()
  })

  it("opens on click with the explanation, and closes on a second click", () => {
    render(<Term k="pe">P/E</Term>)
    const trigger = screen.getByRole("button", { name: "P/E" })
    fireEvent.click(trigger)
    const dialog = screen.getByRole("dialog", { name: GLOSSARY.pe.title })
    expect(dialog).toHaveTextContent(GLOSSARY.pe.body)
    expect(dialog).toHaveTextContent(GLOSSARY.pe.inApp)
    expect(trigger).toHaveAttribute("aria-expanded", "true")
    fireEvent.click(trigger)
    expect(bubble()).toBeNull()
  })

  it("closes on Escape and on a click elsewhere", async () => {
    // Radix starts listening for outside presses one tick after opening.
    const tick = () => act(() => new Promise((r) => setTimeout(r, 0)))
    render(<div><Term k="drawdown">Drawdown</Term><span>elsewhere</span></div>)
    fireEvent.click(screen.getByRole("button", { name: "Drawdown" }))
    await tick()
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(bubble()).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Drawdown" }))
    await tick()
    fireEvent.pointerDown(screen.getByText("elsewhere"))
    fireEvent.click(screen.getByText("elsewhere"))
    expect(bubble()).toBeNull()
  })

  it("is a real button, so Tab reaches it and Enter or Space opens it", () => {
    render(<Term k="ucits">UCITS</Term>)
    const trigger = screen.getByRole("button", { name: "UCITS" })
    expect(trigger.tagName).toBe("BUTTON")
    expect(trigger).toHaveAttribute("type", "button")
  })

  it("opens while a mouse hovers and closes when it leaves", () => {
    vi.useFakeTimers()
    render(<Term k="volume">Volume</Term>)
    const trigger = screen.getByRole("button", { name: "Volume" })
    fireEvent.pointerEnter(trigger, { pointerType: "mouse" })
    expect(bubble()).toBeNull() // waits a moment, so passing over it doesn't flash a bubble
    act(() => vi.advanceTimersByTime(300))
    expect(screen.getByRole("dialog", { name: GLOSSARY.volume.title })).toBeInTheDocument()
    fireEvent.pointerLeave(trigger, { pointerType: "mouse" })
    act(() => vi.advanceTimersByTime(200))
    expect(bubble()).toBeNull()
  })

  it("stays open after a click even when the mouse leaves", () => {
    vi.useFakeTimers()
    render(<Term k="lot">lot</Term>)
    const trigger = screen.getByRole("button", { name: "lot" })
    fireEvent.pointerEnter(trigger, { pointerType: "mouse" })
    act(() => vi.advanceTimersByTime(300))
    fireEvent.click(trigger)
    fireEvent.pointerLeave(trigger, { pointerType: "mouse" })
    act(() => vi.advanceTimersByTime(500))
    expect(screen.getByRole("dialog", { name: GLOSSARY.lot.title })).toBeInTheDocument()
  })

  it("doesn't open on touch hover, only on tap", () => {
    vi.useFakeTimers()
    render(<Term k="sma200">200-day average</Term>)
    fireEvent.pointerEnter(screen.getByRole("button"), { pointerType: "touch" })
    act(() => vi.advanceTimersByTime(500))
    expect(bubble()).toBeNull()
  })

  it("doesn't trigger the control it sits in", () => {
    const onClick = vi.fn()
    render(
      <div onClick={onClick}>
        <label><input type="checkbox" /> Show <Term k="cheapness">Cheapness</Term></label>
      </div>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Cheapness" }))
    expect(screen.getByRole("checkbox")).not.toBeChecked()
    expect(onClick).not.toHaveBeenCalled()
  })
})

describe("TermHint", () => {
  it("is a labelled help button that opens the same explanation", () => {
    render(<TermHint k="cheapness" />)
    fireEvent.click(screen.getByRole("button", { name: `What is ${GLOSSARY.cheapness.title}?` }))
    expect(screen.getByRole("dialog")).toHaveTextContent(GLOSSARY.cheapness.body)
  })
})

describe("glossary", () => {
  it("explains every detector the app can name", () => {
    for (const key of Object.keys(DETECTOR_LABELS)) expect(GLOSSARY).toHaveProperty(key)
  })

  it("has a title and a real explanation for every entry", () => {
    for (const entry of Object.values(GLOSSARY)) {
      expect(entry.title.trim()).not.toBe("")
      expect(entry.body.length).toBeGreaterThan(30)
    }
  })
})
