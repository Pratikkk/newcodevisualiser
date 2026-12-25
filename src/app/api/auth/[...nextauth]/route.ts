// ---------------------------------------------------------------------------
// NextAuth v4 API route for App Router.
// Handles /api/auth/signin, /api/auth/callback, /api/auth/session, etc.
// ---------------------------------------------------------------------------

import NextAuth from "next-auth";
import authOptions from "@/lib/auth";

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };
