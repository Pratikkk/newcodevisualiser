import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import AiKeysSettingsUI from "./AiKeysSettingsUI";

export default async function AiKeysSettingsPage() {
  const session = await getServerSession(authOptions);
  return <AiKeysSettingsUI session={session as any} />;
}
