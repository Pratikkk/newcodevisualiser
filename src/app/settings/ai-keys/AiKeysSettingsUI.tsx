"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Save, Key, Loader2, AlertCircle } from "lucide-react";
import { toast } from "@/hooks/use-toast";

const PROVIDERS: { value: string; label: string; baseUrl?: string }[] = [
  { value: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1" },
  { value: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1" },
  { value: "google", label: "Google (OpenAI-compatible)", baseUrl: undefined },
  { value: "anthropic", label: "Anthropic (OpenAI-compatible proxy)", baseUrl: undefined },
  { value: "custom", label: "Custom / OpenAI-compatible endpoint", baseUrl: undefined },
];

interface StoredKey {
  id: string;
  provider: string;
  name: string | null;
  keyPrefix: string | null;
  baseUrl: string | null;
  model: string | null;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

interface AiKeysSettingsUIProps {
  session: { user: { id: string; name?: string | null; email?: string | null } } | null;
}

export default function AiKeysSettingsUI({ session }: AiKeysSettingsUIProps) {
  const [keys, setKeys] = useState<StoredKey[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [provider, setProvider] = useState("openai");
  const [name, setName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");

  useEffect(() => {
    loadKeys();
  }, [session]);

  const loadKeys = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    try {
      const res = await fetch("/api/ai-keys", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setKeys(data.keys ?? []);
      } else if (res.status === 401) {
        setKeys([]);
      } else {
        toast({ title: "Could not load AI keys", variant: "destructive" });
      }
    } catch {
      toast({ title: "Could not load AI keys", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [session]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey && !editingId) {
      toast({ title: "API key is required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/ai-keys", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          apiKey: apiKey || null,
          name: name || null,
          baseUrl: baseUrl || null,
          model: model || null,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to save AI key");
      }
      const data = await res.json();
      setKeys((ks) => {
        const next = ks.filter((k) => k.id !== editingId);
        return [{ ...data.key, updatedAt: new Date().toISOString() }, ...next];
      });
      setOpen(false);
      setEditingId(null);
      setApiKey("");
      toast({ title: "AI key saved", description: "The key is encrypted at rest." });
    } catch (e) {
      toast({ title: "Failed to save AI key", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Remove this AI key? You'll fall back to the app's free AI tier.")) return;
    try {
      const res = await fetch(`/api/ai-keys?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Delete failed");
      setKeys((ks) => ks.filter((k) => k.id !== id));
      toast({ title: "AI key removed" });
    } catch {
      toast({ title: "Failed to remove AI key", variant: "destructive" });
    }
  };

  /** Test the key currently typed in the form (transient header — never stored by this call). */
  const handleTestKey = async () => {
    if (!apiKey) {
      toast({ title: "Enter an API key to test", variant: "destructive" });
      return;
    }
    setTesting(true);
    try {
      const res = await fetch("/api/explain", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "x-byok-api-key": apiKey,
        },
        body: JSON.stringify({ mode: "overview", code: "console.log('hi');", language: "javascript" }),
      });
      if (res.ok) {
        toast({ title: "Key works", description: `Explain call succeeded via ${provider}.` });
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Test failed (${res.status})`);
      }
    } catch (e) {
      toast({ title: "Key test failed", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setTesting(false);
    }
  };

  const handleOpen = (edit?: StoredKey) => {
    if (edit) {
      setEditingId(edit.id);
      setProvider(edit.provider);
      setName(edit.name ?? "");
      setBaseUrl(edit.baseUrl ?? "");
      setModel(edit.model ?? "");
      setApiKey("");
    } else {
      setEditingId(null);
      setProvider("openai");
      setName("");
      setApiKey("");
      setBaseUrl("");
      setModel("");
    }
    setOpen(true);
  };

  const selectedProvider = PROVIDERS.find((p) => p.value === provider);

  if (!session) {
    return (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Sign in to manage AI keys</CardTitle>
            <CardDescription>
              Sign in with your email to connect and manage your own AI provider keys.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              You can still use the app's free AI tier without signing in. Signing in lets you
              store your own API key so you pay for your own AI usage and choose your provider.
            </p>
          </CardContent>
          <CardFooter>
            <Button asChild className="bg-emerald-600 hover:bg-emerald-700 w-full">
              <Link href="/api/auth/signin">Sign in with email</Link>
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <CardTitle className="text-lg">AI Keys (Bring Your Own Key)</CardTitle>
          <CardDescription>
            Connect your own AI provider key so you pay for your own AI usage and choose your model.
            Without a key, the app uses its free AI tier (no key required).
          </CardDescription>
        </div>
        <Button onClick={() => handleOpen()} disabled={loading} className="bg-emerald-600 hover:bg-emerald-700">
          <Plus className="w-4 h-4 mr-2" /> Add AI key
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your keys</CardTitle>
          <CardDescription>Keys are encrypted at rest. Only the masked prefix is shown.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading…
            </div>
          ) : keys.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Key className="w-4 h-4" /> No keys yet — add one to use your own provider.
            </div>
          ) : (
            keys.map((k) => (
              <div key={k.id} className="flex items-center gap-3 px-3 py-2 bg-muted/50 rounded-lg border border-transparent">
                <Key className="w-4 h-4 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium">{k.name ?? `Untitled ${k.provider} key`}</div>
                  <div className="text-xs text-muted-foreground truncate">
                    {k.provider} · {k.keyPrefix ?? "••••••••"} · {k.model || "default model"} ·
                    {k.baseUrl || "default endpoint"}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => handleOpen(k)} className="text-xs">
                    Edit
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
            <CardTitle>{editingId ? "Edit AI key" : "Add AI key"}</CardTitle>
            <CardDescription>
              The key is encrypted before storage and never shown back to you in full.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleSave} className="space-y-4">
              <Label>Provider</Label>
              <Select value={provider} onValueChange={setProvider} disabled={saving || !!editingId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select provider" />
                </SelectTrigger>
                <SelectContent>
                  {PROVIDERS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Label>Key name (optional)</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. My OpenAI key" disabled={saving} />

              <Label>API key</Label>
              <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-…" disabled={saving || !!editingId} />
              {editingId && (
                <p className="text-xs text-muted-foreground">Leave blank to keep the existing key.</p>
              )}

              <Label>Base URL (optional)</Label>
              <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={selectedProvider?.baseUrl ?? "https://api.example.com/v1"} disabled={saving} />

              <Label>Default model (optional)</Label>
              <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="e.g. gpt-4o-mini" disabled={saving} />

              <div className="flex items-center gap-2">
                <Button type="button" onClick={handleTestKey} disabled={testing || !apiKey} className="flex-1">
                  {testing ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <AlertCircle className="w-3 h-3" />}
                  Test this key
                </Button>
              </div>

              <CardFooter className="flex justify-end gap-2">
                <Button type="button" onClick={() => setOpen(false)} disabled={saving} variant="outline">
                  Cancel
                </Button>
                <Button type="submit" disabled={saving || (!apiKey && !editingId)}>
                  <Save className="w-4 h-4 mr-2" /> {editingId ? "Save changes" : "Add key"}
                </Button>
              </CardFooter>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
