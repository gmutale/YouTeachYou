"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, ShieldAlert, Trash2 } from "lucide-react";
import {
  ALL_API_SCOPES,
  API_SCOPE_DESCRIPTIONS,
  DEFAULT_TOKEN_EXPIRY_DAYS,
  MAX_TOKEN_EXPIRY_DAYS,
  type ApiTokenSummary,
} from "@/lib/apiTokens";
import type { ApiScope } from "@/lib/types";

function formatDate(iso?: string): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ApiTokensPanel({
  initialTokens,
}: {
  initialTokens: ApiTokenSummary[];
}) {
  const [tokens, setTokens] = useState<ApiTokenSummary[]>(initialTokens);
  const [name, setName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<ApiScope[]>([
    "read",
    "content:write",
  ]);
  const [expiresInDays, setExpiresInDays] = useState<number>(
    DEFAULT_TOKEN_EXPIRY_DAYS,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<{
    rawToken: string;
    name: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  function toggleScope(scope: ApiScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/account/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          scopes: selectedScopes,
          expiresInDays,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        rawToken?: string;
        token?: ApiTokenSummary;
        error?: string;
      };
      if (!res.ok || !data.rawToken || !data.token) {
        setError(data.error || "Could not create API token.");
        return;
      }
      setTokens((prev) => [data.token!, ...prev]);
      setNewlyCreatedToken({ rawToken: data.rawToken, name: data.token.name });
      setCopied(false);
      setName("");
    } catch {
      setError("Could not create API token. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(tokenId: string, tokenName: string) {
    if (
      !confirm(
        `Revoke "${tokenName}" right away? Any script or agent using it will stop working immediately.`,
      )
    ) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(
        `/api/account/tokens?id=${encodeURIComponent(tokenId)}`,
        { method: "DELETE" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        token?: ApiTokenSummary;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setError(data.error || "Could not revoke token.");
        return;
      }
      setTokens((prev) =>
        prev.map((t) => (t.id === tokenId ? data.token! : t)),
      );
    } catch {
      setError("Could not revoke token. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  async function copyRawToken() {
    if (!newlyCreatedToken) return;
    try {
      await navigator.clipboard.writeText(newlyCreatedToken.rawToken);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="panel space-y-5" aria-labelledby="api-tokens-heading">
      <div>
        <div className="kicker">Personal API tokens</div>
        <h2 id="api-tokens-heading" className="mt-1">
          API tokens
        </h2>
        <p className="mt-1">
          Create personal tokens for scripts or AI agents acting on your behalf.
          A token only acts as your account and can never do more than you can
          do in the website. Only a cryptographic hash is stored — we never
          store the raw token.
        </p>
      </div>

      {newlyCreatedToken && (
        <div
          className="rounded-lg border-2 border-[#b6421e] bg-[#fff6eb] p-4 space-y-3"
          role="status"
        >
          <div className="row between flow">
            <strong className="text-[#8c3517] flex items-center gap-2">
              <ShieldAlert size={18} />
              Copy your new token for &ldquo;{newlyCreatedToken.name}&rdquo; now
            </strong>
            <button
              type="button"
              className="text-link text-xs"
              onClick={() => setNewlyCreatedToken(null)}
            >
              I have saved it — hide token
            </button>
          </div>
          <p className="text-sm text-[#172f31] !m-0">
            This is the only time this token will be shown. Store it in a
            password manager or environment variable (<code>YTY_TOKEN</code>)
            and never paste it into a URL or public code repository.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded bg-white px-3 py-2 text-sm border border-[#d9ded6] break-all select-all flex-1">
              {newlyCreatedToken.rawToken}
            </code>
            <button
              type="button"
              className="btn compact"
              onClick={copyRawToken}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "Copied" : "Copy token"}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="notice" role="alert">
          {error}
        </div>
      )}

      <form className="fields" onSubmit={handleCreate}>
        <label>
          Token name
          <input
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Course builder script or Laptop CLI"
          />
        </label>

        <fieldset className="w-full space-y-2 border border-[#d9ded6] rounded-lg p-3 bg-[#fffefa]">
          <legend className="px-1 text-sm font-semibold text-[#172f31]">
            Scopes (choose only what this token needs)
          </legend>
          {ALL_API_SCOPES.map((scope) => (
            <label
              key={scope}
              className="flex items-start gap-2.5 text-sm font-normal cursor-pointer"
            >
              <input
                type="checkbox"
                checked={selectedScopes.includes(scope)}
                onChange={() => toggleScope(scope)}
                className="!w-4 !h-4 !mt-1 !inline-block shrink-0"
              />
              <span>
                <code className="font-semibold text-[#164a43]">{scope}</code>
                <span className="block text-xs text-[#506763]">
                  {API_SCOPE_DESCRIPTIONS[scope]}
                </span>
              </span>
            </label>
          ))}
        </fieldset>

        <label>
          Expires in (days — default {DEFAULT_TOKEN_EXPIRY_DAYS}, max{" "}
          {MAX_TOKEN_EXPIRY_DAYS})
          <input
            type="number"
            min={1}
            max={MAX_TOKEN_EXPIRY_DAYS}
            required
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(Number(e.target.value))}
          />
        </label>

        <button
          type="submit"
          className="btn"
          disabled={busy || !name.trim() || selectedScopes.length === 0}
        >
          <KeyRound size={16} />
          Create API token
        </button>
      </form>

      <div className="space-y-3 pt-2 border-t border-[#d9ded6]">
        <h3 className="!m-0">Your tokens</h3>
        {tokens.length === 0 ? (
          <p className="text-sm">You have not created any API tokens yet.</p>
        ) : (
          <div className="space-y-2">
            {tokens.map((tok) => (
              <div
                key={tok.id}
                className="rounded-lg border border-[#d9ded6] bg-[#fffefa] p-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{tok.name}</strong>
                    <code className="text-xs px-1.5 py-0.5 rounded bg-[#eeefe6]">
                      ••••{tok.last4}
                    </code>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        tok.status === "active"
                          ? "bg-[#dcebe2] text-[#164a43]"
                          : tok.status === "revoked"
                            ? "bg-[#f8dfd8] text-[#8c3517]"
                            : "bg-[#e8e7df] text-[#506763]"
                      }`}
                    >
                      {tok.status}
                    </span>
                  </div>
                  <div className="text-xs text-[#506763] flex flex-wrap gap-x-3 gap-y-1">
                    <span>
                      Scopes:{" "}
                      {tok.scopes.map((s) => (
                        <code key={s} className="mr-1">
                          {s}
                        </code>
                      ))}
                    </span>
                    <span>Last used: {formatDate(tok.lastUsedAt)}</span>
                    <span>Expires: {formatDate(tok.expiresAt)}</span>
                    {tok.revokedAt && (
                      <span>Revoked: {formatDate(tok.revokedAt)}</span>
                    )}
                  </div>
                </div>
                {tok.status === "active" && (
                  <button
                    type="button"
                    className="btn compact pale text-[#8c3517]"
                    disabled={busy}
                    onClick={() => void handleRevoke(tok.id, tok.name)}
                  >
                    <Trash2 size={14} />
                    Revoke now
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
