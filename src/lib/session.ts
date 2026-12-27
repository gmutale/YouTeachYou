import { auth } from "@/auth";

export interface SessionUser {
  email: string;
  name: string;
  isGuest: boolean;
}

export async function getSessionUser(): Promise<SessionUser> {
  const session = await auth();
  if (session?.user?.email) {
    return {
      email: session.user.email.toLowerCase(),
      name: session.user.name || "Sovereign Scholar",
      isGuest: false,
    };
  }
  return {
    email: "scholar@youteachyou.edu",
    name: "Guest Scholar",
    isGuest: true,
  };
}
