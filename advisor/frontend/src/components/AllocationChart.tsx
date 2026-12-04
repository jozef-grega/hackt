import { Cell, Pie, PieChart } from "recharts"
import { formatNumber, formatPct } from "@/lib/format"
import type { AllocationRow } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Term } from "@/components/Term"

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]
const SIZE = 168

function drift(row: AllocationRow): string {
  const pp = row.actual_pct - row.target_pct
  if (Math.abs(pp) < 0.05) return "on target"
  return `${pp > 0 ? "+" : "−"}${formatNumber(Math.abs(pp), 1)} pp`
}

interface AllocationChartProps {
  allocation: AllocationRow[]
  className?: string
}

/**
 * Core allocation per bucket: the thick outer ring is what you hold, the thin inner ring is the target.
 * The table beside it carries the same numbers, so the chart is never the only source.
 */
export function AllocationChart({ allocation, className }: AllocationChartProps) {
  const held = allocation.some((r) => r.actual_pct > 0)
  const rows = allocation.map((r, i) => ({ ...r, color: COLORS[i % COLORS.length] }))

  if (!rows.length) {
    return <p className={cn("text-sm text-muted-foreground", className)}>No buckets yet. Set a target allocation in Settings.</p>
  }

  return (
    <div className={cn("flex flex-col items-center gap-5 sm:flex-row lg:flex-col", className)}>
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
        <PieChart width={SIZE} height={SIZE} aria-hidden>
          <Pie data={rows} dataKey="target_pct" nameKey="name" innerRadius={46} outerRadius={52}
               startAngle={90} endAngle={-270} stroke="none" paddingAngle={1.5} isAnimationActive={false}>
            {rows.map((r) => <Cell key={r.bucket_key} fill={r.color} fillOpacity={held ? 0.55 : 0.9} />)}
          </Pie>
          {held && (
            <Pie data={rows} dataKey="actual_pct" nameKey="name" innerRadius={58} outerRadius={80}
                 startAngle={90} endAngle={-270} stroke="var(--card)" strokeWidth={2} isAnimationActive={false}>
              {rows.map((r) => <Cell key={r.bucket_key} fill={r.color} />)}
            </Pie>
          )}
        </PieChart>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-xs text-muted-foreground">{held ? "Core" : "Target"}</span>
          <span className="font-display text-sm font-semibold">{held ? "vs target" : "only"}</span>
        </div>
      </div>

      <table className="w-full text-sm">
        <caption className="sr-only">Core allocation, actual against target</caption>
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th scope="col" className="pb-1.5 font-medium"><Term k="bucket">Bucket</Term></th>
            <th scope="col" className="pb-1.5 pl-3 text-right font-medium">Actual</th>
            <th scope="col" className="pb-1.5 pl-3 text-right font-medium"><Term k="allocation_target">Target</Term></th>
            <th scope="col" className="pb-1.5 pl-3 text-right font-medium"><Term k="drift">Drift</Term></th>
          </tr>
        </thead>
        <tbody className="tabular">
          {rows.map((r) => (
            <tr key={r.bucket_key} className="border-t">
              <th scope="row" className="py-2 pr-2 text-left font-medium">
                <span className="flex items-center gap-2">
                  <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: r.color }} />
                  {r.name}
                </span>
              </th>
              <td className="py-2 text-right whitespace-nowrap">{held ? formatPct(r.actual_pct) : "—"}</td>
              <td className="py-2 pl-3 text-right whitespace-nowrap text-muted-foreground">{formatPct(r.target_pct, { digits: Number.isInteger(r.target_pct) ? 0 : 1 })}</td>
              <td className="py-2 pl-3 text-right whitespace-nowrap text-muted-foreground">{held ? drift(r) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
