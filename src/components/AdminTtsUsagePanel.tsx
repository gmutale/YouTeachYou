"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { formatTtsString, getTtsStrings } from "@/lib/tts/i18n";
import type { AdminTtsUsageReport } from "@/lib/tts/service";

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdminTtsUsagePanel({
  initialReport,
  languageTag,
}: {
  initialReport: AdminTtsUsageReport;
  languageTag?: string;
}) {
  const strings = getTtsStrings(languageTag);
  const [report, setReport] = useState<AdminTtsUsageReport>(initialReport);
  const [loading, setLoading] = useState(false);

  async function refresh() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/tts-usage?limit=100", {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as AdminTtsUsageReport;
        setReport(data);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel space-y-4" aria-labelledby="tts-usage-heading">
      <div className="row between flow">
        <div>
          <div className="kicker">
            {strings.adminKicker} · {report.provider} (
            {report.configured ? "configured" : "key not set"})
          </div>
          <h2 id="tts-usage-heading" className="mt-1">
            {strings.adminHeading}
          </h2>
          <p className="mt-1">{strings.adminSubtitle}</p>
        </div>
        <button
          type="button"
          className="btn compact pale"
          onClick={() => void refresh()}
          disabled={loading}
        >
          <RefreshCw size={14} aria-hidden="true" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3">
          <div className="text-xs text-[#506763]">
            {formatTtsString(strings.adminMonthUsedLabel, {
              month: report.monthKey,
            })}
          </div>
          <div className="text-lg font-bold">
            {report.platformCharsUsed.toLocaleString()}
          </div>
        </div>
        <div className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3">
          <div className="text-xs text-[#506763]">
            {strings.adminPlatformLimitLabel}
          </div>
          <div className="text-lg font-bold">
            {report.platformLimit.toLocaleString()}
          </div>
        </div>
        <div className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3">
          <div className="text-xs text-[#506763]">
            {strings.adminPassLimitLabel}
          </div>
          <div className="text-lg font-bold">
            {report.perPassLimit.toLocaleString()}
          </div>
        </div>
        <div className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3">
          <div className="text-xs text-[#506763]">
            {strings.adminCallsThisMonthLabel}
          </div>
          <div className="text-lg font-bold">
            {report.generationsThisMonth}
            {report.errorsThisMonth > 0 && (
              <span className="ml-1 text-xs font-normal text-[#8A1F11]">
                ({report.errorsThisMonth} err)
              </span>
            )}
          </div>
        </div>
      </div>

      {report.byUser.length === 0 ? (
        <p className="text-sm">{strings.adminNoUsageYet}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#d9ded6] text-xs uppercase text-[#506763]">
                <th className="py-2 pr-3">Pass holder</th>
                <th className="py-2 pr-3">Characters ({report.monthKey})</th>
                <th className="py-2 pr-3">Generations</th>
              </tr>
            </thead>
            <tbody>
              {report.byUser.map((u) => (
                <tr
                  key={u.userEmail}
                  className="border-b border-[#e5e9e2] text-xs"
                >
                  <td className="py-2 pr-3">{u.userEmail}</td>
                  <td className="py-2 pr-3 font-mono">
                    {u.charsUsed.toLocaleString()} /{" "}
                    {report.perPassLimit.toLocaleString()}
                  </td>
                  <td className="py-2 pr-3">{u.generations}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {report.recentEntries.length > 0 && (
        <details>
          <summary className="text-xs font-semibold cursor-pointer">
            Recent TTS requests ({report.recentEntries.length})
          </summary>
          <div className="overflow-x-auto mt-2">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#d9ded6] uppercase text-[#506763]">
                  <th className="py-1.5 pr-3">Time</th>
                  <th className="py-1.5 pr-3">User</th>
                  <th className="py-1.5 pr-3">Lang / Voice</th>
                  <th className="py-1.5 pr-3">Chars</th>
                  <th className="py-1.5 pr-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {report.recentEntries.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-[#e5e9e2] align-top"
                  >
                    <td className="whitespace-nowrap py-1.5 pr-3 text-[#506763]">
                      {formatTime(entry.timestamp)}
                    </td>
                    <td className="py-1.5 pr-3">{entry.userEmail}</td>
                    <td className="py-1.5 pr-3">
                      {entry.languageTag} · <code>{entry.voiceId}</code>
                    </td>
                    <td className="py-1.5 pr-3 font-mono">
                      {entry.charCount.toLocaleString()}
                    </td>
                    <td className="py-1.5 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${
                          entry.status === "ok"
                            ? "bg-[#dcebe2] text-[#164a43]"
                            : "bg-[#f8dfd8] text-[#8c3517]"
                        }`}
                      >
                        {entry.status === "ok"
                          ? "ok"
                          : entry.errorCode || "error"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
