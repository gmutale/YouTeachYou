"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { Award, CheckCircle2, Search, ShieldAlert, XCircle } from "lucide-react";
import { hasUniversityBranding, universityBrandStyle } from "@/lib/branding";
import type { BrandFontId } from "@/lib/types";

interface LookupResponse {
  status: "valid" | "withdrawn" | "not-found" | "rate-limited";
  issuer?: string;
  certificateId?: string;
  language?: string;
  withdrawnAt?: string;
  message?: string;
  error?: string;
  fields?: {
    learnerName?: string;
    courseTitle?: string;
    universityName?: string;
    completionDate?: string;
    summary?: string;
    teachBacks?: Array<{ id: string; itemId: string; title: string; publishedAt: string }>;
  };
  branding?: {
    logoUrl?: string;
    brandPrimary?: string;
    brandAccent?: string;
    brandFont?: BrandFontId;
  };
}

export function CertificateVerifyClient({
  initialId = "",
}: {
  initialId?: string;
}) {
  const [certId, setCertId] = useState(initialId);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LookupResponse | null>(null);

  const runLookup = useCallback(async (rawId: string) => {
    const trimmed = rawId.trim();
    if (!trimmed) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/certificates/verify?id=${encodeURIComponent(trimmed)}`,
        { cache: "no-store" },
      );
      const data = (await res.json()) as LookupResponse;
      setResult(data);
    } catch {
      setResult({
        status: "not-found",
        message: "Could not reach the verification service. Try again.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialId.trim()) {
      void Promise.resolve().then(() => runLookup(initialId));
    }
  }, [initialId, runLookup]);

  const branded = Boolean(result?.branding && hasUniversityBranding(result.branding));
  const brandStyle = result?.branding
    ? universityBrandStyle(result.branding)
    : undefined;

  return (
    <div className="space-y-6 max-w-xl">
      <section className="panel space-y-4">
        <div className="kicker">
          <Award className="inline h-3.5 w-3.5 mr-1" aria-hidden="true" />
          Certificate Verification
        </div>
        <h1>Verify a You Teach You certificate</h1>
        <p className="text-sm opacity-85">
          Enter the unique certificate ID printed on a certificate PDF to
          confirm that it was issued by You Teach You. Only the fields made
          public by the learner (or university for its student accounts) are
          shown.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runLookup(certId);
          }}
          className="fields"
        >
          <label>
            Certificate ID
            <input
              type="text"
              required
              value={certId}
              onChange={(e) => setCertId(e.target.value)}
              placeholder="e.g. YTY-7F3K-9M2P-4X8Q-2W6N"
              autoComplete="off"
              className="font-mono"
            />
          </label>
          <button type="submit" disabled={loading} className="btn compact">
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            {loading ? "Checking..." : "Verify certificate"}
          </button>
        </form>
      </section>

      {result && result.status === "valid" && (
        <section
          className={branded ? "panel uni-branded space-y-3" : "panel space-y-3"}
          style={brandStyle}
          role="status"
        >
          <div className="row between flow">
            <div className="kicker inline-flex items-center gap-1.5">
              <CheckCircle2
                className="h-4 w-4 text-[#1F6F54]"
                aria-hidden="true"
              />
              Verified · Issued by {result.issuer || "You Teach You"}
            </div>
            <span className="font-mono text-xs">{result.certificateId}</span>
          </div>

          {result.fields?.universityName && (
            <div className="row items-center gap-2">
              {result.branding?.logoUrl && (
                <Image
                  src={result.branding.logoUrl}
                  alt=""
                  width={24}
                  height={24}
                  unoptimized
                  className="uni-logo h-6 w-6"
                />
              )}
              <strong className="text-sm">{result.fields.universityName}</strong>
            </div>
          )}

          {result.fields?.learnerName && (
            <div>
              <div className="text-xs opacity-75">Learner</div>
              <div className="text-lg font-semibold">
                {result.fields.learnerName}
              </div>
            </div>
          )}

          {result.fields?.courseTitle && (
            <div>
              <div className="text-xs opacity-75">Course completed</div>
              <div className="font-semibold">{result.fields.courseTitle}</div>
            </div>
          )}

          {result.fields?.summary && (
            <div>
              <div className="text-xs opacity-75">What was built or done</div>
              <p className="text-sm whitespace-pre-wrap">
                {result.fields.summary}
              </p>
            </div>
          )}

          {result.fields?.teachBacks && result.fields.teachBacks.length > 0 && (
            <div>
              <div className="text-xs opacity-75">
                Published teach-back lessons
              </div>
              <ul className="list-disc pl-5 text-sm space-y-0.5 mt-1">
                {result.fields.teachBacks.map((tb) => (
                  <li key={tb.id}>{tb.title}</li>
                ))}
              </ul>
            </div>
          )}

          {result.fields?.completionDate && (
            <div className="text-xs opacity-80">
              Completion date:{" "}
              <strong>
                {new Date(result.fields.completionDate).toLocaleDateString()}
              </strong>
              {result.language && result.language !== "default"
                ? ` · Language: ${result.language}`
                : ""}
            </div>
          )}
        </section>
      )}

      {result && result.status === "withdrawn" && (
        <section className="panel space-y-2" role="status">
          <div className="kicker inline-flex items-center gap-1.5 text-[#8A1F11]">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            Withdrawn certificate
          </div>
          <p className="text-sm">{result.message}</p>
          <div className="text-xs font-mono opacity-80">
            ID: {result.certificateId}
            {result.withdrawnAt
              ? ` · Withdrawn on ${new Date(result.withdrawnAt).toLocaleDateString()}`
              : ""}
          </div>
        </section>
      )}

      {result && result.status === "not-found" && (
        <section className="panel space-y-2" role="status">
          <div className="kicker inline-flex items-center gap-1.5 text-[#8A1F11]">
            <XCircle className="h-4 w-4" aria-hidden="true" />
            Not found
          </div>
          <p className="text-sm">
            {result.message ||
              "No publicly verifiable certificate matches that ID."}
          </p>
        </section>
      )}

      {result && result.status === "rate-limited" && (
        <section className="panel text-xs text-[#8A1F11]" role="alert">
          {result.error}
        </section>
      )}
    </div>
  );
}
