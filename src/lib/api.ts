import { useAuth } from '@clerk/clerk-react'
import { useCallback, useEffect, useRef, useState } from 'react'

export type Api = <T>(path: string, body?: object) => Promise<T>

/** All server calls: attaches the Clerk token and turns failures into errors. */
export function useApi(): Api {
  const { getToken } = useAuth()
  const ref = useRef(getToken)
  useEffect(() => { ref.current = getToken })
  return useCallback(async <T,>(path: string, body?: object) => {
    const res = await fetch(`/api/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${await ref.current()}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || data === null) throw new Error(data?.error ?? `Request failed (${res.status})`)
    return data as T
  }, [])
}

/** GET with loading and error state. */
export function useLoad<T>(path: string) {
  const api = useApi()
  const [state, setState] = useState<{ path?: string; data?: T; error?: string }>({})
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let live = true
    api<T>(path)
      .then(data => { if (live) setState({ path, data }) })
      .catch((e: Error) => { if (live) setState({ path, error: e.message }) })
    return () => { live = false }
  }, [api, path, version])
  const reload = useCallback(() => setVersion(v => v + 1), [])
  return { data: state.data, error: state.error, loading: state.path !== path, reload }
}
