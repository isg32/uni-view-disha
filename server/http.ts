export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

/** Wraps a handler: no CORS headers (same origin only), errors never leak internals. */
export function handle(fn: (req: Request, url: URL) => Promise<Response>) {
  return async (req: Request) => {
    try {
      return await fn(req, new URL(req.url, 'http://localhost'))
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status)
      console.error(err)
      return json({ error: 'Server error' }, 500)
    }
  }
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  const data = await req.json().catch(() => null)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Invalid JSON body')
  return data as Record<string, unknown>
}

export function str(v: unknown, field: string, max = 200): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpError(400, `Invalid ${field}`)
  return v.trim()
}

export function int(v: unknown, field: string): number {
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1 || n > 2_000_000_000) throw new HttpError(400, `Invalid ${field}`)
  return n
}
