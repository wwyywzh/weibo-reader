import type { Context, Next } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { AppEnv } from "./env";
import { getSetting, setSetting } from "./db/queries";

const SESSION_COOKIE_NAME = "weibo_reader_session";
const PASSWORD_HASH_KEY = "auth_password_hash";
const SESSION_SECRET_FALLBACK_KEY = "session_secret_fallback";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const PBKDF2_ITERATIONS = 100_000;

interface SessionPayload {
  v: 1;
  iat: number;
  exp: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + "=".repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function constantTimeEqualStrings(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(hashA, hashB);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPasswordHash(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000) {
    return false;
  }
  const salt = hexToBytes(parts[2]);
  const expectedBytes = hexToBytes(parts[3]);
  if (salt.length === 0 || expectedBytes.length !== 32) return false;

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations,
    },
    keyMaterial,
    256
  );
  return crypto.subtle.timingSafeEqual(derivedBits, expectedBytes);
}

async function getSessionSecret(env: AppEnv): Promise<string> {
  if (env.SESSION_SECRET && env.SESSION_SECRET.trim().length > 0) {
    return env.SESSION_SECRET.trim();
  }
  const stored = await getSetting(env.DB, SESSION_SECRET_FALLBACK_KEY);
  if (stored && stored.length >= 32) {
    return stored;
  }
  const random = new Uint8Array(32);
  crypto.getRandomValues(random);
  const generated = bytesToHex(random);
  await setSetting(env.DB, SESSION_SECRET_FALLBACK_KEY, generated);
  return generated;
}

async function hmacSign(data: string, secret: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", key, encoder.encode(data));
}

export async function isAuthInitialized(env: AppEnv): Promise<{
  initialized: boolean;
  usesEnvPassword: boolean;
}> {
  const usesEnvPassword = Boolean(env.ACCESS_PASSWORD && env.ACCESS_PASSWORD.length > 0);
  if (usesEnvPassword) {
    return { initialized: true, usesEnvPassword: true };
  }
  const hash = await getSetting(env.DB, PASSWORD_HASH_KEY);
  return { initialized: Boolean(hash), usesEnvPassword: false };
}

export async function setupInitialPassword(env: AppEnv, password: string): Promise<void> {
  const state = await isAuthInitialized(env);
  if (state.initialized) {
    throw new Error("ALREADY_INITIALIZED");
  }
  const hash = await hashPassword(password);
  await setSetting(env.DB, PASSWORD_HASH_KEY, hash);
}

export async function updateStoredPassword(env: AppEnv, newPassword: string): Promise<void> {
  if (env.ACCESS_PASSWORD && env.ACCESS_PASSWORD.length > 0) {
    throw new Error("ENV_PASSWORD_LOCKED");
  }
  const hash = await hashPassword(newPassword);
  await setSetting(env.DB, PASSWORD_HASH_KEY, hash);
}

export async function verifyPassword(env: AppEnv, password: string): Promise<boolean> {
  if (env.ACCESS_PASSWORD && env.ACCESS_PASSWORD.length > 0) {
    return constantTimeEqualStrings(password, env.ACCESS_PASSWORD);
  }
  const storedHash = await getSetting(env.DB, PASSWORD_HASH_KEY);
  if (!storedHash) return false;
  return verifyPasswordHash(password, storedHash);
}

export async function createSessionToken(env: AppEnv): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    v: 1,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const encodedPayload = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const secret = await getSessionSecret(env);
  const sigBuf = await hmacSign(encodedPayload, secret);
  const encodedSig = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${encodedPayload}.${encodedSig}`;
}

export async function verifySessionToken(
  env: AppEnv,
  token: string | undefined
): Promise<boolean> {
  if (!token) return false;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return false;
  const encodedPayload = token.slice(0, dotIdx);
  const encodedSig = token.slice(dotIdx + 1);
  if (!encodedSig || encodedSig.includes(".")) return false;

  try {
    const secret = await getSessionSecret(env);
    const expectedSig = await hmacSign(encodedPayload, secret);
    const actualSig = base64UrlToBytes(encodedSig);
    if (actualSig.byteLength !== expectedSig.byteLength) return false;
    if (!crypto.subtle.timingSafeEqual(actualSig, expectedSig)) return false;

    const payloadJson = decoder.decode(base64UrlToBytes(encodedPayload));
    const payload = JSON.parse(payloadJson) as Partial<SessionPayload>;
    const nowSec = Math.floor(Date.now() / 1000);
    return payload.v === 1 && typeof payload.exp === "number" && payload.exp > nowSec;
  } catch {
    return false;
  }
}

export function setSessionCookie(c: Context<{ Bindings: AppEnv }>, token: string): void {
  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: "/",
    sameSite: "Lax",
    maxAge: SESSION_TTL_SECONDS,
    secure: isHttps,
  });
}

export function clearSessionCookie(c: Context<{ Bindings: AppEnv }>): void {
  const isHttps = new URL(c.req.url).protocol === "https:";
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: "/",
    secure: isHttps,
    httpOnly: true,
    sameSite: "Lax",
  });
}

export async function isRequestAuthenticated(
  c: Context<{ Bindings: AppEnv }>
): Promise<boolean> {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  return verifySessionToken(c.env, token);
}

export async function requireAuth(
  c: Context<{ Bindings: AppEnv }>,
  next: Next
): Promise<Response | void> {
  const ok = await isRequestAuthenticated(c);
  if (!ok) {
    return c.json({ error: "请先登录解锁阅读器" }, 401);
  }
  await next();
}
