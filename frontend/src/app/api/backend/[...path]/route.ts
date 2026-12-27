import { getServerSession } from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";

/**
 * Backend-for-frontend proxy: /api/backend/<path>  ->  BACKEND_URL/api/<path>
 *
 * The browser only talks to this Next.js server. Here we check the NextAuth
 * session, then call the Express API with a shared secret and the verified
 * user id. A user can therefore only ever act as themselves, and the Express
 * API never has to be reachable from the browser (no CORS needed).
 */

const BACKEND_URL = (process.env.BACKEND_URL || "http://localhost:3001").replace(/\/$/, "");
const DEV_INTERNAL_API_KEY = "dev-internal-api-key-change-me";
// Same rule as the backend: the public dev default is only allowed outside production.
const INTERNAL_API_KEY =
  process.env.INTERNAL_API_KEY || (process.env.NODE_ENV === "production" ? "" : DEV_INTERNAL_API_KEY);
const ALLOWED_PREFIXES = ["campaigns", "emails"];

// Wait for a sleeping free Render service to wake up (Vercel stops the function after this).
export const maxDuration = 60;

type Ctx = { params: Promise<{ path: string[] }> };

async function proxy(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  if (!INTERNAL_API_KEY) {
    console.error("[proxy] INTERNAL_API_KEY is not set (required in production).");
    return NextResponse.json({ error: "Server misconfigured: INTERNAL_API_KEY is not set." }, { status: 500 });
  }

  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { path } = await ctx.params;
  if (!path?.length || !ALLOWED_PREFIXES.includes(path[0])) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const target = `${BACKEND_URL}/api/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const headers: Record<string, string> = {
    "x-internal-api-key": INTERNAL_API_KEY,
    "x-user-id": session.user.id,
  };
  if (session.user.email) headers["x-user-email"] = session.user.email;
  if (session.user.name) headers["x-user-name"] = encodeURIComponent(session.user.name);

  let body: string | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    body = await req.text();
    headers["content-type"] = "application/json";
  }

  try {
    const upstream = await fetch(target, { method: req.method, headers, body, cache: "no-store" });
    const text = await upstream.text();
    const responseHeaders: Record<string, string> = {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
    };
    const total = upstream.headers.get("x-total-count");
    if (total) responseHeaders["x-total-count"] = total;
    return new NextResponse(text, { status: upstream.status, headers: responseHeaders });
  } catch {
    return NextResponse.json(
      { error: `Cannot reach the backend API at ${BACKEND_URL}. Is it running?` },
      { status: 502 }
    );
  }
}

export const GET = proxy;
export const POST = proxy;
