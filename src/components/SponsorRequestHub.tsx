"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileUp, HandCoins, Paperclip, Sparkles, X } from "lucide-react";
import { formatMoneyFromCents } from "@/lib/creditsShared";
import type { ContentCreationRequest, ContentRequestTargetType } from "@/lib/types";

interface UploadedAttachment {
  filename: string;
  originalName: string;
  size: number;
}

export function SponsorRequestHub({
  initialRequests,
  platformSharePercent,
  minAdminScoresForContentRequest,
  creditBalanceCents,
  stripeConfigured,
  viewerEmail,
  isAdmin,
  stripeReturnRequestId,
  stripeReturnSessionId,
}: {
  initialRequests: ContentCreationRequest[];
  platformSharePercent: number;
  minAdminScoresForContentRequest: number;
  creditBalanceCents: number;
  stripeConfigured: boolean;
  viewerEmail: string;
  isAdmin: boolean;
  stripeReturnRequestId?: string;
  stripeReturnSessionId?: string;
}) {
  const router = useRouter();
  const [requests, setRequests] =
    useState<ContentCreationRequest[]>(initialRequests);
  const [targetType, setTargetType] =
    useState<ContentRequestTargetType>("course");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amountAudDollars, setAmountAudDollars] = useState("50");
  const [paymentProvider, setPaymentProvider] = useState<
    "stripe" | "credits" | "manual"
  >(stripeConfigured ? "stripe" : creditBalanceCents >= 5000 ? "credits" : "manual");
  const [paymentReference, setPaymentReference] = useState("");
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fulfillUrlById, setFulfillUrlById] = useState<Record<string, string>>(
    {},
  );
  const [fulfillNoteById, setFulfillNoteById] = useState<
    Record<string, string>
  >({});
  const [pitchByReqId, setPitchByReqId] = useState<Record<string, string>>({});
  const [scoreByPropId, setScoreByPropId] = useState<Record<string, string>>(
    {},
  );
  const [noteByPropId, setNoteByPropId] = useState<Record<string, string>>({});

  const parsedDollars = Number(amountAudDollars);
  const amountAudCents = Number.isFinite(parsedDollars)
    ? Math.max(0, Math.round(parsedDollars * 100))
    : 0;
  const pct = Math.max(0, Math.min(100, platformSharePercent));
  const platformShareCents = Math.round((amountAudCents * pct) / 100);
  const creatorPayoutCents = Math.max(0, amountAudCents - platformShareCents);

  async function refreshList() {
    const res = await fetch("/api/content-requests");
    if (res.ok) {
      const data = (await res.json()) as {
        requests: ContentCreationRequest[];
      };
      setRequests(data.requests);
    }
    router.refresh();
  }

  useEffect(() => {
    if (!stripeReturnRequestId || !stripeReturnSessionId) return;
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/content-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirmPayment",
          requestId: stripeReturnRequestId,
          stripeSessionId: stripeReturnSessionId,
        }),
      });
      if (cancelled) return;
      if (res.ok) {
        setNotice("Payment confirmed! Your Content Creation Request is now open.");
        await refreshList();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [stripeReturnRequestId, stripeReturnSessionId]);

  async function handleFileUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("scope", "content-request");
        const res = await fetch("/api/uploads", {
          method: "POST",
          body: fd,
        });
        const data = (await res.json()) as {
          filename?: string;
          originalName?: string;
          size?: number;
          error?: string;
        };
        if (!res.ok || !data.filename) {
          setError(data.error || `Could not upload ${file.name}.`);
          continue;
        }
        setAttachments((prev) => [
          ...prev,
          {
            filename: data.filename!,
            originalName: data.originalName || file.name,
            size: data.size || file.size,
          },
        ]);
      }
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (amountAudCents < 5000) {
      setError("A Content Creation Request costs AU$50.00 minimum.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/content-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType,
          title,
          description,
          attachments: attachments.map((a) => ({
            filename: a.filename,
            originalName: a.originalName,
          })),
          amountAudCents,
          paymentProvider,
          paymentReference:
            paymentProvider === "manual" ? paymentReference : undefined,
        }),
      });
      const data = (await res.json()) as {
        request?: ContentCreationRequest;
        checkoutUrl?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not create Content Creation Request.");
        return;
      }
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      setTitle("");
      setDescription("");
      setAttachments([]);
      setPaymentReference("");
      setNotice(
        data.request?.status === "open"
          ? "Content Creation Request funded and published for creators!"
          : "Content Creation Request submitted. It will open once payment is confirmed.",
      );
      await refreshList();
    } finally {
      setBusy(false);
    }
  }

  async function runAction(payload: Record<string, unknown>, okMsg: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/content-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Action failed.");
        return;
      }
      setNotice(okMsg);
      await refreshList();
    } finally {
      setBusy(false);
    }
  }

  const normViewer = viewerEmail.trim().toLowerCase();

  return (
    <div className="space-y-6">
      <section className="landscape">
        <div className="kicker">
          <Sparkles size={15} />
          Sponsor Content
        </div>
        <h1>Buy a Content Creation Request</h1>
        <p>
          Sponsor a new <strong>course</strong> or <strong>lecture</strong>{" "}
          (universities cannot be sponsored). Minimum sponsorship is{" "}
          <strong>AU$50.00</strong> — {pct}% (
          {formatMoneyFromCents(Math.round((5000 * pct) / 100), "AUD")} at AU$50)
          goes to the platform and{" "}
          {formatMoneyFromCents(5000 - Math.round((5000 * pct) / 100), "AUD")}{" "}
          is paid out to the creator who fulfills your request.
        </p>
      </section>

      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div
          className="rounded-lg border border-[#e5c9bf] bg-[#fdf5f2] px-4 py-3 text-sm text-[#8c3517]"
          role="alert"
        >
          {error}
        </div>
      )}

      <section className="panel space-y-4">
        <h2 className="flex items-center gap-2">
          <HandCoins size={18} />
          Suggest &amp; Sponsor a Course or Lecture
        </h2>
        <form className="fields" onSubmit={handleSubmit}>
          <label>
            What are you sponsoring?
            <select
              value={targetType}
              onChange={(e) =>
                setTargetType(e.target.value as ContentRequestTargetType)
              }
            >
              <option value="course">Course</option>
              <option value="lecture">Lecture</option>
            </select>
            <small>
              Only courses and lectures can be sponsored (universities cannot be
              sponsored).
            </small>
          </label>

          <label>
            Title
            <input
              required
              minLength={3}
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Small Shop Bookkeeping Basics"
            />
          </label>

          <label>
            Description &amp; learning goals
            <textarea
              rows={4}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the topic, target audience, depth, or specific syllabus points you want covered..."
            />
          </label>

          <div className="space-y-2">
            <label className="text-sm font-semibold">
              Attachments (optional — outlines, PDFs, images, audio, or notes)
              <input
                type="file"
                multiple
                disabled={uploading}
                onChange={(e) => void handleFileUpload(e.target.files)}
                className="mt-1 block"
              />
            </label>
            {uploading && (
              <p className="text-xs text-[#506763]">Uploading attachment…</p>
            )}
            {attachments.length > 0 && (
              <ul className="space-y-1">
                {attachments.map((att) => (
                  <li
                    key={att.filename}
                    className="flex items-center justify-between gap-2 rounded border border-[#d9ded6] bg-[#faf9f4] px-3 py-1.5 text-xs"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Paperclip size={13} />
                      {att.originalName}
                    </span>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.filter((a) => a.filename !== att.filename),
                        )
                      }
                    >
                      <X size={13} /> Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <label>
            Sponsorship amount (AU$ — minimum AU$50.00)
            <input
              type="number"
              min="50"
              step="1"
              required
              value={amountAudDollars}
              onChange={(e) => setAmountAudDollars(e.target.value)}
            />
            <small>
              Platform share ({pct}%):{" "}
              <strong>{formatMoneyFromCents(platformShareCents, "AUD")}</strong>{" "}
              · Creator payout:{" "}
              <strong>{formatMoneyFromCents(creatorPayoutCents, "AUD")}</strong>
            </small>
          </label>

          <label>
            Payment method
            <select
              value={paymentProvider}
              onChange={(e) =>
                setPaymentProvider(
                  e.target.value as "stripe" | "credits" | "manual",
                )
              }
            >
              {stripeConfigured && (
                <option value="stripe">Card / Stripe Checkout</option>
              )}
              <option
                value="credits"
                disabled={creditBalanceCents < amountAudCents}
              >
                University credits (available:{" "}
                {formatMoneyFromCents(creditBalanceCents, "AUD")})
              </option>
              <option value="manual">
                Manual payment reference (admin-verified)
              </option>
            </select>
          </label>

          {paymentProvider === "manual" && (
            <label>
              Payment reference (optional)
              <input
                maxLength={120}
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="e.g. PayID / bank transfer reference"
              />
            </label>
          )}

          <button type="submit" className="btn" disabled={busy || uploading}>
            <FileUp size={16} />
            {busy
              ? "Submitting…"
              : `Buy Content Creation Request (${formatMoneyFromCents(amountAudCents, "AUD")})`}
          </button>
        </form>
      </section>

      <section className="panel space-y-4">
        <h2>Content Creation Requests ({requests.length})</h2>
        {requests.length === 0 ? (
          <p className="text-sm text-[#506763]">
            No Content Creation Requests yet. Sponsor a course or lecture above!
          </p>
        ) : (
          <div className="space-y-4">
            {requests.map((req) => {
              const isSponsor = req.sponsorEmail === normViewer;
              const isClaimer = req.claimedByEmail === normViewer;
              return (
                <article
                  key={req.id}
                  className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="kicker">
                      {req.targetType} · {req.status}
                    </div>
                    <div className="text-xs font-semibold text-[#164a43]">
                      {formatMoneyFromCents(req.amountAudCents, "AUD")} total ·{" "}
                      {formatMoneyFromCents(req.creatorPayoutCents, "AUD")} to
                      creator ·{" "}
                      {formatMoneyFromCents(req.platformShareCents, "AUD")} to
                      platform
                    </div>
                  </div>
                  <h3 className="text-base font-bold text-[#172f31]">
                    {req.title}
                  </h3>
                  {req.description && (
                    <p className="text-sm text-[#506763] whitespace-pre-wrap">
                      {req.description}
                    </p>
                  )}
                  <p className="text-xs text-[#506763]">
                    Sponsored by <strong>{req.sponsorName}</strong> on{" "}
                    {new Date(req.createdAt).toLocaleDateString()}
                    {req.claimedByName && (
                      <>
                        {" "}
                        · Awarded to <strong>{req.claimedByName}</strong>
                      </>
                    )}
                  </p>
                  {req.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {req.attachments.map((att) => (
                        <a
                          key={att.filename}
                          href={att.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-[#d9ded6] bg-white px-2.5 py-1 text-xs font-medium text-[#164a43] hover:bg-[#edf5f0]"
                        >
                          <Paperclip size={12} />
                          {att.originalName}
                        </a>
                      ))}
                    </div>
                  )}

                  {req.status === "fulfilled" && req.fulfilledUrl && (
                    <div className="rounded border border-[#b9d4c6] bg-[#edf6f1] p-2.5 text-xs text-[#164a43] space-y-1">
                      <div className="font-semibold inline-flex items-center gap-1.5">
                        <CheckCircle2 size={14} />
                        Fulfilled — payout of{" "}
                        {formatMoneyFromCents(req.creatorPayoutCents, "AUD")}{" "}
                        credited
                      </div>
                      <div>
                        Link:{" "}
                        <a
                          href={req.fulfilledUrl}
                          className="underline font-semibold"
                        >
                          {req.fulfilledUrl}
                        </a>
                      </div>
                      {req.fulfilledNote && <div>{req.fulfilledNote}</div>}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {req.status === "pending-payment" && isAdmin && (
                      <button
                        type="button"
                        className="btn compact"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            { action: "confirmPayment", requestId: req.id },
                            "Payment confirmed — request is now open.",
                          )
                        }
                      >
                        Confirm payment
                      </button>
                    )}

                    {(req.status === "pending-payment" ||
                      req.status === "open") &&
                      (isSponsor || isAdmin) && (
                        <button
                          type="button"
                          className="text-link text-[#8c3517]"
                          disabled={busy}
                          onClick={() => {
                            if (
                              confirm(
                                `Cancel "${req.title}"? If paid with University credits, they will be refunded.`,
                              )
                            ) {
                              void runAction(
                                { action: "cancel", requestId: req.id },
                                "Content Creation Request cancelled.",
                              );
                            }
                          }}
                        >
                          Cancel request
                        </button>
                      )}
                  </div>

                  {/* Non-sponsor user proposal form (text-only, no attachments) */}
                  {req.status === "open" && !isSponsor && (
                    <div className="mt-3 pt-3 border-t border-[#d9ded6] space-y-2">
                      {(() => {
                        const myProposal = (req.proposals ?? []).find(
                          (p) => p.applicantEmail === normViewer,
                        );
                        return (
                          <>
                            {myProposal && (
                              <div className="rounded border border-[#d9ded6] bg-white p-2.5 text-xs space-y-1">
                                <div className="font-semibold text-[#164a43]">
                                  Your proposal ({myProposal.status})
                                </div>
                                <p className="text-[#506763] whitespace-pre-wrap !m-0">
                                  {myProposal.pitch}
                                </p>
                              </div>
                            )}
                            <form
                              className="space-y-2"
                              onSubmit={(e) => {
                                e.preventDefault();
                                void runAction(
                                  {
                                    action: "submitProposal",
                                    requestId: req.id,
                                    pitch:
                                      pitchByReqId[req.id] ??
                                      myProposal?.pitch ??
                                      "",
                                  },
                                  myProposal
                                    ? "Updated your proposal for administrator review."
                                    : "Submitted your proposal for administrator review.",
                                );
                              }}
                            >
                              <label className="text-xs font-semibold block">
                                {myProposal
                                  ? "Update your pitch (no attachments)"
                                  : "Offer to take on this work — state why you are the best candidate (no attachments)"}
                                <textarea
                                  required
                                  minLength={10}
                                  maxLength={5000}
                                  rows={3}
                                  placeholder="Explain your background, teaching approach, and why you are the best candidate to fulfill this request..."
                                  value={
                                    pitchByReqId[req.id] ??
                                    myProposal?.pitch ??
                                    ""
                                  }
                                  onChange={(e) =>
                                    setPitchByReqId((prev) => ({
                                      ...prev,
                                      [req.id]: e.target.value,
                                    }))
                                  }
                                  className="mt-1"
                                />
                              </label>
                              <button
                                type="submit"
                                className="btn compact"
                                disabled={busy}
                              >
                                {myProposal
                                  ? "Update proposal"
                                  : "Submit proposal"}
                              </button>
                            </form>
                          </>
                        );
                      })()}
                    </div>
                  )}

                  {/* Administrator assessment, private notes, scoring, and awarding */}
                  {isAdmin && (req.proposals ?? []).length > 0 && (
                    <div className="mt-3 pt-3 border-t border-[#d9ded6] space-y-3">
                      <div className="kicker">
                        Administrator assessment ({req.proposals!.length}{" "}
                        {req.proposals!.length === 1
                          ? "proposal"
                          : "proposals"}{" "}
                        · min {minAdminScoresForContentRequest} admin{" "}
                        {minAdminScoresForContentRequest === 1
                          ? "score"
                          : "scores"}{" "}
                        to award)
                      </div>
                      {req.proposals!.map((prop) => {
                        const reviews = prop.adminReviews ?? [];
                        const avgScore =
                          reviews.length > 0
                            ? (
                                reviews.reduce((acc, r) => acc + r.score, 0) /
                                reviews.length
                              ).toFixed(1)
                            : null;
                        const myReview = reviews.find(
                          (r) => r.adminEmail === normViewer,
                        );
                        const canAward =
                          req.status === "open" &&
                          reviews.length >= minAdminScoresForContentRequest;
                        return (
                          <div
                            key={prop.id}
                            className="rounded border border-[#d9ded6] bg-white p-3 space-y-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <strong>
                                {prop.applicantName} ({prop.applicantEmail}) ·{" "}
                                {prop.status}
                              </strong>
                              <span className="font-semibold text-[#164a43]">
                                {reviews.length}/
                                {minAdminScoresForContentRequest} scores
                                {avgScore !== null ? ` · Avg ${avgScore}/100` : ""}
                              </span>
                            </div>
                            <p className="text-[#506763] whitespace-pre-wrap !m-0">
                              {prop.pitch}
                            </p>
                            {reviews.length > 0 && (
                              <div className="rounded bg-[#faf9f4] border border-[#e6eae3] p-2 space-y-1">
                                <div className="font-semibold text-[#172f31]">
                                  Private administrator notes &amp; scores
                                </div>
                                {reviews.map((rev) => (
                                  <div
                                    key={rev.adminEmail}
                                    className="text-[#506763]"
                                  >
                                    <strong>{rev.adminName}:</strong>{" "}
                                    {rev.score}/100
                                    {rev.privateNote
                                      ? ` — ${rev.privateNote}`
                                      : ""}
                                  </div>
                                ))}
                              </div>
                            )}
                            <form
                              className="flex flex-wrap items-end gap-2 pt-1"
                              onSubmit={(e) => {
                                e.preventDefault();
                                void runAction(
                                  {
                                    action: "scoreProposal",
                                    requestId: req.id,
                                    proposalId: prop.id,
                                    score: Number(
                                      scoreByPropId[prop.id] ??
                                        myReview?.score ??
                                        80,
                                    ),
                                    privateNote:
                                      noteByPropId[prop.id] ??
                                      myReview?.privateNote ??
                                      "",
                                  },
                                  `Saved score and private note for ${prop.applicantName}.`,
                                );
                              }}
                            >
                              <label className="font-semibold w-24">
                                Score (0–100)
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.5"
                                  required
                                  value={
                                    scoreByPropId[prop.id] ??
                                    (myReview ? String(myReview.score) : "")
                                  }
                                  onChange={(e) =>
                                    setScoreByPropId((prev) => ({
                                      ...prev,
                                      [prop.id]: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                              <label className="font-semibold flex-1 min-w-[200px]">
                                Private admin note
                                <input
                                  maxLength={2000}
                                  placeholder="Internal assessment note (admins only)"
                                  value={
                                    noteByPropId[prop.id] ??
                                    myReview?.privateNote ??
                                    ""
                                  }
                                  onChange={(e) =>
                                    setNoteByPropId((prev) => ({
                                      ...prev,
                                      [prop.id]: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                              <button
                                type="submit"
                                className="btn compact pale"
                                disabled={busy}
                              >
                                Save score
                              </button>
                              {req.status === "open" && (
                                <button
                                  type="button"
                                  className="btn compact"
                                  disabled={busy || !canAward}
                                  title={
                                    canAward
                                      ? `Award request to ${prop.applicantName}`
                                      : `Needs at least ${minAdminScoresForContentRequest} admin score(s) before awarding`
                                  }
                                  onClick={() => {
                                    if (
                                      confirm(
                                        `Award "${req.title}" to ${prop.applicantName}?`,
                                      )
                                    ) {
                                      void runAction(
                                        {
                                          action: "award",
                                          requestId: req.id,
                                          proposalId: prop.id,
                                        },
                                        `Awarded "${req.title}" to ${prop.applicantName}.`,
                                      );
                                    }
                                  }}
                                >
                                  Award work
                                </button>
                              )}
                            </form>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {((req.status === "claimed" && (isClaimer || isAdmin)) ||
                    (req.status === "open" && isAdmin)) && (
                    <form
                      className="mt-2 pt-2 border-t border-[#d9ded6] flex flex-wrap items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void runAction(
                          {
                            action: "fulfill",
                            requestId: req.id,
                            fulfilledUrl: fulfillUrlById[req.id] ?? "",
                            fulfilledNote: fulfillNoteById[req.id] ?? "",
                          },
                          `Fulfilled "${req.title}" and paid ${formatMoneyFromCents(req.creatorPayoutCents, "AUD")}!`,
                        );
                      }}
                    >
                      <label className="text-xs font-semibold flex-1 min-w-[200px]">
                        Link to created {req.targetType}
                        <input
                          required
                          placeholder="/university?id=... or https://..."
                          value={fulfillUrlById[req.id] ?? ""}
                          onChange={(e) =>
                            setFulfillUrlById((prev) => ({
                              ...prev,
                              [req.id]: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label className="text-xs font-semibold flex-1 min-w-[180px]">
                        Note (optional)
                        <input
                          placeholder="Summary of what was created"
                          value={fulfillNoteById[req.id] ?? ""}
                          onChange={(e) =>
                            setFulfillNoteById((prev) => ({
                              ...prev,
                              [req.id]: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <button type="submit" className="btn compact" disabled={busy}>
                        Fulfill &amp; receive{" "}
                        {formatMoneyFromCents(req.creatorPayoutCents, "AUD")}
                      </button>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
