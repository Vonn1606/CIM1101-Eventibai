import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

function isSafeRelativePath(path: string | null): path is string {
  return (
    typeof path === "string" &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.startsWith("/\\")
  );
}

/**
 * Supabase Auth email callback handler.
 * Handles both PKCE `code` exchange and `token_hash` + `type` OTP verification.
 */
export async function GET(request: Request) {
  const { origin, searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = searchParams.get("next");

  const supabase = await createClient();

  let authError: Error | null = null;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) authError = error;
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (error) authError = error;
  } else {
    return NextResponse.redirect(`${origin}/signin?error=link-invalid`);
  }

  if (authError) {
    console.error("[/auth/callback] Verification failed:", authError.message);
    return NextResponse.redirect(`${origin}/signin?error=link-invalid`);
  }

  const safeNext = isSafeRelativePath(next) ? next : null;

  if (type === "recovery") {
    const target = safeNext && safeNext.startsWith("/reset-password") ? safeNext : "/reset-password";
    return NextResponse.redirect(`${origin}${target}`);
  }

  if (safeNext) {
    if (safeNext === "/auth/redirect" || safeNext.startsWith("/auth/redirect?")) {
      return NextResponse.redirect(`${origin}${safeNext}`);
    }
    if (safeNext.startsWith("/reset-password")) {
      return NextResponse.redirect(`${origin}${safeNext}`);
    }
    return NextResponse.redirect(`${origin}/auth/redirect?next=${encodeURIComponent(safeNext)}`);
  }

  return NextResponse.redirect(`${origin}/auth/redirect`);
}
