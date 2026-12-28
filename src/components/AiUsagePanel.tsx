"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import type { AiUsageLogEntry } from "@/lib/types";

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function AiUsagePanel({
  initialEntries,
  initialSummary,
}: {
  initialEntries: AiUsageLogEntry[];
  initialSummary: {
    totalCalls: number;
    totalInputChars: number;
    totalOutputChars: number;
    totalTokens: number;
  };
}) {
  const [entries, setEntries] = useState<AiUsageLogEntry[]>(initialEntries);
  const [summary, setSummary] = useState(initialSummary);
  const [loading, setLoading] = useState(false);

  async function refresh() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/ai-usage?limit=100");
      if (res.ok) {
        const data = (await res.json()) as {
          entries: AiUsageLogEntry[];
          summary: typeof initialSummary;
        };
        setEntries(data.entries ?? []);
        if (data.summary) setSummary(data.summary);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel space-y-4" aria-labelledby="ai-usage-heading">
      <div className="row between flow">
        <div>
          <div className="kicker">Prompt-to-build usage</div>
          <h2 id="ai-usage-heading" className="mt-1">
            AI provider call log
          </h2>
          <p className="mt-1">
            Every AI provider call logs its size (characters, tokens when
            reported, and latency) for site-owner cost visibility.
          </p>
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
          <div className="text-xs text-[#506763]">Total calls</div>
          <div className="text-lg font-bold">{summary.totalCalls}</div>
        </div>
        <div className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3">
          <div className="text-xs text-[#506763]">Input chars</div>
          <div className="text-lg font-bold">
            {summary.totalInputChars.toLocaleString()}
          </div>
        </div>
        <div className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3">
          <div className="text-xs text-[#506763]">Output chars</div>
          <div className="text-lg font-bold">
            {summary.totalOutputChars.toLocaleString()}
          </div>
        </div>
        <div className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3">
          <div className="text-xs text-[#506763]">Reported tokens</div>
          <div className="text-lg font-bold">
            {summary.totalTokens.toLocaleString()}
          </div>
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="text-sm">No AI provider calls recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#d9ded6] text-xs uppercase text-[#506763]">
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Creator</th>
                <th className="py-2 pr-3">Provider / Model</th>
                <th className="py-2 pr-3">Phase</th>
                <th className="py-2 pr-3">Size</th>
                <th className="py-2 pr-3">Latency</th>
                <th className="py-2 pr-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr
                  key={e.id}
                  className="border-b border-[#e5e9e2] align-top text-xs"
                >
                  <td className="whitespace-nowrap py-2 pr-3 text-[#506763]">
                    {formatTime(e.timestamp)}
                  </td>
                  <td className="py-2 pr-3">
                    {e.userEmail}
                    <code className="block text-[11px] text-[#506763]">
                      {e.buildId}
                    </code>
                  </td>
                  <td className="py-2 pr-3">
                    <span className="font-medium">{e.provider}</span>
                    <code className="block text-[11px] text-[#506763]">
                      {e.model}
                    </code>
                  </td>
                  <td className="py-2 pr-3 uppercase">{e.phase}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {e.inputChars.toLocaleString()} in /{" "}
                    {e.outputChars.toLocaleString()} out chars
                    {typeof e.totalTokens === "number" && (
                      <div className="text-[#506763]">
                        {e.totalTokens.toLocaleString()} tokens
                      </div>
                    )}
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {e.latencyMs} ms
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 font-semibold ${
                        e.status === "ok"
                          ? "bg-[#dcebe2] text-[#164a43]"
                          : "bg-[#f8dfd8] text-[#8c3517]"
                      }`}
                    >
                      {e.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
