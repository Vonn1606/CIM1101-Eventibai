import type { Metadata } from "next";
import Header from "@/component/login/layout-login/header";
import SiteFooter from "@/component/layout/site-footer";
import SignInCard from "@/component/login/signin/signincard";

export const metadata: Metadata = {
  title: "Eventify - Sign In",
  description:
    "Join the campus event community. Discover and reserve tickets for upcoming talks, concerts, and hackathons.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams?: Promise<{ registered?: string; error?: string; reason?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const registered = params.registered === "1";
  const errorCode = params.error ?? null;
  const reason = params.reason ?? null;

  return (
    <div className="min-h-screen bg-[#FDFCFB] flex flex-col justify-between">
      <Header />
      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:py-16">
        <SignInCard registered={registered} errorCode={errorCode} reason={reason} />
      </main>
      <SiteFooter />
    </div>
  );
}
