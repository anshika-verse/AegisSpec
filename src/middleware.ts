import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@/lib/supabase/database.types";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { sanitizeRedirectPath } from "@/lib/auth/redirect";

const PUBLIC_PAGE_PREFIXES = ["/sign-in", "/auth/callback"];
const PUBLIC_API_PREFIXES = [
  "/api/health",
  "/api/webhooks/github",
  "/api/auth/",
];

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PAGE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return true;
  }
  if (PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return true;
  }
  return false;
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  // Protected API routes return 401 JSON directly from route handlers if unauthenticated,
  // while still getting session cookie refresh when Supabase is configured.
  const isApiRoute = pathname.startsWith("/api/");
  const config = getSupabasePublicConfig();

  if (!config) {
    if (isApiRoute) {
      return NextResponse.next();
    }
    const signInUrl = request.nextUrl.clone();
    signInUrl.pathname = "/sign-in";
    signInUrl.searchParams.set(
      "next",
      sanitizeRedirectPath(`${pathname}${search}`),
    );
    return NextResponse.redirect(signInUrl);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !isApiRoute) {
    const signInUrl = request.nextUrl.clone();
    signInUrl.pathname = "/sign-in";
    signInUrl.searchParams.set(
      "next",
      sanitizeRedirectPath(`${pathname}${search}`),
    );
    return NextResponse.redirect(signInUrl);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
