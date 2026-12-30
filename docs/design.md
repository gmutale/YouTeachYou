# Design decisions

You Teach You gives people control over what they learn and how much structure they want. Choosing someone else's complete curriculum is one way to exercise that control. A learner should be able to start there without creating an institution, writing a goal or choosing a permanent role.

## How a visit should feel

A first visit answers two questions. Can I study here today? Can I build something here? Give “Explore universities” and “Build your own” a clear place together. Keep the manifesto available in the university's own words. Use plain actions like “Enrol”, “New course” and “Add material” in everyday work.

On return, make the next real activity easy to reach. A live session from a course, an unfinished reading or a project is more useful here than another introduction. Bring together courses I run and courses I follow, label the source and keep the route back to each syllabus short. Show the audience before an educator publishes anything.

Guidance belongs to the learner. Keep the 0–100% setting optional and distinguish it from milestones completed. Avoid compulsory streaks, rankings and rewards. Exploring a topic without a target is a valid use of the product.

## Visual identity

| Choice | Why it earns its place |
| --- | --- |
| Open book and rising sun | Reading and teaching meet in a single mark. Keep it recognisable at navigation and icon sizes. |
| Warm ivory paper, dark ink, forest green and muted sage | Long reading sessions benefit from a quiet surface, strong text contrast and few competing controls. Reserve burnt orange for emphasis such as a live event. |
| Serif titles and sans-serif controls | Make courses feel like published works and keep operational labels easy to scan. |
| Illustrated landscapes | Suggest many possible paths through education. Keep text legible without the artwork and leave room for long names. |
| Distinct course covers | Help people recognise a familiar course across Home and the library as their collection grows. Always show its title and subject. |
| Clear rows, modest borders and generous spacing | Show the syllabus first. Reveal administrative tools in context, especially on a phone. |

Home, My university, Lectures, Discover and Goals are the main destinations. Discover connects people to institutions as well as individual teachers and topics. A learner can take a course from one teacher while running a university elsewhere. See [how enrolments combine](courses.md).

### The You Teach You logo

<img src="../public/book.svg" width="120" height="120" alt="A burnt-orange sun rising from the centre of an open forest-green book">

The two pages of the **open book** represent the teacher and the learner. They mirror each other because both roles have equal importance. In You Teach You, **the teacher and the learner can be the same person.** The open pages also express the freedom to explore knowledge and share it with others.

The **rising sun** marks a new opportunity to learn, whatever your age, background or circumstances. It rises from within the book because understanding grows through your own engagement with an idea. You might follow someone else’s course, investigate a question independently or discover something new while teaching it to a friend.

**The light ultimately comes from within you.**

| Logo colour | Meaning |
| --- | --- |
| Forest green (`#174B41`) | The pages represent growth, wisdom, maturity and the lasting value of learning. |
| Burnt orange (`#DF6131`) | The sun carries the energy of curiosity, creativity and inspiration. |
| Ivory (`#FAF9F4`) | The space between the pages suggests openness and room for new ideas. |

## When to change the design

Treat the screenshots as a starting point. Prefer a different layout if it makes the learner's next step, the scope of an offer or the consequences of changing access easier to understand. Test with a first-time enrollee, a teacher editing a mixed course, and someone doing both. Check a narrow phone, long course titles, keyboard navigation, visible focus, empty states and progress without colour cues.

Future candidates include personal university artwork, recurring cohorts, shared teaching and a lifelong portfolio. Test these against real needs. A person who only wants to read one course should still have a short path to it.

## Interface examples

These browser captures use fictional accounts. They show the same course, *Sound and space*, from both sides of the offer.

- [Home on desktop](screenshots/returning.jpg) shows one account teaching, maintaining a private collection and following personal goals.
- [Home on a phone](screenshots/mobile.jpg) keeps the same course artwork and moves goals below the library.
- [A course offer on a phone](screenshots/offer.jpg) lets a visitor choose the course alone or the university's present and future curriculum.

The original landscape and book mark live in `public/`. The interface uses locally served Source Serif 4 and DM Sans. The course cover depends on a stable course identifier so changing a title or reordering a course preserves its visual reference.

## University branding (Branding Pass)

Universities with an active per-university **Branding Pass** can tailor their visual presence while keeping the You Teach You header, navigation, and platform chrome consistent:

- **Contrast across every surface:** Brand primary and accent hex colours must pass WCAG AA (>= 4.5:1) against white cards, warm ivory paper (`#FAF9F4`), panel cards (`#EEEFE6`), university hero surfaces (`#EEEADD`), and white button text — checked both when saving and at render time.
- **Bundled offline-safe fonts:** Universities choose from five locally bundled / device font pairings (`classic`, `modern`, `editorial`, `humanist`, `technical`) covering all 7 supported languages (`en`, `es`, `fr`, `pt`, `sw`, `ny`, `bem`) with zero external font downloads.
- **Safe imagery & links:** Logos, browser-tab / offline-shortcut icons, and home-page banners use You Teach You's private upload checks and size limits (never external image URLs). University footers show one short line of text and up to three plain `https://` links.
- **Branded student sign-in:** `/signin?university={id}` shows the university's logo, colours, font, and name when its Branding Pass is active, and falls back cleanly to the default You Teach You look otherwise.
