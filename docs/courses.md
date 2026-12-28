# Teaching and enrolment

Imagine that Ada teaches sound design and also wants to study computing. She creates a university, adds a reading, a recording, a listening note and a project in her preferred order, then offers the course. She can enrol at a computing university with the same account. Ben can take just Ada's course without creating anything.

## Run a course

1. Create a university in **My university**. It starts private. Give it a name, motto and a short introduction.
2. Add a course and choose its audience. Mix lectures, readings, notes and projects freely. Add instructions or a resource link, edit entries and move them up or down. In **Lectures**, choose the exact course to receive a session. Use **Edit course and offer** to order the courses as well. Linking a public session does not make that session private.
3. Check the offer on **each** course before opening the university. Everything inside an offered syllabus, including its notes, is shared with the people studying it. Keep personal notes outside that syllabus.
4. Set the university to public or invite-only. Invitations use the learner's account email and appear in the app. There is no email delivery. Use **Copy university link** or **Copy course link** to send the right page. A link does not grant access.

The university sets the outer boundary. A private university is for its teaching team. An invite-only university accepts invited accounts. Anyone can browse a public listing. Sign-in is required to enrol. Visitors see the course description and size before joining. They receive the materials once they have access.

| Course offer | Included when enrolling in the university | Can enrol separately |
| --- | --- | --- |
| Both | Yes | Yes |
| University only | Yes | No |
| Course only | No | Yes |
| Teaching team only | No | No |

The owner manages offers, university access, invitations and the roster. In solo mode only the owner edits. Invited editors can maintain the syllabus. Open contribution allows learners to add materials to courses they can study. It does not give them authority over other people's materials or enrolments. Give editorial access only to people you trust with drafts.

## Study without setting up a university

Open **Discover**, choose a university and look at what is included. Enrol in the university for all present and future included courses, or enrol in individual offers. The two choices are independent. A separate enrolment can keep a favourite course available after you leave the university.

- Completion belongs to each learner. Teachers can see the roster, but other people's checkmarks remain private.
- Leaving removes that enrolment. Progress remains available if you return. Removing a syllabus item removes it from the current course.
- Access follows the current audience. Closing a university or restricting a course hides its materials immediately on the next request. Existing enrolments can become active again when reopened. Remove a learner to clear their enrolments and invitation. A public offer remains open to re-enrolment.
- Each course has one maintained syllabus. Edits reach everyone studying it. Make a separate course if groups need different content.

## Implementation notes

The server builds a viewer-specific university before sending data to a page or returning an API response. The same policy governs changes. Stored university enrolments and direct course enrolments are separate. Completion is keyed by account within a university and uses stable item IDs. Existing shared checkmarks are treated as the owner's original progress. Legacy public and inherited course settings support both enrolment paths within the university's boundaries.

The JSON store is for one application process. Move to transactional persistence before running multiple writers. Scheduled cohorts with separate rosters are tracked separately on the [project board](https://github.com/users/gmutale/projects/25).

## Checking the experience locally

Use two browser profiles on the [development server](http://localhost:3000). To start with a separate copy of the sample data, set `YTY_DATA_DIR` to a new empty directory before starting the server.

1. Sign in as Sovereign Scholar. Create a new private university with a course offered through both routes and a second course for the teaching team only. Add a project with instructions. Open enrolment in Settings.
2. As Independent Builder, look up the course in Discover. Check that the draft and project instructions are hidden. Enrol in the single course, complete the project and then enrol in the university.
3. As the teacher, check People for both enrolments. Your own checkmark should still be empty. Offer the second course through the university only.
4. Refresh as the learner. The second course should appear. Leave the university and check that the first course and checkmark remain. Leave the course to remove it from Home.
5. Try an invite-only university. A shared link alone must not reveal materials. Invite the learner under People, sign in with the matching address and enrol. Revoke the invitation and refresh to verify that access is gone.

## Student accounts, offline study, and assignments

- **Student ID & PIN accounts:** University admins can create student accounts with an internal ID (e.g. `STU-1042`) and a PIN/password (minimum length configurable per university, default 6), after ticking the consent confirmation box. Sign-in always requires both ID and PIN, is rate-limited per trusted client IP and locked out briefly after repeated wrong PINs, and admins can reset forgotten PINs. Students can later upgrade their account with a confirmed email address (via an inbox confirmation code when email delivery is configured, or confirmed in person by a university admin), moving all enrolments, progress, and hand-ins to the email identity and refreshing their session.
- **Shared devices & offline study:** Use **Switch user** in the header to hand off a shared phone or computer online. On `/offline`, no user identity is baked into cached HTML: learners set a **separate device offline PIN or passphrase** (at least 8 characters; 10+ characters or a short passphrase is recommended on shared devices — never reusing their online sign-in PIN). Nothing derived from the online sign-in PIN is stored on the device. Each account's downloaded courses and queued hand-ins (including attached files) are encrypted in IndexedDB with a per-account key derived from that device offline PIN, verified offline with the same 5-attempt lockout, and **Switch user** clears the key from memory and returns straight to the picker.
- **Mutual progress sharing:** A learner's completed items and hand-ins remain private by default and are shown to teachers only when both the teacher requests it and the learner agrees. Either side can stop sharing at any time.
- **Assignments & multi-language courses:** Learners can hand in text, files, or photos on project items (online or queued offline in `/offline`). Attachment uploads are checked on the server to belong to that learner and course, refused queued hand-ins (such as when the learner is not enrolled) are reported to the learner instead of staying queued forever, teachers can mark hand-ins **reviewed** or **returned for changes**, and courses support translations in any language alongside a per-learner language preference.
- **Free NGO Publisher Pass:** Not-for-profits and NGOs can upload private proof of status at `/publish` (verified to belong to the applicant's own NGO upload) for administrator approval, receiving a free Publisher Pass with no ongoing fees.
- **Cloning & copying courses:** Owners can set **Permit cloning** (`Off`, `Specific people`, or `Everyone`) in Settings so permitted users can clone all visible courses and materials into a new private university without copying students, progress, or comments. Signed-in users can also copy individual visible courses into their own university using **Copy to my university**.
- **University branding:** Owners can upload a logo (stored as a managed upload rather than an external link) and set two brand colours (checked for WCAG contrast on ivory paper) shown across that university's page, its course pages, its Discover listing, and its course offers.
- **Planned for later:** Interface translation of menus and buttons, subtitles and audio in other languages, syncing updated offline copies, email sign-in for adults without Google, email delivery of invitations, and moving from the JSON file store to a transactional database.
