import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { universityView } from "@/lib/universities";
import { canPublishUniversity, hasUniversityPass } from "@/lib/vetting";

export const dynamic = "force-dynamic";

const DEFAULT_MANIFEST = {
  name: "You Teach You",
  short_name: "You Teach You",
  start_url: "/offline",
  display: "standalone",
  background_color: "#faf9f4",
  theme_color: "#164a43",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
  ],
};

/**
 * Dynamic Web App Manifest for a university's pages.
 * Checks Branding Pass and viewer visibility strictly on the server:
 * when active and visible with a custom icon, returns the university's shortcut
 * icon, name, and theme colour; otherwise returns the platform default manifest.
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);

  if (!uni) {
    return new Response(JSON.stringify(DEFAULT_MANIFEST), {
      status: 200,
      headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
    });
  }

  const brandingActive = hasUniversityPass(db, uni.id, "branding");
  const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
  const view = universityView(uni, user.email, ownerApproved, Date.now(), {
    brandingActive,
  });

  if (!view || !brandingActive) {
    return new Response(JSON.stringify(DEFAULT_MANIFEST), {
      status: 200,
      headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
    });
  }

  const iconSrc = view.iconUrl || view.logoUrl;
  const manifest = {
    name: `${view.name} — You Teach You`,
    short_name: view.name.slice(0, 24),
    start_url: `/university?id=${encodeURIComponent(view.id)}`,
    display: "standalone",
    background_color: "#faf9f4",
    theme_color: view.brandPrimary || "#164a43",
    icons: iconSrc
      ? [
          { src: iconSrc, sizes: "192x192", type: "image/png" },
          { src: iconSrc, sizes: "512x512", type: "image/png" },
        ]
      : DEFAULT_MANIFEST.icons,
  };

  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "private, max-age=60",
    },
  });
}
