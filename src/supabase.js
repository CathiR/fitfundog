import { createClient } from '@supabase/supabase-js'
import { loggedFetch } from './errorLog'

// Schreibzugriffe mitzählen (seit 110): Wird während einer Aktualisierung im Hintergrund etwas gespeichert,
// kann das Geladene schon veraltet sein. loadAll verwirft es dann, sonst verschwindet z. B. ein gerade gesetzter Haken.
const READ_RPC = /\/rpc\/get_user_emails$/
let writes = 0, running = 0
export const writeState = () => ({ writes, running })

async function appFetch(input, init) {
  const path = String(input?.url || input).split('?')[0]
  const isWrite = /\/(rest\/v1\/|auth\/v1\/user$)/.test(path) && !/^(GET|HEAD)$/i.test(init?.method || 'GET') && !READ_RPC.test(path) // auth/v1/user = neues Passwort
  if (!isWrite) return loggedFetch(input, init)
  writes++; running++
  try { return await loggedFetch(input, init) } finally { running-- }
}

// Gesperrter Browserspeicher (seit 110): createClient greift ungeschützt auf sessionStorage zu, die App bliebe weiß.
// Dann springt ein Ersatz im Arbeitsspeicher ein. localStorage bleibt gesperrt, das behandeln die Aufrufer selbst.
try { window.sessionStorage.getItem('_recovery') } catch {
  const mem = new Map()
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, String(v)) }, removeItem: (k) => { mem.delete(k) } } })
}

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  { global: { fetch: appFetch } }
)
