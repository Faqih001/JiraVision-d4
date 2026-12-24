// Creates the email-verification token table. Additive-only; it does not alter existing rows.
// Run from the repo root with `npm run db:email-verification`.

import { readFileSync } from "node:fs"
import postgres from "postgres"

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8")
const match = env.match(/^DATABASE_URL="?([^"\n]+)"?/m)
if (!match) {
  console.error("DATABASE_URL not found in .env.local")
  process.exit(1)
}

const TABLE = "email_verification_tokens"
const INDEX = "email_verification_tokens_user_idx"
const CREATE_SQL = `
CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS email_verification_tokens_user_idx
  ON email_verification_tokens (user_id);
`

const sql = postgres(match[1], { max: 1 })
try {
  await sql.unsafe(CREATE_SQL)

  const [table] = await sql.unsafe(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '${TABLE}'`,
  )
  if (!table) throw new Error(`missing table: ${TABLE}`)

  const columns = await sql.unsafe(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${TABLE}'`,
  )
  const names = new Set(columns.map((column) => column.column_name))
  for (const required of ["user_id", "email", "token_hash", "expires_at", "created_at"]) {
    if (!names.has(required)) throw new Error(`missing column: ${required}`)
  }

  const [index] = await sql.unsafe(`SELECT indexname FROM pg_indexes WHERE indexname = '${INDEX}'`)
  if (!index) throw new Error(`missing index: ${INDEX}`)

  console.log(`table: ${TABLE}`)
  console.log(`index: ${INDEX}`)
  console.log("schema verified; no user rows were changed")
} catch (error) {
  console.error("Email-verification migration failed:", error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await sql.end({ timeout: 5 })
}
