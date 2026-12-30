"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Award, CheckCircle2, Copy, Download, ShieldOff } from "lucide-react";
import { hasUniversityBranding, universityBrandStyle } from "@/lib/branding";
import { downloadCertificatePdfInBrowser } from "@/lib/certificatePdf";
import type { Certificate, CertificatePublicFields } from "@/lib/types";

interface CertificatesPanelProps {
  initialCertificates: Certificate[];
  offlineMode?: boolean;
  canManageUniversityControlled?: boolean;
  onNotice?: (msg: string) => void;
}

export function CertificatesPanel({
  initialCertificates,
  offlineMode = false,
  canManageUniversityControlled = false,
  onNotice,
}: CertificatesPanelProps) {
  const [certs, setCerts] = useState<Certificate[]>(initialCertificates);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (certs.length === 0) return null;

  async function updateCert(
    certificateId: string,
    payload: {
      publicVerificationEnabled?: boolean;
      publicFields?: Partial<CertificatePublicFields>;
      showTeachBacks?: boolean;
      withdraw?: boolean;
    },
    successMsg: string,
  ) {
    setBusyId(certificateId);
    try {
      const res = await fetch("/api/certificates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ certificateId, ...payload }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        certificate?: Certificate;
        error?: string;
      };
      if (!res.ok || !data.certificate) {
        onNotice?.(data.error || "Could not update certificate settings.");
        return;
      }
      setCerts((prev) =>
        prev.map((c) => (c.id === certificateId ? data.certificate! : c)),
      );
      onNotice?.(successMsg);
    } finally {
      setBusyId(null);
    }
  }

  function copyVerifyLink(certId: string) {
    const url = `${window.location.origin}/verify?id=${encodeURIComponent(certId)}`;
    void navigator.clipboard?.writeText(url);
    setCopiedId(certId);
    setTimeout(() => setCopiedId((prev) => (prev === certId ? null : prev)), 2000);
  }

  return (
    <div className="space-y-3">
      {certs.map((cert) => {
        const brandInput = {
          logoUrl: cert.universityLogoUrl,
          brandPrimary: cert.universityBrandPrimary,
          brandAccent: cert.universityBrandAccent,
          brandFont: cert.universityBrandFont,
        };
        const branded = hasUniversityBranding(brandInput);
        const brandStyle = universityBrandStyle(brandInput);
        const canEditPublic =
          !offlineMode &&
          !cert.withdrawnAt &&
          (cert.isUniversityManagedStudent
            ? canManageUniversityControlled
            : !canManageUniversityControlled);

        return (
          <article
            key={cert.id}
            className={branded ? "panel uni-branded space-y-2.5 text-xs" : "panel space-y-2.5 text-xs"}
            style={brandStyle}
          >
            <div className="row between flow">
              <div className="row items-center gap-1.5">
                {cert.universityLogoUrl && !offlineMode && (
                  <Image
                    src={cert.universityLogoUrl}
                    alt=""
                    width={18}
                    height={18}
                    unoptimized
                    className="uni-logo h-[18px] w-[18px]"
                  />
                )}
                <span className="kicker">
                  <Award className="inline h-3.5 w-3.5 mr-1" aria-hidden="true" />
                  {cert.universityName}
                  {cert.language && cert.language !== "default"
                    ? ` · ${cert.language}`
                    : ""}
                </span>
              </div>
              <span className="font-mono">{cert.id}</span>
            </div>

            <div>
              <h3 className="text-sm font-semibold">{cert.courseTitle}</h3>
              <div className="opacity-80">
                Awarded to <strong>{cert.learnerDisplayName}</strong> on{" "}
                {new Date(cert.completionDate).toLocaleDateString()} · Confirmed
                by {cert.issuedByName}
              </div>
            </div>

            <p className="whitespace-pre-wrap opacity-90">{cert.summary}</p>

            {cert.creditedTeachBacks && cert.creditedTeachBacks.length > 0 && (
              <div className="rounded border border-[#d9ded6] bg-[#faf9f4] p-2 space-y-1">
                <div className="font-semibold text-[#174b41]">
                  Published teach-back lessons ({cert.creditedTeachBacks.length})
                </div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {cert.creditedTeachBacks.map((tb) => (
                    <li key={tb.id}>{tb.title}</li>
                  ))}
                </ul>
              </div>
            )}

            {!offlineMode && !canManageUniversityControlled && !cert.withdrawnAt && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={busyId === cert.id}
                  checked={Boolean(
                    cert.showTeachBacks ||
                      (cert.creditedTeachBacks &&
                        cert.creditedTeachBacks.length > 0),
                  )}
                  onChange={(e) =>
                    void updateCert(
                      cert.id,
                      { showTeachBacks: e.target.checked },
                      e.target.checked
                        ? "Listed your published teach-backs on this certificate."
                        : "Hid teach-backs from this certificate.",
                    )
                  }
                />
                <span>
                  Show my published teach-backs on this certificate (off by
                  default)
                </span>
              </label>
            )}

            <div className="row flow items-center">
              <button
                type="button"
                className="btn compact"
                onClick={() => downloadCertificatePdfInBrowser(cert)}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download PDF
              </button>
              {!offlineMode && (
                <>
                  <Link
                    className="btn compact pale"
                    href={`/verify?id=${encodeURIComponent(cert.id)}`}
                  >
                    Open verify link
                  </Link>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => copyVerifyLink(cert.id)}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    {copiedId === cert.id ? "Copied link" : "Copy verify link"}
                  </button>
                </>
              )}
            </div>

            {!offlineMode && (
              <div className="border-t pt-2 space-y-2">
                {cert.withdrawnAt ? (
                  <div className="text-[#8A1F11] font-semibold inline-flex items-center gap-1">
                    <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                    Withdrawn on {new Date(cert.withdrawnAt).toLocaleDateString()}
                  </div>
                ) : (
                  <>
                    <div className="row between flow">
                      <span className="inline-flex items-center gap-1">
                        {cert.publicVerificationEnabled ? (
                          <>
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-[#1F6F54]"
                              aria-hidden="true"
                            />
                            Public verification is ON
                          </>
                        ) : (
                          "Public verification is OFF (private)"
                        )}
                      </span>
                      <div className="row flow">
                        {canEditPublic && (
                          <button
                            type="button"
                            disabled={busyId === cert.id}
                            className="btn compact pale"
                            onClick={() =>
                              void updateCert(
                                cert.id,
                                {
                                  publicVerificationEnabled:
                                    !cert.publicVerificationEnabled,
                                },
                                cert.publicVerificationEnabled
                                  ? "Turned public verification off."
                                  : "Turned public verification on.",
                              )
                            }
                          >
                            {cert.publicVerificationEnabled
                              ? "Turn public lookup off"
                              : "Turn public lookup on"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === cert.id}
                          className="text-link text-[#8A1F11]"
                          onClick={() => {
                            if (
                              !confirm(
                                "Withdraw this certificate? The lookup page will show it as withdrawn and it cannot be re-enabled.",
                              )
                            )
                              return;
                            void updateCert(
                              cert.id,
                              { withdraw: true },
                              "Certificate withdrawn.",
                            );
                          }}
                        >
                          Withdraw
                        </button>
                      </div>
                    </div>

                    {cert.isUniversityManagedStudent &&
                      !canManageUniversityControlled && (
                        <p className="opacity-75">
                          Because this is a university-made student account,
                          your university controls turning public lookup on and
                          choosing which fields are shown. You can withdraw it
                          at any time.
                        </p>
                      )}

                    {canEditPublic && (
                      <fieldset className="space-y-1">
                        <legend className="font-semibold opacity-80">
                          Fields shown when verified publicly:
                        </legend>
                        <div className="row flow">
                          {(
                            [
                              ["learnerName", "Display name"],
                              ["courseTitle", "Course title"],
                              ["universityName", "University & branding"],
                              ["completionDate", "Completion date"],
                              ["summary", "What was built/done"],
                              ...(!cert.isUniversityManagedStudent
                                ? ([
                                    ["teachBacks", "Published teach-backs"],
                                  ] as const)
                                : []),
                            ] as const
                          ).map(([fieldKey, label]) => (
                            <label
                              key={fieldKey}
                              className="inline-flex items-center gap-1 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(cert.publicFields[fieldKey])}
                                onChange={(e) =>
                                  void updateCert(
                                    cert.id,
                                    {
                                      publicFields: {
                                        [fieldKey]: e.target.checked,
                                      },
                                    },
                                    "Updated public certificate fields.",
                                  )
                                }
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    )}
                  </>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
