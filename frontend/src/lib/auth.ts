import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

if (!googleClientId || !googleClientSecret) {
  // Don't throw: that would also break `next build`. Log loudly instead.
  console.warn(
    "[auth] GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set. Google sign-in will fail. " +
      "Copy frontend/.env.example to frontend/.env.local and fill them in."
  );
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt" },
  providers: [
    GoogleProvider({
      clientId: googleClientId ?? "",
      clientSecret: googleClientSecret ?? "",
    }),
  ],
  pages: {
    signIn: "/", // the landing page is the sign-in page
  },
  callbacks: {
    async session({ session, token }) {
      if (session.user && token.sub) {
        // token.sub is the stable Google account id; it becomes our User.id.
        session.user.id = token.sub;
      }
      return session;
    },
  },
};
