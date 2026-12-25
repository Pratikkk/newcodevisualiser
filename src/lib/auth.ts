// ---------------------------------------------------------------------------
// NextAuth v4 configuration for Code Visualizer.
// Uses a Credentials provider: sign in by email (creates the user on first
// sign-in). This is appropriate for a local dev tool; swap in Google/GitHub
// OAuth providers later if desired.
// ---------------------------------------------------------------------------

import { PrismaClient } from "@prisma/client";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import NextAuth, { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";

const prisma = new PrismaClient();

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as any,
  session: { strategy: "jwt" },
  pages: {
    signIn: "/auth/signin",
  },
  providers: [
    CredentialsProvider({
      name: "email",
      credentials: {
        email: { label: "Email", type: "email", placeholder: "you@example.com" },
        name: { label: "Name (optional)", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.email) return null;
        const user = await prisma.user.upsert({
          where: { email: credentials.email },
          update: { name: credentials.name || undefined },
          create: { email: credentials.email, name: credentials.name || null },
        });
        return {
          id: user.id,
          email: user.email,
          name: user.name,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) token.userId = user.id;
      return token;
    },
    async session({ session, token }) {
      (session as any).userId = token.userId;
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

export default authOptions;
export { authOptions };
