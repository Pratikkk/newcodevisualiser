import AiKeysSettingsUI from "./AiKeysSettingsUI";

export default function AiKeysSettingsPage() {
  // Static hosting: no server-side sessions. AI keys are stored in localStorage.
  // Pass null session — the client component shows a "sign in" prompt but keys
  // still work via localStorage for BYOK.
  return <AiKeysSettingsUI session={null} />;
}
