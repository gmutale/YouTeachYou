"use client";

import { useState } from "react";
import { CheckCircle2, Clock, Landmark, Lock } from "lucide-react";
import {
  formatBrandingPlanLabel,
  formatBrandingStatusLabel,
  formatBrandingString,
  getBrandingUiStrings,
} from "@/lib/brandingI18n";
import {
  formatPassDate,
  formatPassesString,
  getPassesUiStrings,
} from "@/lib/passesI18n";
import type { PaidPassPlan, UniversityPassRecord } from "@/lib/types";
import type { UniversityPassStatus } from "@/lib/vetting";
import { PassEmblem } from "./PassBadge";

export interface AdminUniversityBrandingSummary {
  id: string;
  name: string;
  ownerEmail: string;
  ownerName: string;
  visibility: string;
  ownerIsNgo: boolean;
  ownerIsStudent: boolean;
  brandingPass?: UniversityPassRecord;
  brandingPassStatus: UniversityPassStatus;
  createdAt: string;
}

interface AdminUniversityPassesPanelProps {
  initialUniversities: AdminUniversityBrandingSummary[];
  languageTag?: string;
}

export function AdminUniversityPassesPanel({
  initialUniversities,
  languageTag,
}: AdminUniversityPassesPanelProps) {
  const b = getBrandingUiStrings(languageTag);
  const p = getPassesUiStrings(languageTag);
  const [universities, setUniversities] = useState(initialUniversities);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const normalizedQuery = query.trim().toLowerCase();
  const visible = universities.filter(
    (u) =>
      !normalizedQuery ||
      u.name.toLowerCase().includes(normalizedQuery) ||
      u.ownerEmail.toLowerCase().includes(normalizedQuery) ||
      u.id.toLowerCase().includes(normalizedQuery),
  );

  async function mutatePass(
    universityId: string,
    payload: { action: "grant" | "extend" | "revoke"; plan?: PaidPassPlan },
  ) {
    setBusyId(universityId);
    setError(null);
    try {
      const res = await fetch("/api/admin/branding-passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ universityId, ...payload }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        university?: AdminUniversityBrandingSummary;
        error?: string;
      };
      if (!res.ok || !data.university) {
        setError(data.error || "Could not update Branding Pass.");
        return;
      }
      setUniversities((prev) =>
        prev.map((u) => (u.id === universityId ? data.university! : u)),
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      className="space-y-4"
      aria-labelledby="admin-branding-passes-heading"
    >
      <div className="flex items-start gap-3">
        <PassEmblem kind="branding" size="md" className="mt-0.5" />
        <div>
          <div className="kicker">{b.adminPanelKicker}</div>
          <h2 id="admin-branding-passes-heading">{b.adminPanelHeading}</h2>
          <p className="text-sm opacity-85">{b.adminPanelSubtitle}</p>
        </div>
      </div>

      <div className="fields max-w-md !py-0">
        <input
          type="search"
          aria-label={b.adminSearchPlaceholder}
          placeholder={b.adminSearchPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {error && (
        <div className="panel text-sm text-[#8A1F11]" role="alert">
          {error}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="panel text-sm">{b.adminNoUniversities}</div>
      ) : (
        <div className="grid gap-3 grid-cols-1 md:grid-cols-2">
          {visible.map((uni) => {
            const st = uni.brandingPassStatus;
            const coveredFree =
              st.coveredBy === "admin" || st.coveredBy === "ngo-free";
            const hasDirectRecord = Boolean(uni.brandingPass?.active);
            const isExpired = st.reason === "expired";

            return (
              <article
                key={uni.id}
                className="panel space-y-2.5 text-xs"
              >
                <div className="row between items-start gap-2">
                  <div className="min-w-0">
                    <div className="row gap-1.5 font-semibold text-sm">
                      <Landmark className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{uni.name}</span>
                    </div>
                    <div className="opacity-75 mt-0.5 break-all">
                      {uni.ownerName} ({uni.ownerEmail}) · {uni.visibility}
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold whitespace-nowrap ${
                      st.active
                        ? st.isGracePeriod
                          ? "bg-[#fff4e5] text-[#8c3517]"
                          : "bg-[#edf6f1] text-[#1F6F54]"
                        : isExpired
                          ? "bg-[#fdf3ef] text-[#8A1F11]"
                          : "bg-[#f0eee6] text-[#506763]"
                    }`}
                  >
                    {st.active ? (
                      st.isGracePeriod ? (
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )
                    ) : (
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {formatBrandingStatusLabel(b, st.reason, st.isGracePeriod)}
                    </span>
                  </span>
                </div>

                <div className="opacity-85">
                  {p.planLabel}:{" "}
                  <strong>
                    {formatBrandingPlanLabel(b, st.plan, st.coveredBy)}
                  </strong>{" "}
                  · {p.expiryLabel}:{" "}
                  <strong>
                    {st.expiresAt
                      ? formatPassesString(
                          isExpired ? p.endedOn : p.expiresOn,
                          { date: formatPassDate(st.expiresAt, languageTag) },
                        )
                      : st.active
                        ? p.noExpiry
                        : "—"}
                  </strong>
                  {st.boughtBy && (
                    <>
                      {" "}
                      · {formatBrandingString(b.adminBoughtBy, { email: st.boughtBy })}
                    </>
                  )}
                </div>

                {coveredFree ? (
                  <p className="text-[11px] text-[#1F6F54] !m-0">
                    {formatBrandingString(b.adminCoveredFreeNote, {
                      source: formatBrandingPlanLabel(b, st.plan, st.coveredBy),
                    })}
                  </p>
                ) : uni.ownerIsStudent ? (
                  <p className="text-[11px] opacity-75 !m-0">
                    {p.adminStudentNoPasses}
                  </p>
                ) : (
                  <div
                    className="row flow pt-1"
                    role="group"
                    aria-label={`${b.passName} actions for ${uni.name}`}
                  >
                    <button
                      type="button"
                      disabled={busyId === uni.id}
                      onClick={() =>
                        void mutatePass(uni.id, {
                          action: "grant",
                          plan: "monthly",
                        })
                      }
                      className="btn compact pale"
                    >
                      {p.adminGrantMonthly}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === uni.id}
                      onClick={() =>
                        void mutatePass(uni.id, {
                          action: "grant",
                          plan: "annual",
                        })
                      }
                      className="btn compact pale"
                    >
                      {p.adminGrantAnnual}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === uni.id}
                      onClick={() =>
                        void mutatePass(uni.id, {
                          action: "extend",
                          plan: "monthly",
                        })
                      }
                      className="btn compact pale"
                    >
                      {p.adminExtendMonth}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === uni.id}
                      onClick={() =>
                        void mutatePass(uni.id, {
                          action: "extend",
                          plan: "annual",
                        })
                      }
                      className="btn compact pale"
                    >
                      {p.adminExtendYear}
                    </button>
                    {hasDirectRecord && (
                      <button
                        type="button"
                        disabled={busyId === uni.id}
                        onClick={() =>
                          void mutatePass(uni.id, { action: "revoke" })
                        }
                        className="text-link text-xs text-[#8A1F11]"
                      >
                        {p.adminRevoke}
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
