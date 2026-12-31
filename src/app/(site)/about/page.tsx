import Link from "next/link";

export default function AboutPage() {
  return (
    <div className="space-y-8 max-w-3xl">
      <section className="space-y-3">
        <div className="kicker">About You Teach You</div>
        <h1>Build your own university, or study at someone else&apos;s</h1>
        <p className="text-base opacity-90">
          You Teach You is a self-directed learning platform. Anyone can gather
          lectures, readings, notes, and projects into a private university,
          study at their own pace, or open enrolment to learners around the
          world.
        </p>
      </section>

      <section className="panel space-y-3">
        <h2>How it works</h2>
        <ul className="list-disc pl-5 text-sm space-y-2 opacity-90">
          <li>
            <strong>Private study is free:</strong> Create your own curriculum,
            take notes, set optional goals, and download courses to study
            offline.
          </li>
          <li>
            <strong>Built for shared devices and low connectivity:</strong>{" "}
            Universities can issue internal Student IDs and PINs, courses
            download as compact offline packages that can be shared phone to
            phone, and assignment hand-ins queue offline until you reconnect.
          </li>
          <li>
            <strong>Respectful oversight for public classrooms:</strong>{" "}
            Before publishing a university for others, creators are vetted by an
            administrator and hold a Publisher Pass (free for verified
            not-for-profits and NGOs).
          </li>
          <li>
            <strong>Your progress stays yours:</strong> Teachers only see a
            learner&apos;s completed items and hand-ins when both the teacher
            and the learner agree.
          </li>
        </ul>
      </section>

      <div className="row flow">
        <Link className="btn compact" href="/discover">
          Explore universities
        </Link>
        <Link className="btn compact pale" href="/pricing">
          View pricing &amp; passes
        </Link>
        <Link className="btn compact pale" href="/guidelines">
          Read platform guidelines
        </Link>
      </div>
    </div>
  );
}
