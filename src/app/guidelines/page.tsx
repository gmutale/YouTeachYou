import Link from "next/link";

const RULES = [
  {
    title: "Question the idea, respect the person.",
    body: "Challenge any syllabus, claim, theory, or method — including an administrator's or your own. Never insult, mock, or target the person who holds it.",
  },
  {
    title: "Bring a reason.",
    body: "“That's wrong” adds nothing. Say why, point to primary sources, or ask a better question.",
  },
  {
    title: "Argue in good faith.",
    body: "Engage with what a teacher or learner actually said, not a twisted version of it. Be willing to update your curriculum when evidence demands it.",
  },
  {
    title: "No hate or harassment.",
    body: "Nothing that attacks people for their race, religion, gender, sexuality, disability, nationality, or background. No threats, bullying, or pile-ons.",
  },
  {
    title: "Respect the room and the syllabus.",
    body: "Keep notes and questions relevant to the lecture or course you are in. Don't hijack someone else's live session with off-topic arguments.",
  },
  {
    title: "Protect privacy and consent.",
    body: "Never share anyone's personal details, private vault notes, invite-only materials, or unpublished drafts without explicit permission.",
  },
  {
    title: "Teach, don't spam or shill.",
    body: "No ads, affiliate drops, SEO bait, or links posted purely to sell something outside your declared curriculum.",
  },
  {
    title: "Cite sources and own your claims.",
    body: "Credit original authors, distinguish primary evidence from your own synthesis, and never pass off another person's course or research as your own.",
  },
  {
    title: "Private study is free; publishing carries oversight.",
    body: "Anyone can join and build private universities, lectures, and goals at no cost. Publishing a university for others to enrol in requires administrator vetting and a Publisher Pass, because shared classrooms require active oversight and moderation.",
  },
  {
    title: "Flag, don't feud.",
    body: "If a course, lecture, or comment breaks these guidelines, report it to an administrator rather than starting a war in the notes.",
  },
];

export default function GuidelinesPage() {
  return (
    <div className="space-y-8 max-w-3xl">
      <section className="space-y-3">
        <div className="kicker">Platform Guidelines</div>
        <h1>How we learn and teach together</h1>
        <p className="text-base">
          You Teach You is built for unapologetic, self-directed education —
          questioning ideas freely without attacking people. These guidelines
          build on the{" "}
          <a
            href="https://weinventedthis.com/rules"
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            We Invented This community rules
          </a>
          .
        </p>
      </section>

      <section className="panel divide-y">
        {RULES.map((rule, index) => (
          <div key={rule.title} className="py-4 first:pt-0 last:pb-0">
            <h2 className="text-base font-semibold">
              {index + 1}. {rule.title}
            </h2>
            <p className="mt-1 text-sm opacity-85">{rule.body}</p>
          </div>
        ))}
      </section>

      <section className="panel space-y-3">
        <div className="kicker">Oversight &amp; Publishing</div>
        <h2>Why publishing a university is paid</h2>
        <p className="text-sm opacity-85">
          Everything you create for yourself — private universities, draft
          lectures, and personal goals — is free and visible only to you. When
          you want to publish a university for other learners to discover or
          enrol in, two things are required:
        </p>
        <ul className="list-disc pl-5 text-sm space-y-1 opacity-85">
          <li>
            <strong>Administrator vetting:</strong> A human administrator
            reviews your account before your work can be shared publicly.
          </li>
          <li>
            <strong>Publisher Pass:</strong> A modest subscription funds the
            moderation, trust, and oversight needed when real people rely on
            published curricula.
          </li>
        </ul>
        <p className="text-xs opacity-75">
          Repeated or serious breaches of these guidelines can result in
          unpublished content or a suspended account.
        </p>
        <div className="row flow pt-2">
          <Link className="btn compact" href="/publish">
            Get a Publisher Pass
          </Link>
          <Link className="btn compact pale" href="/university">
            Back to My university
          </Link>
        </div>
      </section>
    </div>
  );
}
