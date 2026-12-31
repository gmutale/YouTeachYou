import type { AnyPassKind } from "./types.ts";

export interface PassGuideScreenshot {
  slug: string;
  file: string;
  pass?: AnyPassKind;
  orientation: "wide" | "tall";
  alt: string;
  caption: string;
}

export const PASS_GUIDE_SCREENSHOTS: readonly PassGuideScreenshot[] = [
  {
    slug: "passes-hub",
    file: "01-passes-hub.png",
    orientation: "wide",
    alt: "The Passes hub showing tabs for Publishing, Enhanced Voice, Certificate, Builder, and Branding Passes with their emblems and active status",
    caption:
      "The /passes hub lets you switch between all five passes, check plan status and expiry dates, buy or renew a plan, or submit a free not-for-profit application.",
  },
  {
    slug: "account-passes",
    file: "02-account-passes.png",
    orientation: "wide",
    alt: "Account page showing the four account-level pass cards and the per-university University Branding Passes section underneath",
    caption:
      "Your /account page separates account-level passes (top) from per-university Branding Passes (bottom), so you can see at a glance which universities are branded.",
  },
  {
    slug: "publishing-pass",
    file: "03-publishing-pass.png",
    pass: "publishing",
    orientation: "tall",
    alt: "University Settings panel showing name, motto, introduction, strict schedule window, and Who can enrol public publishing controls",
    caption:
      "With an active Publishing Pass and creator approval, open Settings inside your university to switch enrolment to Public, set optional access windows, and publish courses.",
  },
  {
    slug: "voice-pass",
    file: "04-voice-pass.png",
    pass: "voice",
    orientation: "wide",
    alt: "Course lesson view showing the Listen button with Enhanced voice (ElevenLabs) and the Read Aloud sidebar toggle",
    caption:
      "With an Enhanced Voice Pass, tick Enhanced voice (ElevenLabs) in the Read Aloud panel to switch from your free device voice to cached studio-quality narration.",
  },
  {
    slug: "certificate-pass",
    file: "05-certificate-pass.png",
    pass: "certificates",
    orientation: "wide",
    alt: "Public certificate verification page displaying a verified Kafue Valley College completion certificate with its unique ID and branding",
    caption:
      "Certificates issued with a Certificate Pass carry a unique verification ID, work at /verify, and keep the university's logo, colours, and font they were issued with.",
  },
  {
    slug: "builder-pass",
    file: "06-builder-pass.png",
    pass: "builder",
    orientation: "wide",
    alt: "Prompt to Build panel inside Kafue Valley College with course focus selector, prompt box, file attachment button, and example prompts",
    caption:
      "Prompt to Build (unlocked by Builder Pass) drafts whole universities, courses, quizzes, and translations from plain-English instructions or attached notes and PDFs.",
  },
  {
    slug: "branding-checkout",
    file: "07-branding-checkout.png",
    pass: "branding",
    orientation: "wide",
    alt: "Branding Pass checkout tab on /passes showing the Choose university dropdown with Coastal Music Workshop selected and monthly or annual plans below",
    caption:
      "Step 1: Open /passes?pass=branding, choose the specific university you want to brand from the dropdown, and pick Monthly ($9/month) or Annual ($79/year).",
  },
  {
    slug: "branding-locked",
    file: "08-branding-locked.png",
    pass: "branding",
    orientation: "tall",
    alt: "Locked Branding section inside University Settings showing a Not active badge, explanation note, and Buy Branding Pass for this university button",
    caption:
      "Before a university has a Branding Pass, its Branding settings stay visible in read-only mode with a direct button to buy a pass for that specific university.",
  },
  {
    slug: "branding-images",
    file: "09-branding-images.png",
    pass: "branding",
    orientation: "tall",
    alt: "Unlocked Branding settings showing uploaded University logo, Small icon for browser tab and offline shortcut, and Home page banner image previews",
    caption:
      "Step 2: Once active, upload your University logo, a square Small icon (browser tab & offline shortcut), and a wide Home page banner image. All three are optional and stored privately.",
  },
  {
    slug: "branding-colours-font",
    file: "10-branding-colours-font.png",
    pass: "branding",
    orientation: "tall",
    alt: "Branding colour pickers showing a green Readable contrast (9.2:1) check on #1B4332, a red contrast warning on #B45309, bundled font selector, footer links, and live preview",
    caption:
      "Step 3: Pick readable colours (live WCAG AA check — must be at least 4.5:1 across all surfaces), choose an offline-safe bundled font, add up to 3 https:// footer links, and check the Live Preview before saving.",
  },
  {
    slug: "branding-home",
    file: "11-branding-home.png",
    pass: "branding",
    orientation: "wide",
    alt: "Branded Kafue Valley College university home page displaying the uploaded mountain banner, university logo, custom forest-green button, and Editorial Serif typography",
    caption:
      "Step 4: Save Settings to apply your custom banner, logo, colours, font, and footer immediately across your university home page, courses, Discover cards, offline packages, and new certificates.",
  },
  {
    slug: "branding-signin",
    file: "12-branding-signin.png",
    pass: "branding",
    orientation: "wide",
    alt: "Branded student sign-in screen for Kafue Valley College displaying its logo, university name, Student ID and PIN form, and custom university footer",
    caption:
      "Step 5: Share your university's branded sign-in link (/signin?university=YOUR_ID, copyable from Learners & student accounts) so Student ID & PIN learners see your logo, colours, font, and footer.",
  },
] as const;

const SCREENSHOT_BY_SLUG = new Map<string, PassGuideScreenshot>(
  PASS_GUIDE_SCREENSHOTS.map((s) => [s.slug, s]),
);

export function getPassGuideScreenshot(
  slug: string,
): PassGuideScreenshot | null {
  if (!slug || typeof slug !== "string") return null;
  return SCREENSHOT_BY_SLUG.get(slug.trim()) ?? null;
}

export function getPassGuideImageUrl(slug: string): string {
  return `/api/passes/guide/images/${encodeURIComponent(slug)}`;
}

/**
 * The Pass User Guide and its screenshots are strictly for signed-in users.
 * Anonymous guests are refused both the guide page and the screenshot image API.
 */
export function canAccessPassGuide(viewer: { isGuest: boolean }): boolean {
  return !viewer.isGuest;
}
