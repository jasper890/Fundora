"use client";

import Link from "next/link";
import { PageHeading } from "@/components/PageHeading";
import { TestnetBanner } from "@/components/TestnetBanner";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <>
      <TestnetBanner />
      <main className="auth-card" id="main">
        <PageHeading
          title="Something went wrong"
          lead="This page could not load. Nothing was changed. Try again, or return to your workspace."
        />
        <p>
          <button type="button" className="button" onClick={reset}>
            Try again
          </button>{" "}
          <Link className="button secondary" href="/programs">
            Back to your workspace
          </Link>
        </p>
      </main>
    </>
  );
}
