import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { FreshnessBadge } from "./FreshnessBadge"

const NOW = new Date("2026-12-03T12:00:00")

describe("FreshnessBadge", () => {
  it("shows fresh data with its date", () => {
    render(<FreshnessBadge dataAsOf="2026-12-02" now={NOW} />)
    const badge = screen.getByRole("status")
    expect(badge).toHaveAttribute("data-state", "fresh")
    expect(badge).toHaveTextContent("2. 12. 2026")
    expect(badge).not.toHaveTextContent(/stale/i)
  })

  it("shows stale styling when data is older than 5 days", () => {
    render(<FreshnessBadge dataAsOf="2026-11-27" now={NOW} />)
    const badge = screen.getByRole("status")
    expect(badge).toHaveAttribute("data-state", "stale")
    expect(badge).toHaveTextContent(/stale/i)
  })

  it("treats exactly 5 days old as still fresh", () => {
    render(<FreshnessBadge dataAsOf="2026-11-28" now={NOW} />)
    expect(screen.getByRole("status")).toHaveAttribute("data-state", "fresh")
  })

  it("shows no data when there is no data date", () => {
    render(<FreshnessBadge dataAsOf={null} now={NOW} />)
    const badge = screen.getByRole("status")
    expect(badge).toHaveAttribute("data-state", "stale")
    expect(badge).toHaveTextContent(/no data/i)
  })

  it("shows 'source failed' when the last failure is newer than the last success", () => {
    render(
      <FreshnessBadge
        dataAsOf="2026-12-02"
        now={NOW}
        sources={[
          { source: "yahoo", last_success: "2026-12-01T22:30:00", last_failure: "2026-12-02T22:30:00", last_error: "timeout" },
        ]}
      />,
    )
    const badge = screen.getByRole("status")
    expect(badge).toHaveAttribute("data-state", "failed")
    expect(badge).toHaveTextContent(/source failed/i)
    expect(badge).toHaveTextContent(/yahoo/i)
  })

  it("does not flag a source whose failure is older than its last success", () => {
    render(
      <FreshnessBadge
        dataAsOf="2026-12-02"
        now={NOW}
        sources={[
          { source: "yahoo", last_success: "2026-12-02T22:30:00", last_failure: "2026-11-30T22:30:00", last_error: null },
        ]}
      />,
    )
    expect(screen.getByRole("status")).toHaveAttribute("data-state", "fresh")
    expect(screen.queryByText(/source failed/i)).not.toBeInTheDocument()
  })

  it("flags a source that has failed and never succeeded", () => {
    render(
      <FreshnessBadge
        dataAsOf="2026-12-02"
        now={NOW}
        sources={[{ source: "stooq", last_success: null, last_failure: "2026-12-02T22:30:00", last_error: "403" }]}
      />,
    )
    expect(screen.getByRole("status")).toHaveAttribute("data-state", "failed")
  })

  describe("compact", () => {
    it("keeps the data date visible when stale", () => {
      render(<FreshnessBadge compact dataAsOf="2026-11-25" now={NOW} />)
      const badge = screen.getByRole("status")
      expect(badge).toHaveAttribute("data-state", "stale")
      expect(badge).toHaveTextContent(/stale/i)
      expect(badge).toHaveTextContent("25. 11. 2026")
    })

    it("keeps the data date visible when a source failed", () => {
      render(
        <FreshnessBadge
          compact
          dataAsOf="2026-12-02"
          now={NOW}
          sources={[{ source: "yahoo", last_success: null, last_failure: "2026-12-02T22:30:00", last_error: "timeout" }]}
        />,
      )
      const badge = screen.getByRole("status")
      expect(badge).toHaveTextContent(/source failed/i)
      expect(badge).toHaveTextContent("2. 12. 2026")
    })

    it("shows the date when fresh", () => {
      render(<FreshnessBadge compact dataAsOf="2026-12-02" now={NOW} />)
      expect(screen.getByRole("status")).toHaveTextContent("Data as of 2. 12. 2026")
    })
  })
})
