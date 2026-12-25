"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Save, Key, Loader2, AlertCircle, Check } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import {
  clearLegacyStoredAiKeysBrowser,
  deleteAiKeyBrowser,
  getBrowserAiKeysSnapshot,
  getServerBrowserAiKeysSnapshot,
  setActiveAiKeyBrowser,
  subscribeBrowserAiKeys,
  testAiKeyBrowser,
  upsertAiKeyBrowser,
} from "@/lib/ai-browser";

const PROVIDERS: { value: string; label: string; baseUrl: string; model: string }[] = [
  { value: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { value: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { value: "nvidia-nim", label: "NVIDIA NIM", baseUrl: "https://integrate.api.nvidia.com/v1", model: "" },
  { value: "custom", label: "Custom OpenAI-compatible API", baseUrl: "", model: "" },
];

export default function AiKeysSettingsUI() {
  const { keys, activeKeyId } = useSyncExternalStore(
    subscribeBrowserAiKeys,
    getBrowserAiKeysSnapshot,
    getServerBrowserAiKeysSnapshot,
  );
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [open, setOpen] = useState(false);

  const [provider, setProvider] = useState("openai");
  const [name, setName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");

  useEffect(() => {
    if (!clearLegacyStoredAiKeysBrowser()) {
      toast({
        title: "Could not clear an older saved key",
        description: "Clear this site's browser storage before entering a new key.",
        variant: "destructive",
      });
    }
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) {
      toast({ title: "API key is required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      upsertAiKeyBrowser({
        provider,
        apiKey: apiKey.trim(),
        name: name.trim() || null,
        baseUrl: baseUrl.trim() || null,
        model: model.trim() || null,
      });
      setOpen(false);
      setApiKey("");
      toast({ title: "AI key ready", description: "It is active in this tab and is not saved to disk." });
    } catch (e) {
      toast({ title: "Could not add AI key", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (id: string) => {
    deleteAiKeyBrowser(id);
    toast({ title: "AI key removed from this tab" });
  };

  const handleTestKey = async () => {
    if (!apiKey.trim()) {
      toast({ title: "Enter an API key to test", variant: "destructive" });
      return;
    }
    setTesting(true);
    try {
      await testAiKeyBrowser({
        provider,
        apiKey: apiKey.trim(),
        baseUrl: baseUrl.trim() || null,
        model: model.trim() || null,
      });
      toast({ title: "Connection successful", description: `The ${provider} key and model responded.` });
    } catch (e) {
      toast({ title: "Key test failed", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setTesting(false);
    }
  };

  const handleOpen = () => {
    setProvider("openai");
    setName("");
    setApiKey("");
    setBaseUrl(PROVIDERS[0].baseUrl);
    setModel(PROVIDERS[0].model);
    setOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <CardTitle className="text-lg">AI Keys (Bring Your Own Key)</CardTitle>
          <CardDescription>
            Add an OpenAI, DeepSeek, NVIDIA NIM, or OpenAI-compatible provider key for AI explanations, quizzes, and analysis.
            {" "}Create NVIDIA NIM keys at{" "}
            <a href="https://build.nvidia.com/" target="_blank" rel="noreferrer" className="underline">
              build.nvidia.com
            </a>.
          </CardDescription>
        </div>
        <Button onClick={handleOpen} className="bg-emerald-600 hover:bg-emerald-700">
          <Plus className="w-4 h-4 mr-2" /> Add AI key
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Keys active in this tab</CardTitle>
          <CardDescription>
            Keys are held in memory only, sent directly to the provider, and cleared when this tab reloads or closes.
            Browser extensions or scripts running in this page can still access a key while it is in use.
            Your provider must allow browser (CORS) requests.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {keys.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Key className="w-4 h-4" /> No key configured for this tab.
            </div>
          ) : (
            keys.map((k) => (
              <div key={k.id} className="flex items-center gap-3 px-3 py-2 bg-muted/50 rounded-lg border border-transparent">
                <Key className="w-4 h-4 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium">
                    {k.name ?? `${k.provider} key`}
                    {activeKeyId === k.id && <span className="ml-2 text-emerald-600">Active</span>}
                  </div>
                  <div className="text-xs text-muted-foreground truncate">
                    {k.provider} · {k.keyPrefix ?? "••••••••"} · {k.model || "default model"} ·
                    {k.baseUrl || "default endpoint"}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={activeKeyId === k.id}
                    onClick={() => {
                      setActiveAiKeyBrowser(k.id);
                    }}
                    className="text-xs"
                  >
                    {activeKeyId === k.id ? <Check className="w-3 h-3" /> : "Use"}
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => handleDelete(k.id)} className="text-xs p-1.5">
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {open && (
        <Card className="fixed inset-0 z-50 flex flex-col" style={{ maxWidth: 520, left: "50%", top: "8vh", transform: "translateX(-50%)" }}>
          <CardHeader>
            <CardTitle>Add AI key</CardTitle>
            <CardDescription>Your key is not stored on a server or in browser storage.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-2">
                <Label>Provider</Label>
                <Select
                  value={provider}
                  onValueChange={(value) => {
                    const config = PROVIDERS.find((item) => item.value === value);
                    setProvider(value);
                    setBaseUrl(config?.baseUrl ?? "");
                    setModel(config?.model ?? "");
                  }}
                  disabled={saving}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select provider" />
                  </SelectTrigger>
                  <SelectContent>
                    {PROVIDERS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Key name (optional)</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. My OpenAI key" disabled={saving} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="byok-api-key">API key</Label>
                <Input id="byok-api-key" type="password" autoComplete="new-password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Paste your provider key" disabled={saving} required />
              </div>

              <div className="space-y-2">
                <Label htmlFor="byok-base-url">API endpoint</Label>
                <Input id="byok-base-url" type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.example.com/v1" disabled={saving || provider !== "custom"} required />
              </div>

              <div className="space-y-2">
                <Label htmlFor="byok-model">Model</Label>
                <Input
                  id="byok-model"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={provider === "nvidia-nim" ? "Model name from the NVIDIA NIM catalog" : "e.g. gpt-4o-mini"}
                  disabled={saving}
                  required
                />
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  onClick={handleTestKey}
                  disabled={testing || saving || !apiKey.trim() || !model.trim()}
                  className="flex-1"
                >
                  {testing ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <AlertCircle className="w-3 h-3" />}
                  Test this key
                </Button>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setApiKey("");
                  }}
                  disabled={saving}
                  variant="outline"
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving || !apiKey.trim()}>
                  <Save className="w-4 h-4 mr-2" /> Add key
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
