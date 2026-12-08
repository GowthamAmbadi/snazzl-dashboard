import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";

// Google Calendar over plain HTTPS. Credentials come from server environment variables.
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.SUPABASE_SECRET_KEY);
}

export function redirectUri(): string {
  return `${env.siteUrl.replace(/\/$/, "")}/api/google/callback`;
}

export function buildAuthUrl(state: string, loginHint: string): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: `openid email ${CALENDAR_SCOPE}`,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    login_hint: loginHint,
    state,
  });
  if (env.companyDomain) p.set("hd", env.companyDomain);
  return `${AUTH_URL}?${p}`;
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...body }),
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok) throw new GoogleError(json.error_description || json.error || "Google sign-in failed", json.error);
  return json as { access_token: string; refresh_token?: string; id_token?: string; scope?: string };
}

export class GoogleError extends Error {
  constructor(message: string, public code?: string) { super(message); }
}

/** Exchanges the OAuth code. The id_token comes straight from Google over TLS, so decoding it is safe. */
export async function exchangeCode(code: string) {
  const t = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri() });
  const payload = t.id_token ? JSON.parse(Buffer.from(t.id_token.split(".")[1], "base64url").toString()) : {};
  return { refreshToken: t.refresh_token, email: String(payload.email ?? "").toLowerCase(), scope: t.scope ?? "" };
}

export async function storeConnection(userId: string, email: string, refreshToken: string, scope: string) {
  const { error } = await createAdminClient().rpc("store_google_connection", {
    p_user: userId, p_email: email, p_refresh_token: refreshToken, p_scopes: scope,
  });
  if (error) throw new Error(error.message);
}

/** A short-lived access token for the user (who must be the signed-in viewer). */
async function accessTokenFor(userId: string): Promise<string> {
  const { data, error } = await createAdminClient().rpc("google_refresh_token", { p_user: userId });
  if (error) throw new Error(error.message);
  if (!data) throw new GoogleError("Connect your Google Calendar first.", "not_connected");
  try {
    return (await tokenRequest({ refresh_token: data as string, grant_type: "refresh_token" })).access_token;
  } catch (e) {
    if (e instanceof GoogleError && e.code === "invalid_grant") {
      throw new GoogleError("Your Google Calendar connection has expired. Please reconnect it.", "not_connected");
    }
    throw e;
  }
}

export interface NewEvent {
  title: string;
  description: string;
  startIso: string;
  endIso: string;
  attendees: string[];
}

export async function createEvent(userId: string, ev: NewEvent) {
  const token = await accessTokenFor(userId);
  const res = await fetch(`${EVENTS_URL}?conferenceDataVersion=1&sendUpdates=all`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      summary: ev.title,
      description: ev.description,
      start: { dateTime: ev.startIso, timeZone: "Asia/Kolkata" },
      end: { dateTime: ev.endIso, timeZone: "Asia/Kolkata" },
      attendees: ev.attendees.map((email) => ({ email })),
      conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } },
      guestsCanSeeOtherGuests: true,
    }),
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok) throw new GoogleError(json.error?.message ?? "Google Calendar refused the event");
  const meet = json.hangoutLink ?? json.conferenceData?.entryPoints?.find((e: { entryPointType: string }) => e.entryPointType === "video")?.uri ?? null;
  return { id: json.id as string, meetLink: meet as string | null, calendarLink: (json.htmlLink as string) ?? null };
}

export async function deleteEvent(userId: string, eventId: string) {
  const token = await accessTokenFor(userId);
  const res = await fetch(`${EVENTS_URL}/${encodeURIComponent(eventId)}?sendUpdates=all`, {
    method: "DELETE", headers: { authorization: `Bearer ${token}` }, cache: "no-store",
  });
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    const json = await res.json().catch(() => ({}));
    throw new GoogleError(json.error?.message ?? "Google Calendar could not cancel the event");
  }
}
