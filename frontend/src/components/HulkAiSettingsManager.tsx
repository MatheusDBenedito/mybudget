"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Save, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { API_BASE_URL } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

type LlmProvider = "gemini" | "claude";

interface ProviderInfo {
  configured: boolean;
  source: "db" | "env" | "none";
  maskedKey: string | null;
  model: string;
  availableModels?: string[];
  workspaceId?: string | null;
}

interface AiSettingsResponse {
  defaultProvider: LlmProvider;
  effectiveDefaultProvider: LlmProvider | null;
  gemini: ProviderInfo;
  claude: ProviderInfo;
}

const GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.8-pro",
  "gemini-2.5-flash",
];

const CLAUDE_MODELS = [
  "claude-haiku-4-5-20251001",
  "claude-sonnet-4-5-20250929",
  "claude-opus-4-5-20251101",
];

export function HulkAiSettingsManager() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<AiSettingsResponse | null>(null);

  const [defaultProvider, setDefaultProvider] = useState<LlmProvider>("gemini");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [geminiModel, setGeminiModel] = useState("gemini-3.8-flash");
  const [anthropicApiKey, setAnthropicApiKey] = useState("");
  const [anthropicWorkspaceId, setAnthropicWorkspaceId] = useState("");
  const [claudeModel, setClaudeModel] = useState("claude-sonnet-4-20250514");

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/assistant/settings`);
      if (!res.ok) throw new Error("Falha ao carregar configurações de IA");
      const data = (await res.json()) as AiSettingsResponse;
      setSettings(data);
      setDefaultProvider(data.defaultProvider ?? "gemini");
      setGeminiModel(data.gemini?.model || "gemini-3.8-flash");
      setClaudeModel(data.claude?.model || "claude-sonnet-4-20250514");
      setAnthropicWorkspaceId(data.claude?.workspaceId || "");
    } catch {
      toast.error("Não foi possível carregar as configurações do Hulk.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        defaultProvider,
        geminiModel,
        claudeModel,
        anthropicWorkspaceId: anthropicWorkspaceId.trim() || null,
      };
      if (geminiApiKey.trim()) payload.geminiApiKey = geminiApiKey.trim();
      if (anthropicApiKey.trim()) payload.anthropicApiKey = anthropicApiKey.trim();

      const res = await fetch(`${API_BASE_URL}/assistant/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || "Falha ao salvar chaves de IA.");
        return;
      }

      setSettings(data);
      setGeminiApiKey("");
      setAnthropicApiKey("");
      toast.success("Configurações do Hulk salvas com segurança!");
    } catch {
      toast.error("Erro de conexão ao salvar configurações.");
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async (provider: LlmProvider) => {
    setSaving(true);
    try {
      const payload =
        provider === "gemini" ? { geminiApiKey: null } : { anthropicApiKey: null };
      const res = await fetch(`${API_BASE_URL}/assistant/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || "Falha ao remover chave.");
        return;
      }
      setSettings(data);
      toast.success(
        provider === "gemini"
          ? "Chave do Gemini removida do banco."
          : "Chave do Claude removida do banco.",
      );
    } catch {
      toast.error("Erro ao remover chave.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Carregando configurações do Hulk...
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-muted/30 p-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-emerald-600" />
            IA padrão do Assistente Hulk
          </div>
          <p className="text-xs text-muted-foreground">
            Escolha qual provedor o Hulk abre por padrão (você também pode alternar direto no chat).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDefaultProvider("gemini")}
            className={cn(
              "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
              defaultProvider === "gemini"
                ? "border-foreground bg-foreground text-background"
                : "bg-card hover:bg-muted",
            )}
          >
            Google Gemini
          </button>
          <button
            type="button"
            onClick={() => setDefaultProvider("claude")}
            className={cn(
              "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
              defaultProvider === "claude"
                ? "border-foreground bg-foreground text-background"
                : "bg-card hover:bg-muted",
            )}
          >
            Anthropic Claude
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Gemini Card */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">Google Gemini</CardTitle>
              <StatusBadge info={settings?.gemini} />
            </div>
            <CardDescription className="text-xs">
              Chave criptografada (AES-256-GCM) no banco. Possui faixa gratuita no Google AI Studio.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {settings?.gemini.maskedKey && (
              <div className="flex items-center justify-between rounded-md bg-muted/60 px-3 py-1.5 text-xs">
                <span className="font-mono text-muted-foreground">
                  Salva: {settings.gemini.maskedKey}
                </span>
                {settings.gemini.source === "db" && (
                  <button
                    type="button"
                    onClick={() => void handleClearKey("gemini")}
                    className="inline-flex items-center gap-1 text-destructive hover:underline"
                    disabled={saving}
                  >
                    <Trash2 className="h-3 w-3" />
                    Remover
                  </button>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="gemini-key" className="text-xs">
                {settings?.gemini.configured ? "Substituir GEMINI_API_KEY" : "GEMINI_API_KEY"}
              </Label>
              <PasswordInput
                id="gemini-key"
                placeholder="AIza..."
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
                autoComplete="off"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Modelo Gemini</Label>
              <Select value={geminiModel} onValueChange={setGeminiModel}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GEMINI_MODELS.map((m) => (
                    <SelectItem key={m} value={m} className="text-xs">
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {/* Claude Card */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">Anthropic Claude</CardTitle>
              <StatusBadge info={settings?.claude} />
            </div>
            <CardDescription className="text-xs">
              Chave criptografada (AES-256-GCM) no banco. Requer créditos na console Anthropic.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {settings?.claude.maskedKey && (
              <div className="flex items-center justify-between rounded-md bg-muted/60 px-3 py-1.5 text-xs">
                <span className="font-mono text-muted-foreground">
                  Salva: {settings.claude.maskedKey}
                </span>
                {settings.claude.source === "db" && (
                  <button
                    type="button"
                    onClick={() => void handleClearKey("claude")}
                    className="inline-flex items-center gap-1 text-destructive hover:underline"
                    disabled={saving}
                  >
                    <Trash2 className="h-3 w-3" />
                    Remover
                  </button>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="claude-key" className="text-xs">
                {settings?.claude.configured ? "Substituir ANTHROPIC_API_KEY" : "ANTHROPIC_API_KEY"}
              </Label>
              <PasswordInput
                id="claude-key"
                placeholder="sk-ant-..."
                value={anthropicApiKey}
                onChange={(e) => setAnthropicApiKey(e.target.value)}
                autoComplete="off"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="anthropic-ws" className="text-xs">
                Anthropic Workspace ID (opcional — apenas para chaves sem escopo)
              </Label>
              <Input
                id="anthropic-ws"
                placeholder="wrkspc_..."
                value={anthropicWorkspaceId}
                onChange={(e) => setAnthropicWorkspaceId(e.target.value)}
                className="h-9 text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Modelo Claude</Label>
              <Select value={claudeModel} onValueChange={setClaudeModel}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(settings?.claude.availableModels?.length
                    ? settings.claude.availableModels
                    : CLAUDE_MODELS
                  ).map((m) => (
                    <SelectItem key={m} value={m} className="text-xs">
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          {saving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Save className="mr-2 h-4 w-4" />
          )}
          Salvar configurações do Hulk
        </Button>
      </div>
    </form>
  );
}

function StatusBadge({ info }: { info?: ProviderInfo }) {
  if (!info || !info.configured) {
    return (
      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
        Não configurada
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-positive-soft px-2 py-0.5 text-[11px] font-medium text-positive">
      <CheckCircle2 className="h-3 w-3" />
      {info.source === "db" ? "Ativa (Salva)" : "Ativa (.env)"}
    </span>
  );
}
