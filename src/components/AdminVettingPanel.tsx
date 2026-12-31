"use client";

import { useState } from "react";
import { CheckCircle2, Clock, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  formatPassDate,
  formatPassesString,
  formatPassPlanLabel,
  formatPassStatusLabel,
  getPassesUiStrings,
} from "@/lib/passesI18n";
import { PASS_KINDS } from "@/lib/payments";
import { PassEmblem } from "./PassBadge";
import type { CreatorStatus, PassKind, PassPlan, UserAccount } from "@/lib/types";
import type { PassStatus } from "@/lib/vetting";

export interface AccountSummary extends UserAccount {
  passStatuses?: Record<PassKind, PassStatus>;
  universityCount: number;
  streamCount: number;
  goalCount: number;
}

interface AdminVettingPanelProps {
  initialAccounts: AccountSummary[];
  currentAdminEmail: string;
  languageTag?: string;
}

export function AdminVettingPanel({
  initialAccounts,
  currentAdminEmail,
  languageTag,
}: AdminVettingPanelProps) {
  const s = getPassesUiStrings(languageTag);
  const [accounts, setAccounts] = useState<AccountSummary[]>(initialAccounts);
  const [filter, setFilter] = useState<"all" | CreatorStatus>("all");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pendingCount = accounts.filter((a) => a.status === "pending").length;
  const approvedCount = accounts.filter((a) => a.status === "approved").length;
  const suspendedCount = accounts.filter(
    (a) => a.status === "suspended",
  ).length;

  const visible = accounts.filter((a) =>
    filter === "all" ? true : a.status === filter,
  );

  async function updateAccount(
    email: string,
    payload: {
      status?: CreatorStatus;
      ngoStatus?: "approved" | "rejected";
      passAction?: {
        kind: PassKind;
        action: "grant" | "extend" | "revoke";
        plan?: PassPlan;
      };
    },
  ) {
    setBusyEmail(email);
    setError(null);
    try {
      const res = await fetch("/api/admin/vetting", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          ...payload,
          reviewNote: notes[email] ?? "",
        }),
      });
      const data = (await res.json()) as {
        account?: AccountSummary;
        error?: string;
      };
      if (!res.ok || !data.account) {
        setError(data.error || "Could not update account status.");
        return;
      }
      setAccounts((prev) =>
        prev.map((a) =>
          a.email === email ? { ...a, ...data.account! } : a,
        ),
      );
    } finally {
      setBusyEmail(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="section-head">
        <div>
          <div className="kicker">Administrator Vetting</div>
          <h1>Creator Approvals &amp; Passes</h1>
          <p>
            New members can join and create private content immediately, but
            cannot publish or issue certificates until approved here. Grant,
            extend, or revoke each pass separately below; approving a
            not-for-profit grants all four passes free.
          </p>
        </div>
      </div>

      <div className="row flow">
        {(
          [
            { id: "all", label: `All (${accounts.length})` },
            { id: "pending", label: `Pending (${pendingCount})` },
            { id: "approved", label: `Approved (${approvedCount})` },
            { id: "suspended", label: `Suspended (${suspendedCount})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`btn compact ${filter === tab.id ? "" : "pale"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="panel" role="alert">
          <strong>Error:</strong> {error}
        </div>
      )}

      <div className="space-y-4">
        {visible.length === 0 ? (
          <div className="panel">No accounts in this view.</div>
        ) : (
          visible.map((acc) => {
            const isSelf = acc.email === currentAdminEmail;
            const isStudentAccount = acc.email
              .trim()
              .toLowerCase()
              .startsWith("student:");
            const isAdminAcc = acc.role === "admin";
            return (
              <section key={acc.email} className="panel space-y-3">
                <div className="row between flow">
                  <div>
                    <div className="kicker">
                      {acc.role.toUpperCase()} · {acc.status.toUpperCase()}
                    </div>
                    <h2 className="mt-1">
                      {acc.name}{" "}
                      <small className="font-mono text-xs opacity-75">
                        ({acc.email})
                      </small>
                    </h2>
                  </div>

                  <div className="row">
                    {acc.status === "approved" && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F6F54]">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />{" "}
                        Approved
                      </span>
                    )}
                    {acc.status === "pending" && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D94E28]">
                        <Clock className="h-4 w-4" aria-hidden="true" /> Pending
                        Vetting
                      </span>
                    )}
                    {acc.status === "suspended" && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#8A1F11]">
                        <ShieldAlert className="h-4 w-4" aria-hidden="true" />{" "}
                        Suspended
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-xs opacity-80 !my-0">
                  Private/created items: {acc.universityCount} universities ·{" "}
                  {acc.streamCount} lectures · {acc.goalCount} goals
                  {acc.ngoStatus && acc.ngoStatus !== "none" && (
                    <>
                      {" "}
                      · NGO ({acc.ngoStatus}):{" "}
                      <strong>{acc.ngoOrgName}</strong>{" "}
                      {acc.ngoProofUrl && (
                        <a
                          href={acc.ngoProofUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline"
                        >
                          View proof
                        </a>
                      )}
                    </>
                  )}
                  {acc.reviewedBy && (
                    <>
                      {" "}
                      · Last reviewed by {acc.reviewedBy}
                      {acc.reviewNote ? ` (“${acc.reviewNote}”)` : ""}
                    </>
                  )}
                </p>

                {/* Per-pass status & admin controls */}
                {isStudentAccount ? (
                  <p className="text-xs opacity-75 !my-0">
                    {s.adminStudentNoPasses}
                  </p>
                ) : (
                  <div className="grid gap-2 grid-cols-1 sm:grid-cols-2">
                    {PASS_KINDS.map((kind) => {
                      const st = acc.passStatuses?.[kind];
                      const active = Boolean(st?.active);
                      const isExpired = st?.reason === "expired";
                      const hasRecord =
                        active ||
                        st?.reason === "not-approved" ||
                        Boolean(acc.passes?.[kind]?.active);
                      return (
                        <div
                          key={kind}
                          className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5 space-y-1.5 text-xs"
                        >
                          <div className="row between items-center gap-2">
                            <span className="inline-flex items-center gap-1.5">
                              <PassEmblem kind={kind} size="xs" />
                              <strong>{s.passNames[kind]}</strong>
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-semibold ${
                                active
                                  ? "bg-[#edf6f1] text-[#1F6F54]"
                                  : isExpired
                                    ? "bg-[#fdf3ef] text-[#8A1F11]"
                                    : "bg-[#f0eee6] text-[#506763]"
                              }`}
                            >
                              {st
                                ? formatPassStatusLabel(s, st.reason)
                                : s.statusNotActive}
                            </span>
                          </div>
                          <div className="opacity-80">
                            {s.planLabel}:{" "}
                            <strong>
                              {formatPassPlanLabel(s, st?.plan, isAdminAcc)}
                            </strong>{" "}
                            · {s.expiryLabel}:{" "}
                            <strong>
                              {st?.expiresAt
                                ? formatPassesString(
                                    isExpired ? s.endedOn : s.expiresOn,
                                    {
                                      date: formatPassDate(
                                        st.expiresAt,
                                        languageTag,
                                      ),
                                    },
                                  )
                                : hasRecord || isAdminAcc
                                  ? s.noExpiry
                                  : "—"}
                            </strong>
                          </div>
                          {!isAdminAcc && (
                            <div
                              className="row flow pt-0.5"
                              role="group"
                              aria-label={`${s.passNames[kind]} actions for ${acc.email}`}
                            >
                              <button
                                type="button"
                                disabled={busyEmail === acc.email}
                                onClick={() =>
                                  updateAccount(acc.email, {
                                    passAction: {
                                      kind,
                                      action: "grant",
                                      plan: "monthly",
                                    },
                                  })
                                }
                                className="btn compact pale"
                              >
                                {s.adminGrantMonthly}
                              </button>
                              <button
                                type="button"
                                disabled={busyEmail === acc.email}
                                onClick={() =>
                                  updateAccount(acc.email, {
                                    passAction: {
                                      kind,
                                      action: "grant",
                                      plan: "annual",
                                    },
                                  })
                                }
                                className="btn compact pale"
                              >
                                {s.adminGrantAnnual}
                              </button>
                              <button
                                type="button"
                                disabled={busyEmail === acc.email}
                                onClick={() =>
                                  updateAccount(acc.email, {
                                    passAction: {
                                      kind,
                                      action: "extend",
                                      plan: "monthly",
                                    },
                                  })
                                }
                                className="btn compact pale"
                              >
                                {s.adminExtendMonth}
                              </button>
                              <button
                                type="button"
                                disabled={busyEmail === acc.email}
                                onClick={() =>
                                  updateAccount(acc.email, {
                                    passAction: {
                                      kind,
                                      action: "extend",
                                      plan: "annual",
                                    },
                                  })
                                }
                                className="btn compact pale"
                              >
                                {s.adminExtendYear}
                              </button>
                              {hasRecord && (
                                <button
                                  type="button"
                                  disabled={busyEmail === acc.email}
                                  onClick={() =>
                                    updateAccount(acc.email, {
                                      passAction: { kind, action: "revoke" },
                                    })
                                  }
                                  className="text-link text-xs text-[#8A1F11]"
                                >
                                  {s.adminRevoke}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {!isSelf && (
                  <div className="row flow">
                    <input
                      type="text"
                      aria-label={`Vetting note for ${acc.email}`}
                      value={notes[acc.email] ?? acc.reviewNote ?? ""}
                      onChange={(e) =>
                        setNotes((prev) => ({
                          ...prev,
                          [acc.email]: e.target.value,
                        }))
                      }
                      placeholder="Optional vetting note..."
                      className="flex-1 min-w-48"
                    />
                    {acc.ngoStatus === "pending" && !isStudentAccount && (
                      <>
                        <button
                          type="button"
                          disabled={busyEmail === acc.email}
                          onClick={() =>
                            updateAccount(acc.email, { ngoStatus: "approved" })
                          }
                          className="btn compact"
                        >
                          {s.adminApproveNgoAllFour}
                        </button>
                        <button
                          type="button"
                          disabled={busyEmail === acc.email}
                          onClick={() =>
                            updateAccount(acc.email, { ngoStatus: "rejected" })
                          }
                          className="btn compact pale"
                        >
                          {s.adminRejectNgo}
                        </button>
                      </>
                    )}
                    {acc.status !== "approved" && (
                      <button
                        type="button"
                        disabled={busyEmail === acc.email}
                        onClick={() =>
                          updateAccount(acc.email, { status: "approved" })
                        }
                        className="btn compact"
                      >
                        <ShieldCheck
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Approve Creator
                      </button>
                    )}
                    {acc.status !== "suspended" && (
                      <button
                        type="button"
                        disabled={busyEmail === acc.email}
                        onClick={() =>
                          updateAccount(acc.email, { status: "suspended" })
                        }
                        className="btn compact pale"
                      >
                        Suspend Sharing
                      </button>
                    )}
                    {acc.status !== "pending" && (
                      <button
                        type="button"
                        disabled={busyEmail === acc.email}
                        onClick={() =>
                          updateAccount(acc.email, { status: "pending" })
                        }
                        className="btn compact pale"
                      >
                        Set Pending
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
