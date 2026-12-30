import type { UniversityFooterLink } from "@/lib/types";

interface UniversityFooterBarProps {
  universityName: string;
  footerText?: string;
  footerLinks?: UniversityFooterLink[];
}

/**
 * Renders a university's custom footer line and up to 3 plain https:// links.
 * Shown only when the server confirmed an active Branding Pass for the university.
 */
export function UniversityFooterBar({
  universityName,
  footerText,
  footerLinks,
}: UniversityFooterBarProps) {
  const safeLinks = (footerLinks ?? []).filter(
    (l) => l && typeof l.url === "string" && l.url.startsWith("https://"),
  );
  if (!footerText && safeLinks.length === 0) return null;

  return (
    <section
      className="uni-footer"
      aria-label={`${universityName} footer`}
    >
      <div className="row between flow">
        {footerText && <span className="font-medium">{footerText}</span>}
        {safeLinks.length > 0 && (
          <nav
            className="row flow"
            aria-label={`${universityName} links`}
          >
            {safeLinks.slice(0, 3).map((link, idx) => (
              <a
                key={`${link.url}-${idx}`}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {link.label}
              </a>
            ))}
          </nav>
        )}
      </div>
    </section>
  );
}
