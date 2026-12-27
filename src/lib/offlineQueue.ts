export interface QueuedSubmission {
  localId: string;
  universityId: string;
  courseId: string;
  itemId: string;
  answerText?: string;
  attachmentName?: string;
  attachmentDataUrl?: string;
  queuedAt: string;
}

const QUEUE_KEY = "yty_assignment_queue_v1";

export function loadSubmissionQueue(): QueuedSubmission[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueSubmission(
  entry: Omit<QueuedSubmission, "localId" | "queuedAt">,
): QueuedSubmission[] {
  const next: QueuedSubmission[] = [
    ...loadSubmissionQueue(),
    {
      ...entry,
      localId: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      queuedAt: new Date().toISOString(),
    },
  ];
  localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
  return next;
}

export async function flushSubmissionQueue(): Promise<{
  sent: number;
  remaining: QueuedSubmission[];
}> {
  const queue = loadSubmissionQueue();
  if (!queue.length) return { sent: 0, remaining: [] };

  const remaining: QueuedSubmission[] = [];
  let sent = 0;

  for (const item of queue) {
    try {
      const res = await fetch("/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item),
      });
      if (res.ok) {
        sent += 1;
      } else if (res.status >= 500) {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return { sent, remaining };
}
