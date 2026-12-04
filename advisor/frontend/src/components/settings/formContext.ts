import { createContext, useContext } from "react"
import type { Settings } from "@/lib/types"

export type SettingKey = Exclude<keyof Settings, "risk_profile">

/** The edited settings: saved values with the unsaved draft on top, plus per-field problems. */
export interface SettingsForm {
  value: <K extends SettingKey>(key: K) => Settings[K]
  set: <K extends SettingKey>(key: K, value: Settings[K]) => void
  /** A field's own input couldn't be read (null clears it); saving is blocked while any remain. */
  setInvalid: (key: SettingKey, message: string | null) => void
  /** Client-side or server-side error for the field. */
  error: (key: SettingKey) => string | undefined
}

export const SettingsFormContext = createContext<SettingsForm | null>(null)

export function useSettingsForm(): SettingsForm {
  const form = useContext(SettingsFormContext)
  if (!form) throw new Error("useSettingsForm outside SettingsFormContext")
  return form
}

/**
 * Split PUT /settings's 422 detail ("key message; key message") into per-field messages.
 * Parts that don't start with a known key are returned as `rest`.
 */
export function splitSettingErrors(detail: string, known: Iterable<string>): { fields: Record<string, string>; rest: string[] } {
  const keys = new Set(known)
  const fields: Record<string, string> = {}
  const rest: string[] = []
  for (const part of detail.split("; ").map((p) => p.trim()).filter(Boolean)) {
    const key = /^([a-z0-9_]+)\s/.exec(part)?.[1]
    if (key && keys.has(key)) fields[key] = part.slice(key.length + 1)
    else rest.push(part)
  }
  return { fields, rest }
}
