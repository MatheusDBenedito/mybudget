export type LlmProvider = 'gemini' | 'claude';

export interface LlmToolDefinition {
    name: string;
    description: string;
    parameters: {
        type: 'object';
        properties: Record<string, any>;
        required?: string[];
    };
}

export interface ChatTurnMessage {
    role: 'user' | 'assistant';
    content: string;
}

export type ToolExecutor = (name: string, args: Record<string, any>) => Promise<unknown>;

export function getAvailableLlmProviders(): {
    gemini: boolean;
    claude: boolean;
    defaultProvider: LlmProvider | null;
} {
    const gemini = Boolean(process.env.GEMINI_API_KEY?.trim());
    const claude = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
    const defaultProvider: LlmProvider | null = gemini ? 'gemini' : claude ? 'claude' : null;
    return { gemini, claude, defaultProvider };
}

export async function runLlmWithTools(params: {
    provider: LlmProvider;
    apiKey?: string;
    model?: string;
    anthropicWorkspaceId?: string;
    systemPrompt: string;
    messages: ChatTurnMessage[];
    tools: LlmToolDefinition[];
    executeTool: ToolExecutor;
    maxRounds?: number;
}): Promise<{ reply: string; provider: LlmProvider; model: string }> {
    const maxRounds = params.maxRounds ?? 6;
    if (params.provider === 'claude') {
        return runClaudeLoop(params, maxRounds);
    }
    return runGeminiLoop(params, maxRounds);
}

async function runGeminiLoop(
    params: {
        apiKey?: string;
        model?: string;
        systemPrompt: string;
        messages: ChatTurnMessage[];
        tools: LlmToolDefinition[];
        executeTool: ToolExecutor;
    },
    maxRounds: number,
): Promise<{ reply: string; provider: LlmProvider; model: string }> {
    const apiKey = params.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY não configurada. Adicione em Configurações > Integrações.');
    }
    const primaryModel = params.model?.trim() || process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
    const candidateModels = Array.from(
        new Set([primaryModel, 'gemini-2.5-flash', 'gemini-3.8-pro']),
    );

    const contents: any[] = params.messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
    }));

    const functionDeclarations = params.tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
    }));

    let activeModel = primaryModel;

    const callGeminiWithFallback = async (): Promise<any> => {
        let lastErrText = '';
        let lastStatus = 500;
        for (const candidateModel of candidateModels) {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
            for (let attempt = 0; attempt < 2; attempt++) {
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        systemInstruction: { parts: [{ text: params.systemPrompt }] },
                        contents,
                        tools: [{ functionDeclarations }],
                        generationConfig: { temperature: 0.2 },
                    }),
                });
                if (res.ok) {
                    activeModel = candidateModel;
                    return res.json();
                }
                lastStatus = res.status;
                lastErrText = await res.text().catch(() => '');
                if (res.status === 503 || res.status === 429) {
                    if (attempt === 0) {
                        await new Promise((r) => setTimeout(r, 800));
                        continue;
                    }
                    break; // try next fallback model
                }
                if (res.status === 404) {
                    break; // try next fallback model
                }
                throw new Error(`Erro na API do Gemini (${res.status}): ${lastErrText.slice(0, 300)}`);
            }
        }
        throw new Error(`Erro na API do Gemini (${lastStatus}): ${lastErrText.slice(0, 300)}`);
    };

    for (let round = 0; round < maxRounds; round++) {
        const data = await callGeminiWithFallback();
        const candidate = data?.candidates?.[0];
        const parts: any[] = candidate?.content?.parts ?? [];
        const functionCalls = parts.filter((p) => p.functionCall);

        if (functionCalls.length === 0) {
            const text = parts
                .map((p) => p.text)
                .filter(Boolean)
                .join('\n')
                .trim();
            return {
                reply: text || 'Prontinho! Como posso ajudar mais?',
                provider: 'gemini',
                model: activeModel,
            };
        }

        contents.push({ role: 'model', parts });

        const responseParts: any[] = [];
        for (const callPart of functionCalls) {
            const name = callPart.functionCall.name;
            const args = callPart.functionCall.args ?? {};
            let result: unknown;
            try {
                result = await params.executeTool(name, args);
            } catch (err: any) {
                result = { error: err?.message || 'Erro ao executar ferramenta.' };
            }
            responseParts.push({
                functionResponse: {
                    name,
                    response: { result },
                },
            });
        }

        contents.push({ role: 'user', parts: responseParts });
    }

    return {
        reply: 'Concluí as consultas solicitadas. Posso ajudar em algo mais?',
        provider: 'gemini',
        model: activeModel,
    };
}

