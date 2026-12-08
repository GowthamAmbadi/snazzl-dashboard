// Test harness: runs the real Supabase migrations inside PGlite (in-process Postgres 17)
// and lets tests act as any user through the same `authenticated` role + JWT claim that
// Supabase uses, so row-level security is exercised exactly as in production.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

export type Db = PGlite;

export async function createDb(): Promise<Db> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(readFileSync(join(here, "supabase-shim.sql"), "utf8"));
  const dir = join(root, "supabase", "migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, file), "utf8"));
  }
  return db;
}

export interface NewUser {
  email: string;
  name?: string;
  superAdmin?: boolean;
  department?: string; // department id
  head?: boolean;
  finance?: boolean;
}

/** Creates an invitation and an auth user (as Supabase Auth would), returning the user id. */
export async function createUser(db: Db, u: NewUser): Promise<string> {
  await db.query(
    `insert into public.invitations (email, full_name, department_id, is_head, roles, make_super_admin)
     values ($1, $2, $3, $4, $5::public.app_role[], $6)`,
    [u.email, u.name ?? u.email.split("@")[0], u.department ?? null, u.head ?? false,
     u.finance ? "{finance}" : "{}", u.superAdmin ?? false],
  );
  const res = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, '{}') returning id`, [u.email]);
  return res.rows[0].id;
}

export async function createDepartment(
  db: Db, name: string, opts: { usesProjects?: boolean; kind?: string } = {}): Promise<string> {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const res = await db.query<{ id: string }>(
    `insert into public.departments (name, slug, uses_projects, kind) values ($1, $2, $3, $4) returning id`,
    [name, slug, opts.usesProjects ?? false, opts.kind ?? "standard"]);
  return res.rows[0].id;
}

/** A query interface that runs as a signed-in user (role `authenticated`, JWT sub = userId). */
export function as(db: Db, userId: string | null) {
  async function run<T>(sql: string, params: unknown[] = []) {
    await db.exec(userId ? "set role authenticated" : "set role anon");
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? ""]);
    try {
      return await db.query<T>(sql, params);
    } finally {
      await db.exec("reset role");
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
  }
  return {
    query: run,
    rows: async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
      (await run<T>(sql, params)).rows,
    /** Number of rows affected by an insert/update/delete. */
    affected: async (sql: string, params: unknown[] = []) => (await run(sql, params)).affectedRows ?? 0,
  };
}

/** Runs as the database owner (like the service role / migrations). */
export async function asOwner<T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows;
}

/** Runs as the server key (Supabase service_role: bypasses RLS, used only by server code). */
export async function asService<T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []) {
  await db.exec("set role service_role");
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
}
