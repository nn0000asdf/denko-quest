import { type AuthEnv, sessionUser } from "./auth";

export interface ProfileEnv extends AuthEnv {
  DB?: D1Database;
}

type ProfileRow = {
  profile_json: string;
  updated_at: string;
  version: number;
};

const jsonHeaders = { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" };

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function validProfile(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const attempts = (value as { attempts?: unknown }).attempts;
  return attempts === undefined || (Array.isArray(attempts) && attempts.length <= 10_000);
}

async function currentRow(env: ProfileEnv, userId: string): Promise<ProfileRow | null> {
  return env.DB!.prepare("SELECT profile_json, version, updated_at FROM learning_profiles WHERE github_user_id = ?")
    .bind(userId)
    .first<ProfileRow>();
}

function rowPayload(row: ProfileRow | null) {
  if (!row) return { profile: null, version: 0, updatedAt: null };
  try {
    return { profile: JSON.parse(row.profile_json), version: row.version, updatedAt: row.updated_at };
  } catch {
    return { profile: null, version: row.version, updatedAt: row.updated_at };
  }
}

function conflict(row: ProfileRow | null): Response {
  return Response.json({ error: "Learning data changed on another device.", ...rowPayload(row) }, { status: 409, headers: jsonHeaders });
}

export async function handleProfileRequest(request: Request, env: ProfileEnv): Promise<Response | null> {
  const pathname = new URL(request.url).pathname;
  if (pathname !== "/api/sync/profile") return null;
  const user = await sessionUser(request, env);
  if (!user) return Response.json({ error: "GitHub login is required." }, { status: 401, headers: jsonHeaders });
  if (!env.DB) return Response.json({ error: "Cloud database is not configured yet." }, { status: 503, headers: jsonHeaders });

  if (request.method === "GET") {
    return Response.json({ ...rowPayload(await currentRow(env, user.id)), user }, { headers: jsonHeaders });
  }

  if (request.method === "DELETE") {
    if (!sameOrigin(request) || request.headers.get("x-denko-sync") !== "1") {
      return Response.json({ error: "This operation is not allowed." }, { status: 403, headers: jsonHeaders });
    }
    await env.DB.prepare("DELETE FROM learning_profiles WHERE github_user_id = ?").bind(user.id).run();
    return Response.json({ deleted: true }, { headers: jsonHeaders });
  }

  if (request.method === "PUT") {
    if (!sameOrigin(request) || request.headers.get("x-denko-sync") !== "1") {
      return Response.json({ error: "This operation is not allowed." }, { status: 403, headers: jsonHeaders });
    }
    const declaredSize = Number(request.headers.get("content-length") || 0);
    if (declaredSize > 1_000_000) return Response.json({ error: "Learning data is too large." }, { status: 413, headers: jsonHeaders });
    let body: { expectedVersion?: unknown; profile?: unknown };
    try {
      body = (await request.json()) as { expectedVersion?: unknown; profile?: unknown };
    } catch {
      return Response.json({ error: "Learning data could not be read." }, { status: 400, headers: jsonHeaders });
    }
    const expectedVersion = Number(body.expectedVersion);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0 || !validProfile(body.profile)) {
      return Response.json({ error: "Learning data is invalid." }, { status: 400, headers: jsonHeaders });
    }
    const serialized = JSON.stringify(body.profile);
    if (encoderSize(serialized) > 1_000_000) return Response.json({ error: "Learning data is too large." }, { status: 413, headers: jsonHeaders });

    const row = await currentRow(env, user.id);
    if ((row?.version || 0) !== expectedVersion) return conflict(row);

    const nextVersion = expectedVersion + 1;
    const updatedAt = new Date().toISOString();
    if (row) {
      const result = await env.DB.prepare(
        "UPDATE learning_profiles SET github_login = ?, profile_json = ?, version = ?, updated_at = ? WHERE github_user_id = ? AND version = ?",
      ).bind(user.login, serialized, nextVersion, updatedAt, user.id, expectedVersion).run();
      if (result.meta.changes !== 1) return conflict(await currentRow(env, user.id));
    } else {
      try {
        await env.DB.prepare(
          "INSERT INTO learning_profiles (github_user_id, github_login, profile_json, version, updated_at) VALUES (?, ?, ?, ?, ?)",
        ).bind(user.id, user.login, serialized, nextVersion, updatedAt).run();
      } catch {
        return conflict(await currentRow(env, user.id));
      }
    }
    return Response.json({ saved: true, version: nextVersion, updatedAt, user }, { headers: jsonHeaders });
  }

  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, PUT, DELETE" } });
}

function encoderSize(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}
