import type { Metadata } from "next";
import { UniversityBuilder } from "@/components/UniversityBuilder";
import { getCreatorBuildQuota, listBuildsForUser } from "@/lib/ai/buildManager";
import { getAiBuildLimits, isAiProviderConfigured } from "@/lib/ai/config";
import {
  getEffectiveFxRates,
  getPublicUserCreditBalanceCents,
} from "@/lib/credits";
import {
  getAvailableCoursesForLearner,
  getVisibleSuggestedPaths,
} from "@/lib/learningPaths";
import { attachMediaVariantsToUniversityView } from "@/lib/mediaProcessing";
import { attachRemixNoticesToUniversityView } from "@/lib/remix";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import {
  attachCourseDeletionEligibilityToUniversityView,
  attachCourseWithdrawalsToUniversityView,
  catalogue,
} from "@/lib/universities";
import {
  canPublishUniversity,
  getPassStatus,
  getUniversityPassStatus,
} from "@/lib/vetting";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const user = await getSessionUser();
  const db = readDb();
  const list = catalogue(
    db.universities,
    user.email,
    (owner) => canPublishUniversity(db, owner),
    undefined,
    (u) => getUniversityPassStatus(db, u.id, "branding"),
  );
  const mine = list.filter((u) => u.mine || u.invited);
  const active = params.id
    ? list.find((u) => u.id === params.id)
    : (mine.find(
        (u) => u.id === db.preferences[user.email]?.activeUniversityId,
      ) ?? mine[0]);

  if (!active || !active.brandingPass?.active) {
    return {
      title: active ? `${active.name} — You Teach You` : "You Teach You",
    };
  }

  return {
    title: `${active.name} — You Teach You`,
    ...(active.iconUrl
      ? { icons: { icon: active.iconUrl, apple: active.iconUrl } }
      : {}),
    manifest: `/api/universities/${encodeURIComponent(active.id)}/manifest`,
  };
}

export default async function UniversityPage({
  searchParams,
}: {
  searchParams: Promise<{
    id?: string;
    course?: string;
    new?: string;
    preview?: string;
  }>;
}) {
  const user = await getSessionUser();
  const params = await searchParams;
  const db = readDb();
  const list = catalogue(
    db.universities,
    user.email,
    (owner) => canPublishUniversity(db, owner),
    undefined,
    (u) => getUniversityPassStatus(db, u.id, "branding"),
  );
  const mine = list.filter((u) => u.mine || u.invited);
  const activeBase = params.id
    ? list.find((u) => u.id === params.id)
    : (mine.find(
        (u) => u.id === db.preferences[user.email]?.activeUniversityId,
      ) ?? mine[0]);
  const active = activeBase
    ? (attachCourseWithdrawalsToUniversityView(
        attachCourseDeletionEligibilityToUniversityView(
          attachRemixNoticesToUniversityView(
            attachMediaVariantsToUniversityView(activeBase, db),
            db,
            user.email,
          ),
          db,
        ),
        db,
        user.email,
      ) ?? undefined)
    : undefined;
  const editable = list
    .filter((u) => u.editor)
    .map(({ name, id }) => ({ name, id }));
  const suggestedPaths = active
    ? getVisibleSuggestedPaths(db, user.email, {
        universityId: active.id,
        preferredLanguage: user.preferredLanguage,
      })
    : [];
  const availableCourses =
    active && active.editor
      ? getAvailableCoursesForLearner(db, user.email, user.preferredLanguage)
      : [];
  const aiConfigured = isAiProviderConfigured();
  const aiQuota = user.isGuest
    ? undefined
    : getCreatorBuildQuota(db, user.email, getAiBuildLimits());
  const aiBuilds = user.isGuest
    ? []
    : listBuildsForUser(db, user.email, active?.id);
  const learnerPreview = Boolean(
    params.preview === "learner" && active?.editor && !user.isGuest,
  );
  const rawActiveUni = active
    ? db.universities.find((u) => u.id === active.id)
    : undefined;
  const ownerCertPass = rawActiveUni
    ? getPassStatus(db, rawActiveUni.ownerEmail, "certificates")
    : user.passes.certificates;
  const canIssueCertificates = user.isAdmin || ownerCertPass.active;
  const ownerCreditBalanceCents = rawActiveUni
    ? getPublicUserCreditBalanceCents(db, rawActiveUni.ownerEmail)
    : null;
  const fxRates = getEffectiveFxRates(db);

  return (
    <UniversityBuilder
      key={JSON.stringify([active?.id, params.new, params.course, learnerPreview])}
      requestedId={typeof params.id === "string" ? params.id : undefined}
      university={active}
      ownerCreditBalanceCents={ownerCreditBalanceCents}
      fxRates={fxRates}
      options={mine.map(({ name, id }) => ({ name, id }))}
      editableUniversities={editable}
      suggestedPaths={suggestedPaths}
      availableCourses={availableCourses}
      create={params.new === "1"}
      courseId={params.course}
      learnerPreview={learnerPreview}
      aiConfigured={aiConfigured}
      aiBuilderPaid={user.builderPaid}
      aiBuilderPassReason={user.builderPassReason}
      aiBuilderPriceConfigured={user.passPricing.builder.hasAnyPrice}
      aiQuota={aiQuota}
      aiBuilds={aiBuilds}
      guest={user.isGuest}
      ownerEmail={user.email}
      preferredLanguage={user.preferredLanguage}
      dataMode={user.dataMode}
      readAloudSpeed={user.readAloudSpeed}
      readAloudVoices={user.readAloudVoices}
      readAloudEnhanced={user.readAloudEnhanced}
      enhancedAudioAvailable={user.enhancedAudioAvailable}
      hasPass={user.voicePassActive}
      passReason={user.voicePassReason}
      voicePriceConfigured={user.passPricing.voice.hasAnyPrice}
      canIssueCertificates={canIssueCertificates}
      certificatesPassReason={ownerCertPass.reason}
      certificatesPriceConfigured={user.passPricing.certificates.hasAnyPrice}
      brandingPriceConfigured={user.passPricing.branding.hasAnyPrice}
      isStudentAccount={user.isStudentPinAccount}
    />
  );
}
