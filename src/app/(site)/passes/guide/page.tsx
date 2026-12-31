import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Coins,
  Heart,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { PassEmblem } from "@/components/PassBadge";
import {
  canAccessPassGuide,
  getPassGuideImageUrl,
  getPassGuideScreenshot,
} from "@/lib/passGuide";
import { getPassVisualTheme } from "@/lib/passVisuals";
import { getAllPassPricing } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pass User Guide — You Teach You",
  description:
    "Step-by-step visual guide for signed-in members on buying, setting up, and using all five You Teach You passes, including a full Branding Pass walkthrough.",
  robots: { index: false, follow: false },
};

function GuideFigure({
  slug,
  maxWidthClass,
}: {
  slug: string;
  maxWidthClass?: string;
}) {
  const shot = getPassGuideScreenshot(slug);
  if (!shot) return null;
  const widthClass =
    maxWidthClass ?? (shot.orientation === "tall" ? "max-w-md" : "w-full");

  return (
    <figure className={`space-y-2 ${widthClass}`}>
      <div className="overflow-hidden rounded-xl border border-[#d9ded6] bg-[#fffefa] shadow-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={getPassGuideImageUrl(shot.slug)}
          alt={shot.alt}
          loading="lazy"
          className="block w-full h-auto"
        />
      </div>
      <figcaption className="text-xs text-[var(--muted)] leading-relaxed">
        {shot.caption}
      </figcaption>
    </figure>
  );
}

