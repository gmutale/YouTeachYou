"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  EyeOff,
  ShieldAlert,
  Trash2,
  UserMinus,
  Users,
} from "lucide-react";
import { createCircleTranslator } from "@/lib/circleI18n";
import type { UniversityCircleOversightItem } from "@/lib/studyCirclesShared";

export function UniversityCirclesOversight({
  universityId,
  languageTag,
  onNotice,
}: {
  universityId: string;
  languageTag?: string;
  onNotice?: (msg: string) => void;
}) {
  const { t } = useMemo(
    () => createCircleTranslator(languageTag),
    [languageTag],
  );
  const [circles, setCircles] = useState<UniversityCircleOversightItem[]>([]);
  const [maxMembers, setMaxMembers] = useState(8);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/circles?universityId=${encodeURIComponent(universityId)}&oversight=1`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          circles: UniversityCircleOversightItem[];
          maxMembers: number;
        };
        setCircles(data.circles ?? []);
        setMaxMembers(data.maxMembers ?? 8);
      }
    } catch {
      // ignore offline
    }
  }, [universityId]);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  const totalHeld = circles.reduce((sum, c) => sum + c.heldPostCount, 0);
  const totalReported = circles.reduce((sum, c) => sum + c.reportedPostCount, 0);

  async function moderatePost(
    circleId: string,
    postId: string,
    action: "approve" | "hide" | "restore" | "remove",
  ) {
    setErrorMsg(null);
    const res = await fetch(
      `/api/circles/${encodeURIComponent(circleId)}/posts`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, postId }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || "Action failed.");
      return;
    }
    onNotice?.(`Post ${action}d.`);
    await load();
  }

  async function removeMember(circleId: string, memberEmail: string) {
    setErrorMsg(null);
    const res = await fetch(`/api/circles/${encodeURIComponent(circleId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "removeMember", memberEmail }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || "Could not remove member.");
      return;
    }
    onNotice?.(t("removeMember"));
    await load();
  }

  return (
    <details className="panel">
      <summary>
        <Users size={16} aria-hidden="true" />
        {t("oversightHeading")} ({circles.length}
        {totalHeld > 0 ? ` · ${t("heldCount", { count: totalHeld })}` : ""}
        {totalReported > 0
          ? ` · ${t("reportedCount", { count: totalReported })}`
          : ""}
        )
      </summary>

      <div className="mt-3 space-y-3 text-xs">
        <p className="m-0">
          {t("oversightSummary", { count: circles.length })} ·{" "}
          {t("sizeCapInfo", { max: maxMembers })}
        </p>

        {errorMsg && (
          <div className="text-[#8A1F11]" role="alert">
            {errorMsg}
          </div>
        )}

        {circles.length === 0 ? (
          <p className="m-0 opacity-80">{t("oversightEmpty")}</p>
        ) : (
          circles.map((circle) => {
            const href = `/university/${encodeURIComponent(circle.universityId)}/courses/${encodeURIComponent(circle.courseId)}/circles/${encodeURIComponent(circle.id)}`;
            return (
              <div
                key={circle.id}
                className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 space-y-2"
              >
                <div className="row between flow">
                  <div>
                    <div className="kicker">{circle.courseTitle}</div>
                    <strong className="text-sm">{circle.name}</strong>
                    <div className="opacity-75">
                      {t("memberCount", {
                        count: circle.memberCount,
                        max: circle.maxMembers,
                      })}
                    </div>
                  </div>
                  <Link href={href} className="text-link text-xs">
                    {t("openCircle")}{" "}
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>

                {/* Members */}
                {circle.members.length > 0 && (
                  <div className="space-y-1 border-t pt-2">
                    <strong>{t("membersHeading")}:</strong>
                    <ul className="space-y-1" role="list">
                      {circle.members.map((m) => (
                        <li
                          key={m.memberIdentForModeration}
                          className="row between flow"
                        >
                          <span>{m.displayName}</span>
                          <button
                            type="button"
                            className="text-link text-xs text-[#8A1F11]"
                            onClick={() => {
                              if (
                                !confirm(
                                  t("removeMemberConfirm", {
                                    name: m.displayName,
                                  }),
                                )
                              )
                                return;
                              void removeMember(
                                circle.id,
                                m.memberIdentForModeration,
                              );
                            }}
                          >
                            <UserMinus className="h-3 w-3" aria-hidden="true" />
                            {t("removeMember")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Posts */}
                {circle.posts.length > 0 && (
                  <div className="space-y-1.5 border-t pt-2">
                    <strong>
                      {t("checkInsHeading")} ({circle.posts.length}):
                    </strong>
                    {circle.posts.slice(-5).map((p) => (
                      <div
                        key={p.id}
                        className="rounded border border-[#d9ded6] bg-white p-2 space-y-1"
                      >
                        <div className="row between flow">
                          <span>
                            <strong>{p.authorDisplayName}</strong>
                            {p.status === "held" && (
                              <span className="ml-1.5 text-[#8A1F11] font-semibold">
                                <ShieldAlert
                                  className="inline h-3 w-3 mr-0.5"
                                  aria-hidden="true"
                                />
                                {t("heldForReview")}
                              </span>
                            )}
                            {p.status === "hidden" && (
                              <span className="ml-1.5 opacity-75">
                                ({t("hiddenBadge")})
                              </span>
                            )}
                          </span>
                          {(p.reportCount ?? 0) > 0 && (
                            <span className="text-[#8A1F11] font-semibold">
                              {t("reportedCount", { count: p.reportCount ?? 0 })}
                            </span>
                          )}
                        </div>
                        <p className="m-0 whitespace-pre-wrap">{p.body}</p>
                        <div className="row flow">
                          {p.status === "held" && (
                            <button
                              type="button"
                              className="text-link text-xs"
                              onClick={() =>
                                void moderatePost(circle.id, p.id, "approve")
                              }
                            >
                              {t("approvePost")}
                            </button>
                          )}
                          {p.status === "hidden" ? (
                            <button
                              type="button"
                              className="text-link text-xs"
                              onClick={() =>
                                void moderatePost(circle.id, p.id, "restore")
                              }
                            >
                              {t("restorePost")}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="text-link text-xs"
                              onClick={() =>
                                void moderatePost(circle.id, p.id, "hide")
                              }
                            >
                              <EyeOff className="h-3 w-3" aria-hidden="true" />
                              {t("hidePost")}
                            </button>
                          )}
                          <button
                            type="button"
                            className="text-link text-xs text-[#8A1F11]"
                            onClick={() => {
                              if (!confirm(t("removePostConfirm"))) return;
                              void moderatePost(circle.id, p.id, "remove");
                            }}
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            {t("removePost")}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </details>
  );
}
