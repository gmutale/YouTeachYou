import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { readDb, writeDb } from "./lib/store";
import { checkRateLimit } from "./lib/rateLimit";
import { authenticateStudent, studentIdentifier } from "./lib/students";

const googleClientId =
  process.env.AUTH_GOOGLE_ID || process.env.GOOGLE_CLIENT_ID || "";
const googleClientSecret =
  process.env.AUTH_GOOGLE_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";

export const isGoogleOAuthConfigured = Boolean(
  googleClientId && googleClientSecret,
);

export const demoEnabled = process.env.NODE_ENV === "development";

export const { handlers, auth, signIn, signOut } = NextAuth({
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
        const ip =
          req?.headers?.get?.("x-forwarded-for")?.split(",")[0]?.trim() ||
          req?.headers?.get?.("x-real-ip") ||
          "local";
        if (!checkRateLimit(`student-pin:${ip}`).allowed) {
          throw new Error("Invalid Student ID or PIN.");
        }
        const studentId =
          typeof credentials?.studentId === "string"
            ? credentials.studentId
            : "";
        const pin =
          typeof credentials?.pin === "string" ? credentials.pin : "";
        if (!studentId.trim() || !pin.trim()) return null;

        const db = readDb();
        const result = authenticateStudent(db, studentId, pin);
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
      return demoEnabled && account?.provider === "demo-google";
    },
    jwt({ token, account }) {
      if (account) token.provider = account.provider;
      // Sessions from the former demo provider must never authorise production writes.
      if (
        !demoEnabled &&
        token.provider !== "google" &&
        token.provider !== "student-pin"
      )
        return null;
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