export default async function PassGuidePage() {
  const user = await getSessionUser();

  if (!canAccessPassGuide(user)) {
    return (
      <section className="panel space-y-4 max-w-xl">
        <div className="kicker">
          <Lock size={14} aria-hidden="true" />
          Members only
        </div>
        <h1>Sign in to open the Pass User Guide</h1>
        <p className="text-sm opacity-90">
          The illustrated step-by-step guide to all five You Teach You passes
          (including Branding Pass setup screenshots) is available to signed-in
          users.
        </p>
        <div className="row flow">
          <Link
            className="btn compact"
            href={`/signin?next=${encodeURIComponent("/passes/guide")}`}
          >
            Sign in to read the guide
          </Link>
          <Link className="btn compact pale" href="/pricing">
            View public pricing
          </Link>
        </div>
      </section>
    );
  }

  const pricing = getAllPassPricing();

  const toc = [
    { id: "overview", label: "How passes work", kind: null as null },
    { id: "branding-pass", label: "Branding Pass (Full walkthrough)", kind: "branding" as const },
    { id: "publishing-pass", label: "Publishing Pass", kind: "publishing" as const },
    { id: "voice-pass", label: "Enhanced Voice Pass", kind: "voice" as const },
    { id: "certificate-pass", label: "Certificate Pass", kind: "certificates" as const },
    { id: "builder-pass", label: "Builder Pass", kind: "builder" as const },
    { id: "ngo-and-credits", label: "Free NGO passes, credits & expiry", kind: null as null },
  ];

  const brandVisual = getPassVisualTheme("branding");
  const pubVisual = getPassVisualTheme("publishing");
  const voiceVisual = getPassVisualTheme("voice");
  const certVisual = getPassVisualTheme("certificates");
  const builderVisual = getPassVisualTheme("builder");

  return (
    <div className="space-y-10 max-w-5xl">
      {/* Header */}
      <header className="space-y-3">
        <div className="kicker">
          <BookOpen size={14} aria-hidden="true" />
          Signed-in User Guide
        </div>
        <h1>How to use every You Teach You pass</h1>
        <p className="text-base opacity-90 max-w-3xl">
          A visual, screenshot-led walkthrough of all five passes — starting
          with a complete step-by-step guide to customising a university with
          the <strong>Branding Pass</strong>, followed by Publishing, Enhanced
          Voice, Certificate, and Builder passes.
        </p>

        {user.isStudentPinAccount && (
          <div
            role="status"
            className="panel text-sm border-[#c6d6cd] bg-[#edf5f0]"
          >
            <strong>Student ID &amp; PIN accounts are always free:</strong>{" "}
            Learners never buy or hold passes. You can read this guide to see
            how teachers and universities configure passes.
          </div>
        )}

        <div className="row flow pt-1">
          {!user.isStudentPinAccount && (
            <Link className="btn compact" href="/passes">
              Manage or buy passes
            </Link>
          )}
          <Link className="btn compact pale" href="/university">
            Open My university
          </Link>
          <Link className="btn compact pale" href="/account">
            View Account pass status
          </Link>
        </div>
      </header>

      {/* Quick Jump Navigation */}
      <nav
        aria-label="Pass guide contents"
        className="panel space-y-3"
      >
        <div className="kicker">Jump to a section</div>
        <div className="row flow">
          {toc.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="btn compact pale"
            >
              {item.kind && <PassEmblem kind={item.kind} size="xs" />}
              <span>{item.label}</span>
            </a>
          ))}
        </div>
      </nav>

      {/* Section 1: Overview */}
      <section
        id="overview"
        aria-labelledby="overview-heading"
        className="space-y-6"
      >
        <div className="space-y-2">
          <div className="kicker">Getting started</div>
          <h2 id="overview-heading">
            1. Understanding the five passes &amp; where to manage them
          </h2>
          <p className="text-sm max-w-3xl">
            Private study and manual course creation are always free. Paid
            features are split into five independent passes so you only pay for
            what you use: <strong>four account-level passes</strong> (Publishing,
            Enhanced Voice, Certificate, and Builder) and{" "}
            <strong>one per-university pass</strong> (Branding).
          </p>
        </div>

        <div className="grid gap-6 grid-cols-1 lg:grid-cols-2 items-start">
          <GuideFigure slug="passes-hub" />
          <GuideFigure slug="account-passes" />
        </div>

        <div className="panel space-y-2 text-sm">
          <h3 className="!mt-0 text-base">Quick rules to keep in mind</h3>
          <ul className="list-disc pl-5 space-y-1.5 text-[var(--muted)]">
            <li>
              <strong>Account passes vs. University passes:</strong> Publishing,
              Enhanced Voice, Certificate, and Builder belong to your account.{" "}
              <strong>Branding Pass belongs to one university</strong>, so if
              you own three universities and want all three branded, each
              university needs its own Branding Pass.
            </li>
            <li>
              <strong>Approval required on two passes:</strong> Publishing and
              Certificate passes also require one-time administrator creator
              approval to keep public classrooms and credentials trustworthy.
            </li>
            <li>
              <strong>Every pass is non-destructive on expiry:</strong> When a
              pass ends, your courses, learners, progress, issued certificates,
              downloaded offline packages, and saved branding settings stay
              intact.
            </li>
          </ul>
        </div>
      </section>

      {/* Section 2: Branding Pass Deep Dive */}
      <section
        id="branding-pass"
        aria-labelledby="branding-pass-heading"
        className="space-y-8 rounded-2xl border border-[#e6c7b4] bg-[#fffefa] p-6 sm:p-8"
        style={{ borderTop: `5px solid ${brandVisual.stripe}` }}
      >
        <div className="flex items-start gap-4">
          <PassEmblem kind="branding" size="lg" className="mt-0.5" />
          <div className="space-y-1.5">
            <div className="kicker" style={{ color: brandVisual.primary }}>
              Featured walkthrough · Per university ·{" "}
              {pricing.branding.plans.monthly?.priceLabel ?? "Check /pricing"}{" "}
              or {pricing.branding.plans.annual?.priceLabel ?? ""}
            </div>
            <h2 id="branding-pass-heading">
              2. How to use the Branding Pass (step-by-step)
            </h2>
            <p className="text-sm max-w-3xl">
              The Branding Pass gives <strong>one specific university</strong>{" "}
              its own logo, browser-tab &amp; offline-app icon, home-page banner
              image, contrast-checked main and accent colours, bundled
              offline-safe font, custom footer with up to three{" "}
              <code>https://</code> links, branded Student ID &amp; PIN sign-in
              page, and branded certificates &amp; offline packages.
            </p>
          </div>
        </div>

        {/* Step 2.1: Buy per university */}
        <div className="space-y-4 border-t border-[var(--line)] pt-6">
          <div className="space-y-1.5">
            <div className="kicker">Step 1 of 5</div>
            <h3>Buy or activate a Branding Pass for a chosen university</h3>
            <p className="text-sm max-w-3xl">
              Only the university&apos;s <strong>owner</strong> or an active{" "}
              <strong>collaborator</strong> who can edit its settings can buy a
              Branding Pass for it. (Approved not-for-profit owners and site
              admins automatically get Branding Pass free for every university
              they own.)
            </p>
          </div>

          <div className="grid gap-6 grid-cols-1 lg:grid-cols-12 items-start">
            <div className="lg:col-span-7">
              <GuideFigure slug="branding-checkout" />
            </div>
            <div className="lg:col-span-5 space-y-4">
              <ol className="list-decimal pl-5 space-y-2 text-sm text-[var(--muted)]">
                <li>
                  Open{" "}
                  <Link href="/passes?pass=branding" className="underline font-medium text-[var(--foreground)]">
                    /passes?pass=branding
                  </Link>{" "}
                  (or click <strong>Buy Branding Pass for this university</strong>{" "}
                  from <strong>/account</strong> or your university&apos;s{" "}
                  <strong>Settings</strong> panel).
                </li>
                <li>
                  Select the exact university in the{" "}
                  <strong>Choose university</strong> dropdown. The status card
                  below updates immediately to show whether that university is
                  active, in a grace period, or not active.
                </li>
                <li>
                  Choose <strong>Monthly</strong> or <strong>Annual</strong>,
                  pick your payment method, and complete Stripe Checkout. Only
                  the selected university is unlocked — your other universities
                  stay on the default You Teach You look unless they also have
                  their own pass.
                </li>
              </ol>

              <div className="panel space-y-2 text-xs">
                <div className="font-semibold text-[var(--foreground)]">
                  What you see before buying (locked mode)
                </div>
                <p className="!m-0">
                  Inside <strong>My university → Settings → Branding</strong>,
                  a university without a pass shows all fields in read-only mode
                  so you can see what&apos;s included, plus a direct purchase
                  button:
                </p>
              </div>
              <GuideFigure slug="branding-locked" maxWidthClass="max-w-sm" />
            </div>
          </div>
        </div>

        {/* Step 2.2: Upload Logo, Small Icon & Banner */}
        <div className="space-y-4 border-t border-[var(--line)] pt-6">
          <div className="space-y-1.5">
            <div className="kicker">Step 2 of 5</div>
            <h3>Upload your logo, small icon, and home-page banner</h3>
            <p className="text-sm max-w-3xl">
              Open your university at{" "}
              <Link href="/university" className="underline font-medium">
                /university
              </Link>
              , expand <strong>Settings</strong> in the right sidebar, and
              scroll to the <strong>Branding</strong> section. Every item is
              optional — upload only what you need.
            </p>
          </div>

          <div className="grid gap-6 grid-cols-1 lg:grid-cols-12 items-start">
            <div className="lg:col-span-5">
              <GuideFigure slug="branding-images" maxWidthClass="max-w-md" />
            </div>
            <div className="lg:col-span-7 space-y-4 text-sm">
              <div className="panel space-y-3">
                <h4 className="font-semibold text-[var(--foreground)]">
                  Image guidelines &amp; where each image appears
                </h4>
                <ul className="list-disc pl-5 space-y-2 text-[var(--muted)]">
                  <li>
                    <strong>University logo:</strong> Square image (PNG, JPG,
                    WebP, or GIF — recommended 256×256 px or larger). Appears on
                    your university hero, course pages, Discover cards, offline
                    packages, newly issued certificates, and the branded student
                    sign-in screen.
                  </li>
                  <li>
                    <strong>Small icon (browser tab &amp; offline shortcut):</strong>{" "}
                    Simple square mark (recommended 128×128 px or 192×192 px).
                    Shown in the browser tab favicon and used by the university
                    web app manifest when learners save your university as an
                    offline shortcut on their phone.
                  </li>
                  <li>
                    <strong>Home page banner image:</strong> Wide landscape
                    image (recommended 3:1 or 16:5 ratio, e.g. 1200×360 px).
                    Displayed across the top of your university home page.
                  </li>
                  <li>
                    <strong>Private &amp; safe by default:</strong> All three
                    images go through You Teach You&apos;s upload size and file
                    type checks and are stored privately on the platform — no
                    broken third-party image URLs.
                  </li>
                </ul>
              </div>
              <p className="text-xs text-[var(--muted)]">
                Tip: Images upload immediately when selected, then click{" "}
                <strong>Save</strong> at the bottom of Settings to persist the
                updated branding onto your university.
              </p>
            </div>
          </div>
        </div>

        {/* Step 2.3: Colours, Contrast Check, Bundled Font, Footer & Live Preview */}
        <div className="space-y-4 border-t border-[var(--line)] pt-6">
          <div className="space-y-1.5">
            <div className="kicker">Step 3 of 5</div>
            <h3>
              Choose contrast-checked colours, bundled font, and footer links
            </h3>
            <p className="text-sm max-w-3xl">
              Scroll just below the image uploads to configure your university&apos;s
              colours, typography, and footer — and watch everything update in
              real time in the <strong>Live Preview</strong> card at the bottom.
            </p>
          </div>

          <div className="grid gap-6 grid-cols-1 lg:grid-cols-12 items-start">
            <div className="lg:col-span-5">
              <GuideFigure
                slug="branding-colours-font"
                maxWidthClass="max-w-md"
              />
            </div>
            <div className="lg:col-span-7 space-y-4 text-sm">
              <div className="panel space-y-3">
                <h4 className="font-semibold text-[var(--foreground)]">
                  How the live contrast check works
                </h4>
                <p className="!my-0 text-[var(--muted)]">
                  Both your <strong>Main brand colour</strong> and{" "}
                  <strong>Accent colour</strong> are automatically checked for
                  WCAG AA readability (<strong>at least 4.5:1 contrast</strong>)
                  against every surface they touch: warm ivory paper, cards,
                  hero banners, white panels, and white button text.
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-[var(--muted)]">
                  <li>
                    <strong className="text-[#1F6F54]">
                      Green check (e.g. 9.2:1):
                    </strong>{" "}
                    Safe and readable everywhere — ready to save.
                  </li>
                  <li>
                    <strong className="text-[#8A1F11]">
                      Red warning (e.g. &ldquo;Too light — now 4.2:1&rdquo;):
                    </strong>{" "}
                    Look at the screenshot on the left — if a colour like{" "}
                    <code>#B45309</code> is slightly too light, the server
                    refuses to save it until you darken it (for example to{" "}
                    <code>#9A3412</code> or <code>#8C3517</code>).
                  </li>
                </ul>
              </div>

              <div className="panel space-y-3">
                <h4 className="font-semibold text-[var(--foreground)]">
                  Bundled offline-safe fonts &amp; footer rules
                </h4>
                <ul className="list-disc pl-5 space-y-1.5 text-[var(--muted)]">
                  <li>
                    <strong>5 bundled font pairings:</strong>{" "}
                    <em>Classic</em>, <em>Modern Sans</em>,{" "}
                    <em>Editorial Serif</em>, <em>Humanist</em>, and{" "}
                    <em>Technical</em>. All five work across all 7 platform
                    languages (<code>en</code>, <code>es</code>, <code>fr</code>,{" "}
                    <code>pt</code>, <code>sw</code>, <code>ny</code>,{" "}
                    <code>bem</code>) with zero external font downloads so pages
                    stay fast offline.
                  </li>
                  <li>
                    <strong>University footer:</strong> Add a short line of text
                    (up to 160 characters) and up to{" "}
                    <strong>three links</strong> (website, contact, privacy).
                    Every footer URL must start with <code>https://</code> and
                    renders as a clean plain link on your university&apos;s
                    pages and branded sign-in page.
                  </li>
                  <li>
                    <strong>Live Preview:</strong> Check the preview box before
                    clicking <strong>Save</strong> at the bottom of Settings.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        {/* Step 2.4: Live Branded Home Page */}
        <div className="space-y-4 border-t border-[var(--line)] pt-6">
          <div className="space-y-1.5">
            <div className="kicker">Step 4 of 5</div>
            <h3>See your branded university across the platform</h3>
            <p className="text-sm max-w-3xl">
              Once saved, your branding takes effect immediately on your
              university home page, course syllabi, Discover cards, newly
              downloaded offline course packages, and newly issued completion
              certificates. The top You Teach You navigation bar stays
              consistent so learners never lose their way.
            </p>
          </div>
          <GuideFigure slug="branding-home" />
        </div>

        {/* Step 2.5: Branded Student Sign-In */}
        <div className="space-y-4 border-t border-[var(--line)] pt-6">
          <div className="space-y-1.5">
            <div className="kicker">Step 5 of 5</div>
            <h3>Share your branded Student ID &amp; PIN sign-in link</h3>
            <p className="text-sm max-w-3xl">
              If your university uses internal Student ID &amp; PIN accounts on
              shared school devices, open{" "}
              <strong>Learners &amp; student accounts</strong> on your
              university page and click{" "}
              <strong>Copy branded student sign-in link</strong>. It gives you a
              direct link in the form{" "}
              <code>/signin?university=YOUR_UNIVERSITY_ID</code> showing your
              university&apos;s logo, name, colours, font, and footer:
            </p>
          </div>
          <GuideFigure slug="branding-signin" />

          <div className="panel space-y-2 text-xs">
            <div className="font-semibold text-[var(--foreground)]">
              What happens if you clone a university, transfer ownership, or let
              a Branding Pass expire?
            </div>
            <ul className="list-disc pl-5 space-y-1 text-[var(--muted)]">
              <li>
                <strong>When a Branding Pass expires:</strong> Your saved logo,
                icon, banner, colours, font, and footer are{" "}
                <strong>kept safely, never deleted</strong>. Your university
                temporarily displays the default You Teach You look until you
                renew — and everything returns automatically on renewal.
                Already-issued certificates and already-downloaded offline
                packages keep the branding they were made with.
              </li>
              <li>
                <strong>Cloning or remixing:</strong> Cloning a university
                copies its branding settings as a starting point, but{" "}
                <strong>not</strong> the Branding Pass — the new copy stays on
                the default look until it gets its own Branding Pass.
              </li>
              <li>
                <strong>Transferring ownership:</strong> Because the pass
                belongs to the university itself, transferring ownership keeps
                the Branding Pass active on that university.
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Section 3: Publishing Pass */}
      <section
        id="publishing-pass"
        aria-labelledby="publishing-pass-heading"
        className="panel space-y-5"
        style={{ borderTop: `4px solid ${pubVisual.stripe}` }}
      >
        <div className="flex items-start gap-4">
          <PassEmblem kind="publishing" size="lg" className="mt-0.5" />
          <div className="space-y-1">
            <div className="kicker" style={{ color: pubVisual.primary }}>
              Account-level · Requires creator approval ·{" "}
              {pricing.publishing.plans.monthly?.priceLabel ?? ""} or{" "}
              {pricing.publishing.plans.annual?.priceLabel ?? ""}
            </div>
            <h2 id="publishing-pass-heading">3. Publishing Pass</h2>
            <p className="text-sm max-w-3xl">
              Unlocks sharing universities and courses with learners, creating
              university-managed Student ID &amp; PIN accounts, and uploading
              course files (PDFs, images, audio, and video with automatic
              low-data versions).
            </p>
          </div>
        </div>

        <div className="grid gap-6 grid-cols-1 lg:grid-cols-12 items-start">
          <div className="lg:col-span-5">
            <GuideFigure slug="publishing-pass" maxWidthClass="max-w-md" />
          </div>
          <div className="lg:col-span-7 space-y-3 text-sm text-[var(--muted)]">
            <h3 className="text-base text-[var(--foreground)] !mt-0">
              How to use it
            </h3>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                Buy the Publishing Pass on{" "}
                <Link href="/passes?pass=publishing" className="underline text-[var(--foreground)]">
                  /passes?pass=publishing
                </Link>{" "}
                (or apply for free NGO status if you represent a charity or
                community school).
              </li>
              <li>
                Wait for your one-time administrator creator approval (shown on{" "}
                <strong>/passes</strong> and <strong>/account</strong>). While
                waiting, you can build all your courses privately.
              </li>
              <li>
                Open <strong>My university → Settings</strong>, change{" "}
                <strong>Who can enrol?</strong> to{" "}
                <strong>Public · anyone signed in</strong> (or{" "}
                <strong>Invite only</strong>), set optional strict start/end
                dates, and click <strong>Save</strong> (or use{" "}
                <strong>Publish everything</strong> to publish the university
                and all ready courses in one step).
              </li>
              <li>
                Open <strong>Learners &amp; student accounts</strong> to create
                Student ID &amp; PIN logins for shared classrooms or upload
                course files to any lesson.
              </li>
            </ol>
            <p className="text-xs">
              <strong>If it expires:</strong> Your courses and learner progress
              are never deleted; public visibility and new uploads pause until
              renewal.
            </p>
          </div>
        </div>
      </section>

      {/* Section 4: Enhanced Voice Pass */}
      <section
        id="voice-pass"
        aria-labelledby="voice-pass-heading"
        className="panel space-y-5"
        style={{ borderTop: `4px solid ${voiceVisual.stripe}` }}
      >
        <div className="flex items-start gap-4">
          <PassEmblem kind="voice" size="lg" className="mt-0.5" />
          <div className="space-y-1">
            <div className="kicker" style={{ color: voiceVisual.primary }}>
              Account-level ·{" "}
              {pricing.voice.plans.monthly?.priceLabel ?? ""} or{" "}
              {pricing.voice.plans.annual?.priceLabel ?? ""}
            </div>
            <h2 id="voice-pass-heading">4. Enhanced Voice Pass</h2>
            <p className="text-sm max-w-3xl">
              Upgrades read-aloud from your device&apos;s built-in voice (always
              free and offline) to ElevenLabs studio-quality voices, and lets
              course authors pre-generate cached lesson audio.
            </p>
          </div>
        </div>

        <GuideFigure slug="voice-pass" />

        <div className="space-y-2 text-sm text-[var(--muted)]">
          <h3 className="text-base text-[var(--foreground)] !mt-0">
            How to use it
          </h3>
          <ol className="list-decimal pl-5 space-y-1.5">
            <li>
              Activate your pass on{" "}
              <Link href="/passes?pass=voice" className="underline text-[var(--foreground)]">
                /passes?pass=voice
              </Link>
              .
            </li>
            <li>
              Open any course and look for the <strong>Read Aloud</strong> box
              in the right sidebar (shown above). Tick{" "}
              <strong>Enhanced voice (ElevenLabs)</strong> — it starts off by
              default so you explicitly opt in before lesson text is sent to
              ElevenLabs.
            </li>
            <li>
              Click <strong>Listen</strong> on any lesson, quiz, assignment, or
              discussion post. Generated audio is cached on the server so
              replays don&apos;t consume extra monthly characters.
            </li>
            <li>
              Course authors with an Enhanced Voice Pass can also pick a voice
              per language and pre-generate audio for an entire course, and tick
              enhanced audio into offline course downloads when desired.
            </li>
          </ol>
          <p className="text-xs">
            <strong>If it expires or hits the monthly character cap:</strong>{" "}
            Read-aloud switches seamlessly back to your free on-device voice and
            teacher audio recordings.
          </p>
        </div>
      </section>

      {/* Section 5: Certificate Pass */}
      <section
        id="certificate-pass"
        aria-labelledby="certificate-pass-heading"
        className="panel space-y-5"
        style={{ borderTop: `4px solid ${certVisual.stripe}` }}
      >
        <div className="flex items-start gap-4">
          <PassEmblem kind="certificates" size="lg" className="mt-0.5" />
          <div className="space-y-1">
            <div className="kicker" style={{ color: certVisual.primary }}>
              Account-level · Requires creator approval ·{" "}
              {pricing.certificates.plans.monthly?.priceLabel ?? ""} or{" "}
              {pricing.certificates.plans.annual?.priceLabel ?? ""}
            </div>
            <h2 id="certificate-pass-heading">5. Certificate Pass</h2>
            <p className="text-sm max-w-3xl">
              Lets an approved university owner (and their teaching
              collaborators) confirm course completion and issue downloadable
              PDF certificates that anyone can verify at{" "}
              <Link href="/verify" className="underline">
                /verify
              </Link>
              .
            </p>
          </div>
        </div>

        <GuideFigure slug="certificate-pass" />

        <div className="space-y-2 text-sm text-[var(--muted)]">
          <h3 className="text-base text-[var(--foreground)] !mt-0">
            How to use it
          </h3>
          <ol className="list-decimal pl-5 space-y-1.5">
            <li>
              Activate your pass on{" "}
              <Link href="/passes?pass=certificates" className="underline text-[var(--foreground)]">
                /passes?pass=certificates
              </Link>{" "}
              (requires creator approval). The check runs on the{" "}
              <strong>university owner&apos;s</strong> pass, so invited
              collaborators can issue certificates without buying their own.
            </li>
            <li>
              Open <strong>My university → Learners &amp; student accounts</strong>,
              select a learner who has finished a course, write a brief
              plain-language summary of what they completed (no grades required),
              and click <strong>Issue certificate</strong>.
            </li>
            <li>
              Certificates start private by default. Learners choose which
              fields are public on <strong>/verify</strong> and can download a
              print-ready PDF or add the certificate to their{" "}
              <strong>/portfolio</strong>.
            </li>
          </ol>
          <p className="text-xs">
            <strong>If it expires:</strong> You simply cannot issue{" "}
            <em>new</em> certificates until you renew. Every certificate already
            issued stays valid, downloadable, and verifiable at{" "}
            <code>/verify</code> forever.
          </p>
        </div>
      </section>

      {/* Section 6: Builder Pass */}
      <section
        id="builder-pass"
        aria-labelledby="builder-pass-heading"
        className="panel space-y-5"
        style={{ borderTop: `4px solid ${builderVisual.stripe}` }}
      >
        <div className="flex items-start gap-4">
          <PassEmblem kind="builder" size="lg" className="mt-0.5" />
          <div className="space-y-1">
            <div className="kicker" style={{ color: builderVisual.primary }}>
              Account-level ·{" "}
              {pricing.builder.plans.monthly?.priceLabel ?? ""} or{" "}
              {pricing.builder.plans.annual?.priceLabel ?? ""}
            </div>
            <h2 id="builder-pass-heading">6. Builder Pass (Prompt to Build)</h2>
            <p className="text-sm max-w-3xl">
              Unlocks the AI curriculum assistant on your Home dashboard and
              inside every university you edit — turning plain prompts, notes,
              CSVs, PDFs, or pictures into structured draft courses, lessons,
              thinking quizzes, and translations.
            </p>
          </div>
        </div>

        <GuideFigure slug="builder-pass" />

        <div className="space-y-2 text-sm text-[var(--muted)]">
          <h3 className="text-base text-[var(--foreground)] !mt-0">
            How to use it
          </h3>
          <ol className="list-decimal pl-5 space-y-1.5">
            <li>
              Activate your pass on{" "}
              <Link href="/passes?pass=builder" className="underline text-[var(--foreground)]">
                /passes?pass=builder
              </Link>
              .
            </li>
            <li>
              Open your university (or Home dashboard) and find the{" "}
              <strong>Prompt to Build</strong> panel (shown above). Optionally
              attach up to 5 reference files (notes, Markdown, CSV, PDF, or
              images).
            </li>
            <li>
              Describe what you want (or click one of the example prompts) and
              click <strong>Make a plan</strong>. Review or revise the proposed
              plan in plain words before approving execution.
            </li>
            <li>
              Everything built starts as a <strong>private draft</strong> (built
              through a short-lived, content-only token that can never publish
              or touch student accounts). Preview as a learner, edit freely,
              publish when ready, or discard the whole build in one click.
            </li>
          </ol>
          <p className="text-xs">
            <strong>If it expires:</strong> Everything you already generated
            stays in your universities and remains freely editable manually.
          </p>
        </div>
      </section>

      {/* Section 7: NGO free passes, University Credits & Troubleshooting */}
      <section
        id="ngo-and-credits"
        aria-labelledby="ngo-credits-heading"
        className="grid gap-5 grid-cols-1 md:grid-cols-2"
      >
        <div className="panel space-y-3">
          <div className="kicker">
            <Heart size={14} aria-hidden="true" />
            Not-for-profit &amp; NGO coverage
          </div>
          <h2 id="ngo-credits-heading" className="!text-2xl">
            All five passes free for NGOs
          </h2>
          <p className="text-sm">
            Registered charities, community schools, and NGOs receive
            Publishing, Enhanced Voice, Certificate, Builder, and Branding
            Passes (for every university they own) with no ongoing fees. Upload
            proof of status on{" "}
            <Link href="/passes" className="underline font-medium">
              /passes
            </Link>{" "}
            for administrator review.
          </p>
        </div>

        <div className="panel space-y-3">
          <div className="kicker">
            <Coins size={14} aria-hidden="true" />
            Earn passes with University Credits
          </div>
          <h2 className="!text-2xl">Swap credits for any pass</h2>
          <p className="text-sm">
            Active educators and community contributors can swap{" "}
            <strong>University Credits</strong> on{" "}
            <Link href="/credits" className="underline font-medium">
              /credits
            </Link>{" "}
            for any account pass — or choose a specific university to grant a{" "}
            <strong>Branding Pass</strong>.
          </p>
        </div>
      </section>

      <section aria-labelledby="guide-faq-heading" className="panel space-y-4">
        <div className="kicker">
          <ShieldCheck size={14} aria-hidden="true" />
          Quick troubleshooting
        </div>
        <h2 id="guide-faq-heading">Common questions while setting up passes</h2>
        <dl className="space-y-4 text-sm">
          <div className="space-y-1">
            <dt className="font-semibold text-[var(--foreground)]">
              Why won&apos;t my brand colour save?
            </dt>
            <dd className="text-[var(--muted)]">
              You Teach You enforces WCAG AA contrast (at least{" "}
              <strong>4.5:1</strong>) on both your main and accent colours
              across ivory paper, cards, hero banners, and white buttons. If you
              see a red contrast warning under the colour input, pick a slightly
              darker shade until the green check appears.
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="font-semibold text-[var(--foreground)]">
              I bought a Branding Pass, why is my second university still using
              the default look?
            </dt>
            <dd className="text-[var(--muted)]">
              Each Branding Pass is tied to one specific university. Visit{" "}
              <Link href="/account" className="underline">
                /account
              </Link>{" "}
              under <strong>University Branding Passes</strong> to check each
              university&apos;s individual status and add a pass for additional
              universities if needed.
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="font-semibold text-[var(--foreground)]">
              Why did my footer link fail validation?
            </dt>
            <dd className="text-[var(--muted)]">
              For learner safety, university footer links must be valid{" "}
              <code>https://</code> addresses (up to three links total). Plain{" "}
              <code>http://</code> or <code>javascript:</code> links are
              rejected on the server.
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="font-semibold text-[var(--foreground)]">
              Where do I check expiry dates for all my passes?
            </dt>
            <dd className="text-[var(--muted)]">
              Visit{" "}
              <Link href="/account" className="underline">
                /account
              </Link>{" "}
              to see every account pass and every university Branding Pass with
              its exact plan and expiry date in one place.
            </dd>
          </div>
        </dl>
      </section>

      <div className="row flow">
        {!user.isStudentPinAccount && (
          <Link className="btn compact" href="/passes">
            <CheckCircle2 size={15} aria-hidden="true" />
            Go to Passes
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        )}
        <Link className="btn compact pale" href="/university">
          Open My university
        </Link>
        <Link className="btn compact pale" href="/pricing">
          Compare pass pricing
        </Link>
      </div>
    </div>
  );
}
