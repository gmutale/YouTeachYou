"use client";

import { Gauge } from "lucide-react";
import { isSlowOrMeteredConnection } from "@/lib/mediaVariants";
import type { DataModePreference } from "@/lib/types";
import { useLearnerDataMode, useNetworkInfo } from "@/lib/useNetworkInfo";

export function DataModeControl({
  initialMode = "auto",
  isGuest = false,
  compact = false,
}: {
  initialMode?: DataModePreference;
  isGuest?: boolean;
  compact?: boolean;
}) {
  const { dataMode, saving, updateDataMode } = useLearnerDataMode(
    initialMode,
    isGuest,
  );
  const connection = useNetworkInfo();
  const slowConnection = isSlowOrMeteredConnection(connection);

  if (compact) {
    return (
      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#164a43]">
        <Gauge size={14} aria-hidden="true" />
        <span className="sr-only">Data mode</span>
        <select
          aria-label="Data mode"
          value={dataMode}
          disabled={saving}
          onChange={(e) =>
            void updateDataMode(e.target.value as DataModePreference)
          }
          className="rounded border border-[#b6c5bd] bg-white px-2 py-1 text-xs font-medium text-[#172f31]"
        >
          <option value="auto">
            {slowConnection ? "Data: Auto (light)" : "Data: Auto"}
          </option>
          <option value="light">Data: Light mode</option>
          <option value="full">Data: Full quality</option>
        </select>
      </label>
    );
  }

  return (
    <div className="panel space-y-2">
      <div className="kicker">
        <Gauge size={14} aria-hidden="true" />
        Data mode
      </div>
      <p className="text-xs opacity-85">
        Save mobile data by loading smaller video, audio, and image versions by
        default. You can still switch any item to full quality with one tap.
      </p>
      <label className="block text-xs font-semibold">
        Default media version
        <select
          aria-label="Default media version"
          value={dataMode}
          disabled={saving}
          onChange={(e) =>
            void updateDataMode(e.target.value as DataModePreference)
          }
          className="mt-1 block w-full rounded border border-[#b6c5bd] bg-white px-2.5 py-2 text-sm font-normal text-[#172f31]"
        >
          <option value="auto">
            Automatic (light on slow/metered connections or university default)
          </option>
          <option value="light">Always use light versions by default</option>
          <option value="full">Always use full quality by default</option>
        </select>
      </label>
      {slowConnection && (
        <small className="block text-[#164a43]">
          Your connection currently reports as slow or metered — light versions
          are used in Automatic mode.
        </small>
      )}
    </div>
  );
}
