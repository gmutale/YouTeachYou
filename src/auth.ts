import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";

const googleClientId =
  process.env.AUTH_GOOGLE_ID || process.env.GOOGLE_CLIENT_ID || "";
const googleClientSecret =
  process.env.AUTH_GOOGLE_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";

export const isGoogleOAuthConfigured = Boolean(
  googleClientId && googleClientSecret
);

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret:
    process.env.AUTH_SECRET || "youteachyou-local-dev-secret-change-in-prod",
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
      id: "demo-google",
      name: "Demo Google Scholar",
      credentials: {
        email: { label: "Email", type: "email" },
        name: { label: "Name", type: "text" },
      },
      async authorize(credentials) {
        const email =
          typeof credentials?.email === "string" && credentials.email.trim()
            ? credentials.email.trim().toLowerCase()
            : "scholar@youteachyou.edu";
        const name =
          typeof credentials?.name === "string" && credentials.name.trim()
            ? credentials.name.trim()
            : "Sovereign Scholar";

        return {
          id: email,
          email,
          name,
          image: null,
        };
      },
    }),
  ],
  callbacks: {
    async session({ session, token }) {
      if (session.user && token.email) {
        session.user.email = token.email;
      }
      return session;
    },
  },
});
