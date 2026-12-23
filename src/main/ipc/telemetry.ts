import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { IPC } from '@shared/ipc-channels'
import {
  BudgetConfigSchema,
  OtelConfigSchema,
  SummaryQuerySchema,
  type TelemetryResult
} from '@shared/telemetry'
import type { Telemetry } from '../telemetry/metrics'
import type { OtelExporter } from '../telemetry/otel'

const Prices = z.object({ json: z.string().max(200_000).nullable() })

/** Dashboard data and settings. Only our own window may ask or change anything. */
export function registerTelemetryIpc(
  tel: Telemetry,
  otel: OtelExporter,
  sessionId: () => string,
  getWindow: () => BrowserWindow | null
): void {
  const handle = (channel: string, fn: (arg: unknown) => unknown): void => {
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, arg: unknown) => {
      if (e.sender !== getWindow()?.webContents) throw new Error('untrusted sender')
      return fn(arg)
    })
  }
  const fail = (e: unknown): TelemetryResult => ({
    ok: false,
    error: e instanceof z.ZodError ? (e.issues[0]?.message ?? 'invalid') : String(e)
  })

  handle(IPC.telemetrySummary, (raw) => {
    const q = SummaryQuerySchema.parse(raw ?? {})
    return tel.summary(q.range, sessionId())
  })
  handle(IPC.telemetrySettings, () => ({ ...tel.settings(sessionId()), otelError: otel.lastError }))
  handle(IPC.telemetrySetBudget, (raw): TelemetryResult => {
    try {
      tel.setBudget(BudgetConfigSchema.parse(raw))
      return { ok: true }
    } catch (e) {
      return fail(e)
    }
  })
  handle(IPC.telemetrySetPrices, (raw): TelemetryResult => {
    try {
      const { json } = Prices.parse(raw)
      return tel.setPrices(json)
    } catch (e) {
      return fail(e)
    }
  })
  handle(IPC.telemetrySetOtel, (raw): TelemetryResult => {
    try {
      const cfg = OtelConfigSchema.parse(raw)
      tel.setOtel(cfg)
      otel.apply(cfg)
      return { ok: true }
    } catch (e) {
      return fail(e)
    }
  })
  handle(IPC.telemetryClear, () => tel.clear())
}