export async function fetchAnthropicModels(
    apiKey: string,
    workspaceHeader?: string | null,
): Promise<string[]> {
    try {
        const res = await fetch('https://api.anthropic.com/v1/models?limit=50', {
            headers: {
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
                ...(workspaceHeader ? { 'anthropic-workspace-id': workspaceHeader } : {}),
            },
            signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) return [];
        const data = (await res.json()) as { data?: Array<{ id?: string }> };
        return (data.data ?? [])
            .map((m) => m.id)
            .filter((id): id is string => Boolean(id));
    } catch {
        return [];
    }
}

async function runClaudeLoop(
    params: {
        apiKey?: string;
        model?: string;
        anthropicWorkspaceId?: string;
        systemPrompt: string;
        messages: ChatTurnMessage[];
        tools: LlmToolDefinition[];
        executeTool: ToolExecutor;
    },
    maxRounds: number,
): Promise<{ reply: string; provider: LlmProvider; model: string }> {
    const apiKey = params.apiKey?.trim() || process.env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) {
        throw new Error('ANTHROPIC_API_KEY não configurada. Adicione em Configurações > Integrações.');
    }
    const primaryModel = params.model?.trim() || process.env.CLAUDE_MODEL?.trim() || 'claude-haiku-4-5-20251001';
    const workspaceHeader = params.anthropicWorkspaceId?.trim() || process.env.ANTHROPIC_WORKSPACE_ID?.trim();
    const candidateModels = [primaryModel];

    const messages: any[] = params.messages.map((m) => ({
        role: m.role,
        content: m.content,
    }));

    const tools = params.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
    }));

    let activeModel = primaryModel;
    let discoveredModelsLoaded = false;

    const callClaudeWithFallback = async (): Promise<any> => {
        let lastStatus = 500;
        let lastErrText = '';
        for (let i = 0; i < candidateModels.length; i++) {
            const candidateModel = candidateModels[i];
            const res = await fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                    ...(workspaceHeader ? { 'anthropic-workspace-id': workspaceHeader } : {}),
                },
                body: JSON.stringify({
                    model: candidateModel,
                    max_tokens: 2048,
                    system: params.systemPrompt,
                    messages,
                    tools,
                }),
            });
            if (res.ok) {
                activeModel = candidateModel;
                return res.json();
            }
            lastStatus = res.status;
            lastErrText = await res.text().catch(() => '');
            if (res.status === 404) {
                if (!discoveredModelsLoaded) {
                    discoveredModelsLoaded = true;
                    const liveModels = await fetchAnthropicModels(apiKey, workspaceHeader);
                    const sorted = [...liveModels].sort((a, b) => {
                        const score = (id: string) =>
                            id.includes('sonnet') ? 0 : id.includes('haiku') ? 1 : 2;
                        return score(a) - score(b);
                    });
                    for (const live of sorted) {
                        if (!candidateModels.includes(live)) {
                            candidateModels.push(live);
                        }
                    }
                }
                continue;
            }
            throw new Error(`Erro na API do Claude (${res.status}): ${lastErrText.slice(0, 300)}`);
        }
        throw new Error(`Erro na API do Claude (${lastStatus}): ${lastErrText.slice(0, 300)}`);
    };

    for (let round = 0; round < maxRounds; round++) {
        const data = await callClaudeWithFallback();
        const blocks: any[] = data?.content ?? [];
        const toolUses = blocks.filter((b) => b.type === 'tool_use');

        if (toolUses.length === 0) {
            const text = blocks
                .filter((b) => b.type === 'text')
                .map((b) => b.text)
                .join('\n')
                .trim();
            return {
                reply: text || 'Prontinho! Como posso ajudar mais?',
                provider: 'claude',
                model: activeModel,
            };
        }

        messages.push({ role: 'assistant', content: blocks });

        const toolResults: any[] = [];
        for (const use of toolUses) {
            let result: unknown;
            try {
                result = await params.executeTool(use.name, use.input ?? {});
            } catch (err: any) {
                result = { error: err?.message || 'Erro ao executar ferramenta.' };
            }
            toolResults.push({
                type: 'tool_result',
                tool_use_id: use.id,
                content: JSON.stringify(result),
            });
        }

        messages.push({ role: 'user', content: toolResults });
    }

    return {
        reply: 'Concluí as consultas solicitadas. Posso ajudar em algo mais?',
        provider: 'claude',
        model: activeModel,
    };
}
