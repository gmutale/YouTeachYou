import { type SentenceSegment, splitIntoSentences } from "../readAloud.ts";
import type { TtsCharacterAlignment, TtsSentenceTiming } from "./types.ts";

export interface ParagraphRange {
  index: number;
  start: number;
  end: number;
  text: string;
  sentenceIndices: number[];
}

/**
 * Builds sentence-level timings from ElevenLabs character-level timestamps.
 *
 * ElevenLabs returns arrays of `characters`, `character_start_times_seconds`,
 * and `character_end_times_seconds`. We map each sentence segment from
 * `splitIntoSentences(text)` onto the alignment character sequence so the
 * browser can highlight the active sentence accurately as `<audio>` plays.
 */
export function buildSentenceTimingsFromAlignment(
  text: string,
  alignment?: TtsCharacterAlignment | null,
): TtsSentenceTiming[] {
  const sentences = splitIntoSentences(text);
  if (sentences.length === 0 || !alignment) return [];

  const chars = alignment.characters ?? [];
  const starts = alignment.characterStartTimesSeconds ?? [];
  const ends = alignment.characterEndTimesSeconds ?? [];
  const count = Math.min(chars.length, starts.length, ends.length);
  if (count === 0) return [];

  // Exact-length fast path when alignment matches the input string 1-to-1
  const joined = chars.slice(0, count).join("");
  const timings: TtsSentenceTiming[] = [];

  if (joined === text) {
    for (const seg of sentences) {
      const startIdx = Math.max(0, Math.min(count - 1, seg.start));
      const endIdx = Math.max(startIdx, Math.min(count - 1, seg.end - 1));
      const startTime = starts[startIdx];
      const endTime = ends[endIdx];
      if (Number.isFinite(startTime) && Number.isFinite(endTime)) {
        timings.push({
          index: seg.index,
          startChar: seg.start,
          endChar: seg.end,
          startTimeSeconds: Math.max(0, roundTime(startTime)),
          endTimeSeconds: Math.max(roundTime(startTime), roundTime(endTime)),
        });
      }
    }
    return timings;
  }

  // Fallback cursor alignment when ElevenLabs normalises whitespace or numbers
  let searchPos = 0;
  for (const seg of sentences) {
    const trimmed = seg.text.trim();
    if (!trimmed) continue;
    let foundAt = joined.indexOf(trimmed, searchPos);
    if (foundAt === -1) {
      // Try matching the first 16 non-empty chars (e.g. if numbers were expanded)
      const prefix = trimmed.slice(0, Math.min(16, trimmed.length));
      foundAt = joined.indexOf(prefix, searchPos);
    }
    if (foundAt === -1) {
      // Proportional estimate within the remaining alignment span
      const ratioStart = text.length > 0 ? seg.start / text.length : 0;
      const ratioEnd = text.length > 0 ? seg.end / text.length : 1;
      const estStartIdx = Math.min(
        count - 1,
        Math.max(searchPos, Math.floor(ratioStart * count)),
      );
      const estEndIdx = Math.min(
        count - 1,
        Math.max(estStartIdx, Math.floor(ratioEnd * count) - 1),
      );
      const st = starts[estStartIdx];
      const et = ends[estEndIdx];
      if (Number.isFinite(st) && Number.isFinite(et)) {
        timings.push({
          index: seg.index,
          startChar: seg.start,
          endChar: seg.end,
          startTimeSeconds: Math.max(0, roundTime(st)),
          endTimeSeconds: Math.max(roundTime(st), roundTime(et)),
        });
      }
      continue;
    }

    const endPos = Math.min(count - 1, foundAt + trimmed.length - 1);
    const st = starts[foundAt];
    const et = ends[endPos];
    if (Number.isFinite(st) && Number.isFinite(et)) {
      timings.push({
        index: seg.index,
        startChar: seg.start,
        endChar: seg.end,
        startTimeSeconds: Math.max(0, roundTime(st)),
        endTimeSeconds: Math.max(roundTime(st), roundTime(et)),
      });
    }
    searchPos = Math.min(count, endPos + 1);
  }

  return timings;
}

function roundTime(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

export function estimateDurationFromAlignment(
  alignment?: TtsCharacterAlignment | null,
): number | undefined {
  if (!alignment?.characterEndTimesSeconds?.length) return undefined;
  let maxEnd = 0;
  for (const t of alignment.characterEndTimesSeconds) {
    if (Number.isFinite(t) && t > maxEnd) maxEnd = t;
  }
  return maxEnd > 0 ? roundTime(maxEnd) : undefined;
}

/**
 * Finds the active sentence index for a given audio playback timestamp.
 */
export function findActiveSentenceForTime(
  timings: readonly TtsSentenceTiming[] | undefined,
  currentTimeSeconds: number,
): number | null {
  if (!timings || timings.length === 0 || !Number.isFinite(currentTimeSeconds)) {
    return null;
  }
  const t = Math.max(0, currentTimeSeconds);
  for (let i = 0; i < timings.length; i += 1) {
    const cur = timings[i];
    const next = timings[i + 1];
    if (t >= cur.startTimeSeconds && t <= cur.endTimeSeconds) {
      return cur.index;
    }
    // During short pauses between sentences, stay on the sentence that just ended
    // until the next one begins.
    if (next && t > cur.endTimeSeconds && t < next.startTimeSeconds) {
      return cur.index;
    }
  }
  if (t < timings[0].startTimeSeconds) return timings[0].index;
  return timings[timings.length - 1].index;
}

/**
 * Splits text into paragraph ranges mapped to sentence indices so that when
 * sentence timings are missing, playback highlights by paragraph.
 */
export function splitIntoParagraphRanges(
  text: string,
  sentences?: readonly SentenceSegment[],
): ParagraphRange[] {
  if (!text || !text.trim()) return [];
  const segs = sentences ?? splitIntoSentences(text);
  const ranges: ParagraphRange[] = [];
  const regex = /[^\r\n]+(?:\r?\n(?![\r\n])[^\r\n]+)*/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    if (!raw.trim()) continue;
    const start = match.index;
    const end = start + raw.length;
    const sentenceIndices = segs
      .filter((s) => s.start >= start && s.end <= end)
      .map((s) => s.index);
    ranges.push({
      index: ranges.length,
      start,
      end,
      text: raw.trim(),
      sentenceIndices,
    });
  }
  return ranges;
}

/**
 * Paragraph-level highlighting fallback when sentence timings are unavailable.
 * Allocates duration proportionally by paragraph character length.
 */
export function findActiveParagraphRangeForTime(
  text: string,
  currentTimeSeconds: number,
  durationSeconds: number,
  sentences?: readonly SentenceSegment[],
): ParagraphRange | null {
  const paragraphs = splitIntoParagraphRanges(text, sentences);
  if (paragraphs.length === 0) return null;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return paragraphs[0];
  }
  const progress = Math.min(
    1,
    Math.max(0, currentTimeSeconds / durationSeconds),
  );
  const totalChars = paragraphs.reduce((acc, p) => acc + p.text.length, 0);
  if (totalChars <= 0) return paragraphs[0];

  const targetChar = progress * totalChars;
  let running = 0;
  for (const para of paragraphs) {
    running += para.text.length;
    if (targetChar <= running) {
      return para;
    }
  }
  return paragraphs[paragraphs.length - 1];
}
