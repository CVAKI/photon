/**
 * Some models print a tool call as their whole reply instead of calling it. Read it only when the reply is
 * nothing but that object and names a tool that was offered; it then passes the same checks as any call.
 */
export function textToolCall(
  text: string,
  offered: string[]
): { name: string; args: unknown } | null {
  const body = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')
  if (!body.startsWith('{') || !body.endsWith('}')) return null
  try {
    const v = JSON.parse(body) as { name?: unknown; arguments?: unknown }
    const args = v.arguments
    if (typeof v.name !== 'string' || !offered.includes(v.name)) return null
    if (!args || typeof args !== 'object' || Object.keys(v).length !== 2) return null
    return { name: v.name, args }
  } catch {
    return null
  }
}
