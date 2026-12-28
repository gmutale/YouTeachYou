"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import type { ApiAuditEntry } from "@/lib/types";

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

export function ApiAuditPanel({
  initialEntries,
  isAdmin,
  defaultAll = false,
}: {
  initialEntries: ApiAuditEntry[];
  isAdmin: boolean;
  defaultAll?: boolean;
}) {
  const [entries, setEntries] = useState<ApiAuditEntry[]>(initialEntries);
  const [showAll, setShowAll] = useState(defaultAll && isAdmin);
  const [loading, setLoading] = useState(false);

  async function refresh(nextAll: boolean) {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/account/audit?limit=100${nextAll ? "&all=true" : ""}`,
      );
      if (res.ok) {
        const data = (await res.json()) as { entries: ApiAuditEntry[] };
        setEntries(data.entries ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  function handleScopeToggle(nextAll: boolean) {
    setShowAll(nextAll);
    void refresh(nextAll);
  }

  return (
    <section className="panel space-y-4" aria-labelledby="api-audit-heading">
      <div className="row between flow">
        <div>
          <div className="kicker">API audit log</div>
          <h2 id="api-audit-heading" className="mt-1">
            {showAll ? "All platform API writes" : "Your API activity"}
          </h2>
          <p className="mt-1">
            Every write request made through the API is recorded with the
            account, token name, route, target, and timestamp. Token values are
            never stored or logged.
          </p>
        </div>
        <div className="row flow">
          {isAdmin && (
            <div className="row gap-1">
              <button
                type="button"
                className={`btn compact ${!showAll ? "" : "pale"}`}
                onClick={() => handleScopeToggle(false)}
                disabled={loading}
              >
                My activity
              </button>
              <button
                type="button"
                className={`btn compact ${showAll ? "" : "pale"}`}
                onClick={() => handleScopeToggle(true)}
                disabled={loading}
              >
                All users (admin)
              </button>
            </div>
          )}
          <button
            type="button"
            className="btn compact pale"
            onClick={() => void refresh(showAll)}
            disabled={loading}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="text-sm">No API write activity recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-[#d9ded6] text-xs uppercase text-[#506763]">
                <th className="py-2 pr-3">Time</th>
                {showAll && <th className="py-2 pr-3">User</th>}
                <th className="py-2 pr-3">Token</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Target</th>
                <th className="py-2 pr-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr
                  key={e.id}
                  className="border-b border-[#e5e9e2] align-top"
                >
                  <td className="py-2 pr-3 whitespace-nowrap text-xs text-[#506763]">
                    {formatTime(e.timestamp)}
                  </td>
                  {showAll && (
                    <td className="py-2 pr-3 text-xs">{e.userEmail}</td>
                  )}
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <span className="font-medium">{e.tokenName}</span>{" "}
                    <code className="text-xs text-[#506763]">
                      ••••{e.tokenLast4}
                    </code>
                  </td>
                  <td className="py-2 pr-3">
                    <code className="text-xs font-semibold">{e.method}</code>{" "}
                    <code className="text-xs">{e.route}</code>
                    {e.summary && (
                      <div className="text-xs text-[#506763] mt-0.5">
                        {e.summary}
                      </div>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-xs text-[#506763]">
                    {e.targetType ? `${e.targetType}` : "—"}
                    {e.targetId ? (
                      <code className="block text-[11px]">{e.targetId}</code>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        e.status >= 200 && e.status < 300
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
