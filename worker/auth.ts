export interface AuthEnv {
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  OWNER_GITHUB_LOGIN?: string;
  PUBLIC_APP_URL?: string;
  SESSION_SECRET?: string;
}

export interface AuthenticatedUser {
  id: string;
  login: string;
}

const SESSION_COOKIE = "denko_session";
const OAUTH_COOKIE = "denko_oauth";
const THIRTY_DAYS = 60 * 60 * 24 * 30;
const encoder = new TextEncoder();

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function randomToken(size = 32): string {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

function parseCookies(request: Request): Map<string, string> {
  const result = new Map<string, string>();
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 1) continue;
    result.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
  }
  return result;
}

function cookie(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function appOrigin(request: Request, env: AuthEnv): string {
  return (env.PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function createSession(user: AuthenticatedUser, secret: string): Promise<string> {
  const payload = base64Url(encoder.encode(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + THIRTY_DAYS })));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload));
  return `${payload}.${base64Url(new Uint8Array(signature))}`;
}

export async function sessionUser(request: Request, env: AuthEnv): Promise<AuthenticatedUser | null> {
  if (!env.SESSION_SECRET) return null;
  const token = parseCookies(request).get(SESSION_COOKIE);
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(env.SESSION_SECRET), decodeBase64Url(signature), encoder.encode(payload));
    if (!valid) return null;
    const decoded = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as AuthenticatedUser & { exp: number };
    if (!decoded.id || !decoded.login || decoded.exp <= Math.floor(Date.now() / 1000)) return null;
    if (env.OWNER_GITHUB_LOGIN && decoded.login.toLowerCase() !== env.OWNER_GITHUB_LOGIN.toLowerCase()) return null;
    return { id: decoded.id, login: decoded.login };
  } catch {
    return null;
  }
}

function configurationError(env: AuthEnv): Response | null {
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.SESSION_SECRET && env.OWNER_GITHUB_LOGIN) return null;
  return Response.json({ error: "Cloud sync is not configured yet." }, { status: 503 });
}

async function beginLogin(request: Request, env: AuthEnv): Promise<Response> {
  const error = configurationError(env);
  if (error) return error;
  const state = randomToken();
  const verifier = randomToken(48);
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(verifier));
  const callback = `${appOrigin(request, env)}/api/auth/callback`;
  const authorization = new URL("https://github.com/login/oauth/authorize");
  authorization.searchParams.set("client_id", env.GITHUB_CLIENT_ID!);
  authorization.searchParams.set("redirect_uri", callback);
  authorization.searchParams.set("state", state);
  authorization.searchParams.set("code_challenge", base64Url(new Uint8Array(digest)));
  authorization.searchParams.set("code_challenge_method", "S256");
  authorization.searchParams.set("allow_signup", "false");
  authorization.searchParams.set("login", env.OWNER_GITHUB_LOGIN!);
  const response = Response.redirect(authorization.toString(), 302);
  response.headers.append("Set-Cookie", cookie(OAUTH_COOKIE, `${state}.${verifier}`, 600));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function finishLogin(request: Request, env: AuthEnv): Promise<Response> {
  const error = configurationError(env);
  if (error) return error;
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const saved = parseCookies(request).get(OAUTH_COOKIE) || "";
  const separator = saved.indexOf(".");
  const savedState = separator > 0 ? saved.slice(0, separator) : "";
  const verifier = separator > 0 ? saved.slice(separator + 1) : "";
  if (!code || !state || !savedState || !verifier || state !== savedState) {
    return Response.json({ error: "GitHub login could not be verified." }, { status: 400 });
  }

  const callback = `${appOrigin(request, env)}/api/auth/callback`;
  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "denko-quest" },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: callback,
      code_verifier: verifier,
    }),
  });
  const tokenResult = (await tokenResponse.json()) as { access_token?: string; error?: string };
  if (!tokenResponse.ok || !tokenResult.access_token) {
    return Response.json({ error: "GitHub login failed.", detail: tokenResult.error }, { status: 502 });
  }

  const userResponse = await fetch("https://api.github.com/user", {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${tokenResult.access_token}`, "User-Agent": "denko-quest", "X-GitHub-Api-Version": "2022-11-28" },
  });
  const githubUser = (await userResponse.json()) as { id?: number; login?: string };
  if (!userResponse.ok || !githubUser.id || !githubUser.login) {
    return Response.json({ error: "GitHub account could not be verified." }, { status: 502 });
  }
  if (githubUser.login.toLowerCase() !== env.OWNER_GITHUB_LOGIN!.toLowerCase()) {
    return Response.json({ error: "Cloud sync is restricted to the owner account." }, { status: 403 });
  }

  const session = await createSession({ id: String(githubUser.id), login: githubUser.login }, env.SESSION_SECRET!);
  const response = Response.redirect(`${appOrigin(request, env)}/?sync=connected`, 302);
  response.headers.append("Set-Cookie", cookie(SESSION_COOKIE, session, THIRTY_DAYS));
  response.headers.append("Set-Cookie", cookie(OAUTH_COOKIE, "", 0));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function handleAuthRequest(request: Request, env: AuthEnv): Promise<Response | null> {
  const pathname = new URL(request.url).pathname;
  if (pathname === "/api/auth/login" && request.method === "GET") return beginLogin(request, env);
  if (pathname === "/api/auth/callback" && request.method === "GET") return finishLogin(request, env);
  if (pathname === "/api/auth/me" && request.method === "GET") {
    const user = await sessionUser(request, env);
    return Response.json({ authenticated: !!user, user }, { headers: { "Cache-Control": "no-store" } });
  }
  if (pathname === "/api/auth/logout" && (request.method === "GET" || request.method === "POST")) {
    const response = Response.redirect(`${appOrigin(request, env)}/`, 302);
    response.headers.append("Set-Cookie", cookie(SESSION_COOKIE, "", 0));
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
  return null;
}
