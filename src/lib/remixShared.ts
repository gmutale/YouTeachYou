import type {
  CourseListingType,
  CourseRemixAttribution,
  CourseRemixOrigin,
  CourseRemixSettings,
  CourseRemixTerms,
} from "./types.ts";

export interface RemixTermsOption {
  value: CourseRemixTerms;
  label: string;
  description: string;
}

export const COURSE_REMIX_TERMS_OPTIONS: readonly RemixTermsOption[] = [
  {
    value: "not-remixable",
    label: "Not remixable",
    description:
      "Remixing is off. Other teachers cannot copy this course into their university.",
  },
  {
    value: "credit",
    label: "Remix with credit",
    description:
      "Teachers at other universities can remix this course into their own draft with a permanent link back to you.",
  },
  {
    value: "credit-noncommercial",
    label: "Remix with credit, not for sale",
    description:
      "Teachers can remix this course with permanent credit, and any remix must stay free (cannot be listed as a paid course).",
  },
];

export const VALID_COURSE_REMIX_TERMS: readonly CourseRemixTerms[] = [
  "not-remixable",
  "credit",
  "credit-noncommercial",
];

export function normalizeRemixSettings(
  settings?: Partial<CourseRemixSettings> | null,
): Required<CourseRemixSettings> {
  const rawTerms = settings?.terms;
  const terms: CourseRemixTerms =
    rawTerms === "credit" || rawTerms === "credit-noncommercial"
      ? rawTerms
      : "not-remixable";
  return {
    terms,
    allowFileCopy:
      terms === "not-remixable" ? false : Boolean(settings?.allowFileCopy),
  };
}

export function formatRemixTermsLabel(
  settings?: Partial<CourseRemixSettings> | null,
): string {
  const normalized = normalizeRemixSettings(settings);
  return (
    COURSE_REMIX_TERMS_OPTIONS.find((o) => o.value === normalized.terms)
      ?.label ?? "Not remixable"
  );
}

export function formatRemixTermsDetail(
  settings?: Partial<CourseRemixSettings> | null,
): string {
  const normalized = normalizeRemixSettings(settings);
  const label = formatRemixTermsLabel(normalized);
  if (normalized.terms === "not-remixable") return label;
  return normalized.allowFileCopy
    ? `${label} · Uploaded files can be copied`
    : `${label} · Uploaded files not copied`;
}

export function isCourseNotForSale(course: {
  remixOrigin?: Pick<CourseRemixOrigin, "termsAtRemix" | "chain">;
  remixAttribution?: Pick<
    CourseRemixAttribution,
    "notForSale" | "termsAtRemix" | "chain"
  >;
}): boolean {
  if (course.remixAttribution) {
    if (course.remixAttribution.notForSale) return true;
    if (course.remixAttribution.termsAtRemix === "credit-noncommercial") {
      return true;
    }
    return course.remixAttribution.chain.some(
      (entry) => entry.terms === "credit-noncommercial",
    );
  }
  const origin = course.remixOrigin;
  if (!origin) return false;
  if (origin.termsAtRemix === "credit-noncommercial") return true;
  return origin.chain.some((entry) => entry.terms === "credit-noncommercial");
}

export function buildRemixAttribution(
  origin?: CourseRemixOrigin,
): CourseRemixAttribution | undefined {
  if (!origin) return undefined;
  return {
    sourceCourseId: origin.sourceCourseId,
    sourceCourseTitle: origin.sourceCourseTitle,
    sourceAuthorName: origin.sourceAuthorName,
    sourceUniversityId: origin.sourceUniversityId,
    sourceUniversityName: origin.sourceUniversityName,
    termsAtRemix: origin.termsAtRemix,
    filesCopied: origin.filesCopied,
    remixedAt: origin.remixedAt,
    chain: origin.chain.map((entry) => ({ ...entry })),
    notForSale: isCourseNotForSale({ remixOrigin: origin }),
  };
}

export function formatCourseListingLabel(
  listingType?: CourseListingType,
  priceCents?: number,
  currency = "USD",
): string {
  if (listingType !== "paid") return "Free";
  if (typeof priceCents === "number" && priceCents > 0) {
    const dollars = (priceCents / 100).toFixed(priceCents % 100 === 0 ? 0 : 2);
    const code = (currency || "USD").toUpperCase();
    return code === "USD" ? `Paid · $${dollars}` : `Paid · ${code} ${dollars}`;
  }
  return "Paid";
}
