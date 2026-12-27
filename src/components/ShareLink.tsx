"use client";

import { useState } from "react";
import { Link2 } from "lucide-react";

export function ShareLink({
  universityId,
  courseId,
}: {
  universityId: string;
  courseId?: string;
}) {
  const [status, setStatus] = useState("");
  async function copy() {
    const url = new URL("/university", window.location.origin);
    url.searchParams.set("id", universityId);
    if (courseId) {
      url.searchParams.set("course", courseId);
      url.hash = courseId;
    }
    try {
      await navigator.clipboard.writeText(url.href);
      setStatus("Copied");
      setTimeout(() => setStatus(""), 2200);
    } catch {
      setStatus(url.href);
    }
  }
  return (
    <div className="row flow my-2">
      <button type="button" className="text-link" onClick={copy}>
        <Link2 size={16} /> Copy {courseId ? "course" : "university"} link
      </button>
      <small role="status">{status}</small>
    </div>
  );
}
