"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  FileText,
  Loader2,
  Lock,
  Paperclip,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { API_BASE_URL } from "@/lib/auth";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type LlmProvider = "gemini" | "claude";

interface PendingAction {
  id: string;
  type: string;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  status?: "pending" | "confirmed" | "dismissed";
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  fileName?: string;
  provider?: LlmProvider;
  model?: string;
  pendingActions?: PendingAction[];
}

interface ProviderStatus {
  gemini: boolean;
  claude: boolean;
  defaultProvider: LlmProvider | null;
}

const QUICK_PROMPTS = [
  "Qual o saldo das minhas contas?",
  "Resumo da fatura deste mês",
  "Como está meu financiamento?",
];

export function HulkAssistant() {
  const { user, activeWorkspace } = useAuth();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [provider, setProvider] = useState<LlmProvider>("gemini");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [pdfPassword, setPdfPassword] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !user?.isSuperAdmin || status) return;
    fetch(`${API_BASE_URL}/assistant/status`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ProviderStatus | null) => {
        if (!data) return;
        setStatus(data);
        if (data.defaultProvider) setProvider(data.defaultProvider);
      })
      .catch(() => {});
  }, [open, status, user?.isSuperAdmin]);

  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, sending, open]);

  if (!user?.isSuperAdmin) return null;

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text && !attachedFile) return;
    if (sending) return;

    const userContent = text || `Analisar fatura anexada: ${attachedFile?.name}`;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: userContent,
      fileName: attachedFile?.name,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!textOverride) setInput("");
    const fileToSend = attachedFile;
    const passwordToSend = pdfPassword.trim();
    setAttachedFile(null);
    setPdfPassword("");
    setSending(true);

    try {
      const historyPayload = nextHistory.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      let res: Response;
      if (fileToSend) {
        const fd = new FormData();
        fd.append("file", fileToSend);
        fd.append("messages", JSON.stringify(historyPayload));
        fd.append("provider", provider);
        if (passwordToSend) fd.append("pdfPassword", passwordToSend);
        res = await fetch(`${API_BASE_URL}/assistant/chat`, {
          method: "POST",
          body: fd,
        });
      } else {
        res = await fetch(`${API_BASE_URL}/assistant/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: historyPayload,
            provider,
          }),
        });
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = Array.isArray(data.message) ? data.message[0] : data.message;
        toast.error(errMsg || "O Hulk não conseguiu responder agora.");
        return;
      }

      if (data.availableProviders) {
        setStatus(data.availableProviders);
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: data.reply || "Pronto!",
        provider: data.provider,
        model: data.model,
        pendingActions: Array.isArray(data.pendingActions)
          ? data.pendingActions.map((a: PendingAction) => ({ ...a, status: "pending" }))
          : [],
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch {
      toast.error("Erro de conexão com o servidor do Hulk.");
    } finally {
      setSending(false);
    }
  };

  const handleConfirmAction = async (msgId: string, action: PendingAction) => {
    setConfirmingId(action.id);
    try {
      const res = await fetch(`${API_BASE_URL}/assistant/confirm-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || "Falha ao executar ação.");
        return;
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                pendingActions: m.pendingActions?.map((a) =>
                  a.id === action.id ? { ...a, status: "confirmed" } : a,
                ),
              }
            : m,
        ),
      );
      toast.success(data.message || "Ação confirmada e salva!");
    } catch {
      toast.error("Erro ao confirmar ação.");
    } finally {
      setConfirmingId(null);
    }
  };

  const handleDismissAction = (msgId: string, actionId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              pendingActions: m.pendingActions?.map((a) =>
                a.id === actionId ? { ...a, status: "dismissed" } : a,
              ),
            }
          : m,
      ),
    );
  };

  return (
    <>
      {/* Floating Hulk Trigger Button */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Abrir assistente Hulk"
          title="Falar com o Hulk"
          className="fixed bottom-5 right-5 z-40 group flex items-center gap-2.5 rounded-full border border-emerald-500/40 bg-header p-1.5 pr-4 text-header-foreground shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <img
            src="/hulk-avatar.jpg"
            alt="Hulk"
            className="h-11 w-11 rounded-full object-cover ring-2 ring-emerald-500/70"
          />
          <div className="text-left leading-tight hidden sm:block">
            <div className="text-xs font-semibold flex items-center gap-1">
              Hulk
              <Sparkles className="h-3 w-3 text-emerald-400" />
            </div>
            <div className="text-[10px] text-header-foreground/70">Assistente</div>
          </div>
        </button>
      )}

      {/* Slide-over Chat Drawer */}
      {open && (
        <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l bg-background shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b bg-header px-4 py-3 text-header-foreground">
            <div className="flex items-center gap-3">
              <img
                src="/hulk-avatar.jpg"
                alt="Hulk"
                className="h-10 w-10 rounded-full object-cover ring-2 ring-emerald-500/70"
              />
              <div>
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  Hulk
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                    Super Admin
                  </span>
                </div>
                <div className="text-[11px] text-header-foreground/70 truncate max-w-[190px]">
                  {activeWorkspace?.name ?? "Workspace"}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Provider Switch */}
              <div className="flex items-center rounded-md bg-white/10 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setProvider("gemini")}
                  disabled={status !== null && !status.gemini}
                  title={status && !status.gemini ? "GEMINI_API_KEY não configurada" : "Usar Google Gemini"}
                  className={cn(
                    "rounded px-2 py-1 font-medium transition-colors disabled:opacity-40",
                    provider === "gemini"
                      ? "bg-emerald-500 text-white"
                      : "text-header-foreground/80 hover:text-white",
                  )}
                >
                  Gemini
                </button>
                <button
                  type="button"
                  onClick={() => setProvider("claude")}
                  disabled={status !== null && !status.claude}
                  title={status && !status.claude ? "ANTHROPIC_API_KEY não configurada" : "Usar Anthropic Claude"}
                  className={cn(
                    "rounded px-2 py-1 font-medium transition-colors disabled:opacity-40",
                    provider === "claude"
                      ? "bg-emerald-500 text-white"
                      : "text-header-foreground/80 hover:text-white",
                  )}
                >
                  Claude
                </button>
              </div>

              {messages.length > 0 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-header-foreground/80 hover:bg-white/10 hover:text-white"
                  title="Limpar conversa"
                  onClick={() => setMessages([])}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}

              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-header-foreground/80 hover:bg-white/10 hover:text-white"
                aria-label="Fechar assistente"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
            {status && !status.gemini && !status.claude && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                Nenhuma chave de IA configurada no servidor. Adicione{" "}
                <code>GEMINI_API_KEY</code> ou <code>ANTHROPIC_API_KEY</code> nas variáveis de
                ambiente da Vercel para ativar o Hulk.
              </div>
            )}

            {messages.length === 0 && (
              <div className="flex flex-col items-center text-center pt-6 space-y-4">
                <img
                  src="/hulk-avatar.jpg"
                  alt="Hulk"
                  className="h-20 w-20 rounded-full object-cover ring-2 ring-emerald-500/60 shadow-md"
                />
                <div className="space-y-1 max-w-xs">
                  <p className="font-semibold text-sm">Au! Eu sou o Hulk.</p>
                  <p className="text-xs text-muted-foreground">
                    Posso consultar seus saldos, fluxo de caixa, investimentos, lançar compras no
                    cartão ou bater sua fatura em PDF com os registros do sistema.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-1.5 pt-2">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendMessage(q)}
                      className="rounded-full border bg-card px-3 py-1.5 text-xs hover:bg-muted transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn("flex gap-2.5", msg.role === "user" ? "justify-end" : "justify-start")}
              >
                {msg.role === "assistant" && (
                  <img
                    src="/hulk-avatar.jpg"
                    alt="Hulk"
                    className="h-7 w-7 shrink-0 rounded-full object-cover mt-0.5 ring-1 ring-emerald-500/50"
                  />
                )}
                <div className={cn("max-w-[85%] space-y-2", msg.role === "user" && "items-end flex flex-col")}>
                  <div
                    className={cn(
                      "rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap",
                      msg.role === "user"
                        ? "bg-primary text-primary-foreground rounded-tr-sm"
                        : "bg-card border rounded-tl-sm",
                    )}
                  >
                    {msg.fileName && (
                      <div className="mb-1.5 inline-flex items-center gap-1 rounded bg-black/15 px-2 py-0.5 text-[11px]">
                        <FileText className="h-3 w-3" />
                        {msg.fileName}
                      </div>
                    )}
                    <div>{msg.content}</div>
                    {msg.role === "assistant" && msg.provider && (
                      <div className="mt-1.5 text-[10px] text-muted-foreground">
                        via {msg.provider === "claude" ? "Claude" : "Gemini"}
                      </div>
                    )}
                  </div>

                  {/* Action Confirmation Cards */}
                  {msg.pendingActions?.map((action) => (
                    <div
                      key={action.id}
                      className="w-full rounded-xl border bg-card p-3 text-xs shadow-xs space-y-2"
                    >
                      <div>
                        <div className="font-semibold text-foreground">{action.title}</div>
                        <div className="text-muted-foreground">{action.description}</div>
                      </div>
                      {action.status === "confirmed" ? (
                        <div className="inline-flex items-center gap-1 text-positive font-medium">
                          <Check className="h-3.5 w-3.5" />
                          Confirmado e salvo
                        </div>
                      ) : action.status === "dismissed" ? (
                        <div className="text-muted-foreground italic">Cancelado</div>
                      ) : (
                        <div className="flex items-center gap-2 pt-1">
                          <Button
                            size="sm"
                            className="h-7 text-xs"
                            disabled={confirmingId === action.id}
                            onClick={() => void handleConfirmAction(msg.id, action)}
                          >
                            {confirmingId === action.id ? (
                              <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="mr-1.5 h-3 w-3" />
                            )}
                            Confirmar
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            disabled={confirmingId === action.id}
                            onClick={() => handleDismissAction(msg.id, action.id)}
                          >
                            Cancelar
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {sending && (
              <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                <img
                  src="/hulk-avatar.jpg"
                  alt="Hulk"
                  className="h-7 w-7 rounded-full object-cover ring-1 ring-emerald-500/50"
                />
                <span className="inline-flex items-center gap-1.5 rounded-2xl border bg-card px-3 py-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Hulk está analisando...
                </span>
              </div>
            )}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="border-t bg-card p-3 space-y-2"
          >
            {attachedFile && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 p-2 text-xs">
                <span className="inline-flex items-center gap-1 font-medium truncate max-w-[200px]">
                  <FileText className="h-3.5 w-3.5 text-primary shrink-0" />
                  {attachedFile.name}
                </span>
                <div className="flex items-center gap-1 flex-1 min-w-[130px]">
                  <Lock className="h-3 w-3 text-muted-foreground shrink-0" />
                  <Input
                    type="password"
                    placeholder="Senha do PDF (opcional)"
                    value={pdfPassword}
                    onChange={(e) => setPdfPassword(e.target.value)}
                    className="h-7 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAttachedFile(null);
                    setPdfPassword("");
                  }}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Remover anexo"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  if (file) setAttachedFile(file);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0"
                title="Anexar fatura em PDF"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-4 w-4" />
              </Button>
              <Input
                placeholder="Pergunte algo ou peça ao Hulk..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={sending}
              />
              <Button type="submit" size="icon" disabled={sending || (!input.trim() && !attachedFile)}>
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
