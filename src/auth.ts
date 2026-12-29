import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { authorizeEmailSignInCode } from "./lib/emailSignIn";
import { readDb, writeDb } from "./lib/store";
import {
  getSignInRateLimitConfig,
  getTrustedClientIp,
  isRateLimited,
} from "./lib/rateLimit";
import {
  authorizeStudentSignIn,
  GENERIC_STUDENT_AUTH_ERROR,
  studentIdentifier,
} from "./lib/students";

const googleClientId =
  process.env.AUTH_GOOGLE_ID || process.env.GOOGLE_CLIENT_ID || "";
const googleClientSecret =
  process.env.AUTH_GOOGLE_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";

export const isGoogleOAuthConfigured = Boolean(
  googleClientId && googleClientSecret,
);

export const demoEnabled = process.env.NODE_ENV === "development";

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  secret:
    process.env.AUTH_SECRET ||
    (demoEnabled ? "local-development-only" : undefined),
  trustHost: true,
  pages: {
    signIn: "/signin",
  },
  providers: [
    ...(isGoogleOAuthConfigured
      ? [
          Google({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
          }),
        ]
      : []),
    Credentials({
      id: "student-pin",
      name: "Student ID & PIN",
      credentials: {
        studentId: { label: "Student ID", type: "text" },
        pin: { label: "PIN or password", type: "password" },
      },
      async authorize(credentials, req) {
        const studentId =
          typeof credentials?.studentId === "string"
            ? credentials.studentId
            : "";
        const pin =
          typeof credentials?.pin === "string" ? credentials.pin : "";
        if (!studentId.trim() || !pin.trim()) return null;

        const ip = getTrustedClientIp(req?.headers);
        const { maxAttempts, windowMs } = getSignInRateLimitConfig();
        if (!isRateLimited(`student-pin:${ip}`, maxAttempts, windowMs).allowed) {
          throw new Error(GENERIC_STUDENT_AUTH_ERROR);
        }

        const db = readDb();
        const result = authorizeStudentSignIn(db, {
          studentId,
          pin,
          headers: req?.headers,
        });
        writeDb(db);
        if (!result.ok) {
          throw new Error(result.error);
        }
        const ident = studentIdentifier(result.student);
        return {
          id: ident,
          email: ident,
          name: result.student.displayName,
          image: null,
        };
      },
    }),
    Credentials({
      id: "email-code",
      name: "Email one-time code",
      credentials: {
        email: { label: "Email address", type: "email" },
        code: { label: "6-digit code", type: "text" },
      },
      async authorize(credentials, req) {
        const email =
          typeof credentials?.email === "string" ? credentials.email : "";
        const code =
          typeof credentials?.code === "string" ? credentials.code : "";
        if (!email.trim() || !code.trim()) return null;

        const db = readDb();
        const result = authorizeEmailSignInCode(db, {
          email,
          code,
          headers: req?.headers,
        });
        writeDb(db);
        if (!result.ok) {
          return null;
        }
        return result.user;
      },
    }),
    ...(demoEnabled
      ? [
          Credentials({
            id: "demo-google",
            name: "Demo Google Scholar",
            credentials: {
              email: { label: "Email", type: "email" },
              name: { label: "Name", type: "text" },
            },
            async authorize(credentials) {
              const email =
                typeof credentials?.email === "string" &&
                credentials.email.trim()
                  ? credentials.email.trim().toLowerCase()
                  : "scholar@youteachyou.edu";
              const name =
                typeof credentials?.name === "string" && credentials.name.trim()
                  ? credentials.name.trim()
                  : "Sovereign Scholar";

              if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return null;
              return {
                id: email,
                email,
                name,
                image: null,
              };
            },
          }),
        ]
      : []),
  ],
  callbacks: {
    signIn({ account, profile }) {
      if (account?.provider === "google")
        return profile?.email_verified === true;
      if (account?.provider === "student-pin") return true;
      if (account?.provider === "email-code") return true;
      return demoEnabled && account?.provider === "demo-google";
    },
    jwt({ token, account, trigger, session }) {
      if (account) token.provider = account.provider;
      // Sessions from the former demo provider must never authorise production writes.
      if (
        !demoEnabled &&
        token.provider !== "google" &&
        token.provider !== "student-pin" &&
        token.provider !== "email-code"
      )
        return null;
      if (typeof token.email === "string") {
        token.email = token.email.trim().toLowerCase();
      }
      // If a student-PIN identity has been upgraded to a confirmed email,
      // immediately move the session token to the new email so the old
      // student:<id> identity is never used again.
      if (typeof token.email === "string" && token.email.startsWith("student:")) {
        const stuId = token.email.slice("student:".length).toUpperCase();
        const db = readDb();
        const student = db.students?.[stuId];
        if (student?.email) {
          token.email = student.email.toLowerCase();
          token.sub = token.email;
        }
      } else if (
        trigger === "update" &&
        typeof session?.user?.email === "string" &&
        typeof token.email === "string"
      ) {
        const db = readDb();
        const requested = session.user.email.trim().toLowerCase();
        const match = Object.values(db.students ?? {}).find(
          (s) => s.email?.toLowerCase() === requested,
        );
        if (match && studentIdentifier(match) === requested) {
          token.email = requested;
          token.sub = requested;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.email) {
        session.user.email = token.email;
      }
      return session;
    },
  },
});
