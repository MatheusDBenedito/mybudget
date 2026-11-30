import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { TransactionsService } from '../transactions/transactions.service';
import { CardTransactionsService } from '../card-transactions/card-transactions.service';
import { CashFlowService } from '../cash-flow/cash-flow.service';
import { InvestmentsService } from '../investments/investments.service';
import { FinancingsService } from '../financings/financings.service';
import { parseBankInvoiceText, reconcileInvoiceWithDb } from './assistant-invoice.helper';
import { decryptApiKey, encryptApiKey, maskApiKey } from './assistant-crypto.helper';
import {
    type ChatTurnMessage,
    fetchAnthropicModels,
    type LlmProvider,
    runLlmWithTools,
} from './assistant-llm.client';
import { HULK_TOOLS, type PendingAssistantAction } from './assistant-tools.definition';

@Injectable()
export class AssistantService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly accounts: AccountsService,
        private readonly transactions: TransactionsService,
        private readonly cardTransactions: CardTransactionsService,
        private readonly cashFlow: CashFlowService,
        private readonly investments: InvestmentsService,
        private readonly financings: FinancingsService,
    ) {}

    private resolveEncryptionSecret(): string {
        return process.env.JWT_SECRET?.trim() || 'myfinance-local-dev-jwt-secret-min-32-chars';
    }

    private async resolveAiRuntime(userId: string) {
        const record = await this.prisma.userAiSettings.findUnique({ where: { userId } });
        const secret = this.resolveEncryptionSecret();

        const dbGemini = decryptApiKey(record?.geminiApiKeyEnc, secret);
        const envGemini = process.env.GEMINI_API_KEY?.trim() || null;
        const geminiKey = dbGemini || envGemini;
        const geminiSource: 'db' | 'env' | 'none' = dbGemini ? 'db' : envGemini ? 'env' : 'none';

        const dbClaude = decryptApiKey(record?.anthropicApiKeyEnc, secret);
        const envClaude = process.env.ANTHROPIC_API_KEY?.trim() || null;
        const claudeKey = dbClaude || envClaude;
        const claudeSource: 'db' | 'env' | 'none' = dbClaude ? 'db' : envClaude ? 'env' : 'none';

        const preferred: LlmProvider = record?.defaultProvider === 'claude' ? 'claude' : 'gemini';
        const available = {
            gemini: Boolean(geminiKey),
            claude: Boolean(claudeKey),
        };
        const defaultProvider: LlmProvider | null = available[preferred]
            ? preferred
            : available.gemini
              ? 'gemini'
              : available.claude
                ? 'claude'
                : null;

        const savedGeminiModel = record?.geminiModel?.trim();
        const effectiveGeminiModel =
            savedGeminiModel && savedGeminiModel !== 'gemini-2.5-flash'
                ? savedGeminiModel
                : process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';

        const savedClaudeModel = record?.claudeModel?.trim();
        const effectiveClaudeModel =
            savedClaudeModel && savedClaudeModel !== 'claude-3-5-haiku-latest'
                ? savedClaudeModel
                : process.env.CLAUDE_MODEL?.trim() || 'claude-haiku-4-5-20251001';

        return {
            geminiKey,
            geminiSource,
            geminiModel: effectiveGeminiModel,
            claudeKey,
            claudeSource,
            claudeModel: effectiveClaudeModel,
            anthropicWorkspaceId: record?.anthropicWorkspaceId?.trim() || process.env.ANTHROPIC_WORKSPACE_ID?.trim() || null,
            preferredProvider: preferred,
            available,
            defaultProvider,
        };
    }

    async getStatus(userId: string) {
        const runtime = await this.resolveAiRuntime(userId);
        return {
            gemini: runtime.available.gemini,
            claude: runtime.available.claude,
            defaultProvider: runtime.defaultProvider,
        };
    }

    async getSettings(userId: string) {
        const runtime = await this.resolveAiRuntime(userId);
        const rawClaudeModels = runtime.claudeKey
            ? await fetchAnthropicModels(runtime.claudeKey, runtime.anthropicWorkspaceId)
            : [];
        const liveClaudeModels = [...rawClaudeModels].sort((a, b) => {
            const score = (id: string) => (id.includes('haiku') ? 0 : id.includes('sonnet') ? 1 : 2);
            return score(a) - score(b);
        });
        const activeClaudeModel =
            liveClaudeModels.length > 0 && !liveClaudeModels.includes(runtime.claudeModel)
                ? liveClaudeModels[0]
                : runtime.claudeModel;

        return {
            defaultProvider: runtime.preferredProvider,
            effectiveDefaultProvider: runtime.defaultProvider,
            gemini: {
                configured: runtime.available.gemini,
                source: runtime.geminiSource,
                maskedKey: maskApiKey(runtime.geminiKey),
                model: runtime.geminiModel,
            },
            claude: {
                configured: runtime.available.claude,
                source: runtime.claudeSource,
                maskedKey: maskApiKey(runtime.claudeKey),
                model: activeClaudeModel,
                availableModels: liveClaudeModels,
                workspaceId: runtime.anthropicWorkspaceId,
            },
        };
    }

    async updateSettings(
        userId: string,
        dto: {
            defaultProvider?: LlmProvider;
            geminiApiKey?: string | null;
            geminiModel?: string | null;
            anthropicApiKey?: string | null;
            anthropicWorkspaceId?: string | null;
            claudeModel?: string | null;
        },
    ) {
        const secret = this.resolveEncryptionSecret();
        const data: Record<string, any> = {};

        if (dto.defaultProvider === 'gemini' || dto.defaultProvider === 'claude') {
            data.defaultProvider = dto.defaultProvider;
        }
        if (dto.geminiApiKey !== undefined) {
            data.geminiApiKeyEnc = dto.geminiApiKey?.trim()
                ? encryptApiKey(dto.geminiApiKey.trim(), secret)
                : null;
        }
        if (dto.anthropicApiKey !== undefined) {
            data.anthropicApiKeyEnc = dto.anthropicApiKey?.trim()
                ? encryptApiKey(dto.anthropicApiKey.trim(), secret)
                : null;
        }
        if (dto.geminiModel !== undefined) {
            data.geminiModel = dto.geminiModel?.trim() || null;
        }
        if (dto.claudeModel !== undefined) {
            data.claudeModel = dto.claudeModel?.trim() || null;
        }
        if (dto.anthropicWorkspaceId !== undefined) {
            data.anthropicWorkspaceId = dto.anthropicWorkspaceId?.trim() || null;
        }

        await this.prisma.userAiSettings.upsert({
            where: { userId },
            create: {
                userId,
                defaultProvider: data.defaultProvider ?? 'gemini',
                geminiApiKeyEnc: data.geminiApiKeyEnc ?? null,
                geminiModel: data.geminiModel ?? null,
                anthropicApiKeyEnc: data.anthropicApiKeyEnc ?? null,
                anthropicWorkspaceId: data.anthropicWorkspaceId ?? null,
                claudeModel: data.claudeModel ?? null,
            },
            update: data,
        });

        return this.getSettings(userId);
    }

    async chat(params: {
        userId: string;
        workspaceId: string;
        userName: string;
        messages: ChatTurnMessage[];
        provider?: LlmProvider;
        fileBuffer?: Buffer;
        fileName?: string;
        pdfPassword?: string;
    }) {
        const runtime = await this.resolveAiRuntime(params.userId);
        const chosenProvider: LlmProvider | null =
            params.provider && runtime.available[params.provider]
                ? params.provider
                : runtime.defaultProvider;

        if (!chosenProvider) {
            throw new BadRequestException(
                'Nenhuma chave de IA configurada. Adicione em Configurações > Integrações.',
            );
        }

        let extractedPdfText: string | null = null;
        if (params.fileBuffer) {
            extractedPdfText = await this.extractPdfText(params.fileBuffer, params.pdfPassword);
        }

        const pendingActions: PendingAssistantAction[] = [];
        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

        const systemPrompt = [
            `Você é o Hulk, o assistente financeiro pessoal do aplicativo MyFinance (inspirado no cachorrinho Hulk do ${params.userName}).`,
            `Seja simpático, direto, objetivo e preciso com valores em R$ (pt-BR). Data de hoje: ${todayStr}.`,
            `Use as ferramentas de leitura para consultar dados reais antes de responder.`,
            `Para QUALQUER alteração no banco (criar lançamento, mover compra de fatura, alterar data/valor, dar baixa), NUNCA diga que já foi gravado: chame a ferramenta \`propose_*\` correspondente para gerar o card de confirmação para o usuário clicar em Confirmar.`,
            extractedPdfText
                ? `O usuário anexou o arquivo "${params.fileName || 'fatura.pdf'}". Use \`reconcile_uploaded_invoice\` para cruzar os itens com o banco e também analise o texto extraído abaixo se necessário:\n--- INÍCIO PDF ---\n${extractedPdfText.slice(0, 14000)}\n--- FIM PDF ---`
                : '',
        ]
            .filter(Boolean)
            .join('\n\n');

        const result = await runLlmWithTools({
            provider: chosenProvider,
            apiKey: chosenProvider === 'claude' ? (runtime.claudeKey ?? undefined) : (runtime.geminiKey ?? undefined),
            model: chosenProvider === 'claude' ? runtime.claudeModel : runtime.geminiModel,
            anthropicWorkspaceId: runtime.anthropicWorkspaceId ?? undefined,
            systemPrompt,
            messages: params.messages,
            tools: HULK_TOOLS,
            executeTool: async (name, args) =>
                this.executeTool(params.workspaceId, name, args, extractedPdfText, pendingActions),
        }).catch((err: any) => {
            throw new BadRequestException(err?.message || 'Erro ao consultar o provedor de IA.');
        });

        return {
            ...result,
            pendingActions,
            availableProviders: {
                gemini: runtime.available.gemini,
                claude: runtime.available.claude,
                defaultProvider: runtime.defaultProvider,
            },
        };
    }

    async resolveWorkspaceId(userId: string, requestedWorkspaceId?: string): Promise<string> {
        const trimmed = requestedWorkspaceId?.trim();
        if (trimmed) {
            const exists = await this.prisma.workspace.findUnique({
                where: { id: trimmed },
                select: { id: true },
            });
            if (exists) return exists.id;
        }
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { defaultWorkspaceId: true },
        });
        if (user?.defaultWorkspaceId) return user.defaultWorkspaceId;
        const firstMembership = await this.prisma.workspaceUser.findFirst({
            where: { userId, status: 'ACTIVE' },
            select: { workspaceId: true },
        });
        if (!firstMembership) {
            throw new BadRequestException('Nenhum workspace ativo encontrado.');
        }
        return firstMembership.workspaceId;
    }

    async confirmAction(workspaceId: string, action: PendingAssistantAction) {
        switch (action.type) {
            case 'create_transaction':
                return this.execCreateTransaction(workspaceId, action.payload);
            case 'create_card_transaction':
                return this.execCreateCardTransaction(workspaceId, action.payload);
            case 'move_card_invoices':
                return this.execMoveCardInvoices(workspaceId, action.payload);
            case 'update_transaction_date':
                return this.execUpdateTransactionDate(workspaceId, action.payload);
            case 'settle_transaction':
                return this.execSettleTransaction(workspaceId, action.payload);
            case 'adjust_card_transaction_amount':
                return this.execAdjustCardAmount(workspaceId, action.payload);
            default:
                throw new BadRequestException('Ação desconhecida.');
        }
    }

    private async executeTool(
        workspaceId: string,
        name: string,
        args: Record<string, any>,
        extractedPdfText: string | null,
        pendingActions: PendingAssistantAction[],
    ): Promise<unknown> {
        const now = new Date();
        const curMonth = now.getMonth() + 1;
        const curYear = now.getFullYear();

        switch (name) {
            case 'get_accounts': {
                const accounts = await this.accounts.findAll(workspaceId);
                return accounts.map((a: any) => ({
                    id: a.id,
                    name: a.name,
                    type: a.type,
                    currency: a.currency,
                    balance: a.balance,
                    freeBalance: a.freeBalance,
                    potsCount: Array.isArray(a.pots) ? a.pots.length : 0,
                }));
            }

            case 'get_cash_flow': {
                const m = Number(args.month) || curMonth;
                const y = Number(args.year) || curYear;
                const count = Math.min(12, Math.max(1, Number(args.monthsCount) || 3));
                const cf = await this.cashFlow.getCashFlow(workspaceId, m, y, count);
                return {
                    months: cf.months,
                    openingBalance: cf.openingBalance,
                    summary: cf.summary,
                    sections: cf.sections.map((s) => ({
                        title: s.title,
                        totals: s.totals,
                        openTotals: s.openTotals,
                    })),
                };
            }

            case 'get_transactions': {
                const m = Number(args.month) || curMonth;
                const y = Number(args.year) || curYear;
                const list = await this.transactions.findAll(workspaceId, m, y);
                const search = String(args.search || '').trim().toLowerCase();
                const filtered = search
                    ? list.filter((t: any) => String(t.description || '').toLowerCase().includes(search))
                    : list;
                return filtered.slice(0, 60).map((t: any) => ({
                    id: t.id,
                    description: t.description,
                    amount: t.amount,
                    type: t.type,
                    status: t.status,
                    date: t.date,
                    isFixed: t.isFixed,
                    installmentGroupId: t.installmentGroupId,
                    category: t.category?.name ?? null,
                }));
            }

            case 'get_card_invoice': {
                const m = Number(args.month) || curMonth;
                const y = Number(args.year) || curYear;
                const cards = await this.prisma.creditCard.findMany({
                    where: { workspaceId },
                    select: { id: true, name: true, dueDay: true },
                });
                const cardNameFilter = String(args.cardName || '').trim().toLowerCase();
                const targetCards = cardNameFilter
                    ? cards.filter((c) => c.name.toLowerCase().includes(cardNameFilter))
                    : cards;

                const results = [];
                for (const card of targetCards) {
                    const items = await this.cardTransactions.findAllByInvoice(workspaceId, card.id, m, y);
                    const total = Math.round(items.reduce((s: number, i: any) => s + Number(i.amount), 0) * 100) / 100;
                    results.push({
                        cardId: card.id,
                        cardName: card.name,
                        dueDay: card.dueDay,
                        total,
                        count: items.length,
                        items: items.map((i: any) => ({
                            id: i.id,
                            description: i.description,
                            amount: i.amount,
                            date: i.date,
                            invoiceDate: i.invoiceDate,
                            isFixed: i.isFixed,
                            holder: i.cardHolder?.name ?? null,
                        })),
                    });
                }
                return results;
            }

            case 'get_investments_and_goals': {
                const [investments, goals] = await Promise.all([
                    this.investments.findAll(workspaceId),
                    this.prisma.investmentGoal.findMany({ where: { workspaceId } }),
                ]);
                return {
                    investments: (investments as any[]).map((i) => ({
                        id: i.id,
                        name: i.name,
                        type: i.type,
                        investedAmount: i.investedAmount,
                        grossValue: i.grossValue ?? i.currentValue,
                        netValue: i.netValue ?? i.currentValue,
                        maturityDate: i.maturityDate ?? null,
                    })),
                    goals,
                };
            }

            case 'get_financings': {
                return this.financings.list(workspaceId);
            }

            case 'reconcile_uploaded_invoice': {
                if (!extractedPdfText) {
                    return { error: 'Nenhum PDF de fatura foi anexado nesta mensagem.' };
                }
                const m = Number(args.month) || curMonth;
                const y = Number(args.year) || curYear;
                const cards = await this.prisma.creditCard.findMany({
                    where: { workspaceId },
                    select: { id: true, name: true },
                });
                const filter = String(args.cardName || '').trim().toLowerCase();
                const card = (filter ? cards.find((c) => c.name.toLowerCase().includes(filter)) : cards[0]) ?? cards[0];
                if (!card) return { error: 'Nenhum cartão encontrado no workspace.' };

                const parsed = parseBankInvoiceText(extractedPdfText);
                const dbItems = await this.cardTransactions.findAllByInvoice(workspaceId, card.id, m, y);
                const report = reconcileInvoiceWithDb(
                    parsed.items,
                    dbItems.map((d: any) => ({
                        id: d.id,
                        description: d.description,
                        amount: Number(d.amount),
                        date: String(d.date).slice(0, 10),
                        invoiceDate: String(d.invoiceDate).slice(0, 10),
                        isFixed: Boolean(d.isFixed),
                        ignoredInvoices: d.ignoredInvoices ?? null,
                        installmentGroupId: d.installmentGroupId ?? null,
                        holderName: d.cardHolder?.name ?? null,
                    })),
                );
                return {
                    cardId: card.id,
                    cardName: card.name,
                    declaredPdfTotal: parsed.declaredTotal,
                    ...report,
                };
            }

            case 'propose_create_transaction': {
                const action: PendingAssistantAction = {
                    id: randomUUID(),
                    type: 'create_transaction',
                    title: `Lançar ${args.type === 'INCOME' ? 'Receita' : 'Despesa'}: ${args.description}`,
                    description: `R$ ${Number(args.amount).toFixed(2)} em ${args.date}${Number(args.installments) > 1 ? ` (${args.installments}x)` : ''}`,
                    payload: args,
                };
                pendingActions.push(action);
                return { queued: true, actionId: action.id, message: 'Ação preparada para confirmação do usuário.' };
            }

            case 'propose_create_card_transaction': {
                const action: PendingAssistantAction = {
                    id: randomUUID(),
                    type: 'create_card_transaction',
                    title: `Lançar no Cartão: ${args.description}`,
                    description: `R$ ${Number(args.amount).toFixed(2)} em ${args.date}${Number(args.installments) > 1 ? ` (${args.installments}x)` : ''}${args.cardName ? ` • ${args.cardName}` : ''}`,
                    payload: args,
                };
                pendingActions.push(action);
                return { queued: true, actionId: action.id, message: 'Ação preparada para confirmação do usuário.' };
            }

            case 'propose_move_card_invoices': {
                const action: PendingAssistantAction = {
                    id: randomUUID(),
                    type: 'move_card_invoices',
                    title: `Mover para fatura ${String(args.targetMonth).padStart(2, '0')}/${args.targetYear}`,
                    description: String(args.summary || `${(args.transactionIds ?? []).length} lançamento(s)`),
                    payload: args,
                };
                pendingActions.push(action);
                return { queued: true, actionId: action.id, message: 'Ação preparada para confirmação do usuário.' };
            }

            case 'propose_update_transaction_date': {
                const action: PendingAssistantAction = {
                    id: randomUUID(),
                    type: 'update_transaction_date',
                    title: `Alterar data para ${args.newDate}`,
                    description: String(args.summary || 'Atualização de data (parcelas em cascata se aplicável)'),
                    payload: args,
                };
                pendingActions.push(action);
                return { queued: true, actionId: action.id, message: 'Ação preparada para confirmação do usuário.' };
            }

            case 'propose_settle_transaction': {
                const action: PendingAssistantAction = {
                    id: randomUUID(),
                    type: 'settle_transaction',
                    title: 'Dar baixa em lançamento',
                    description: String(args.summary || args.transactionId),
                    payload: args,
                };
                pendingActions.push(action);
                return { queued: true, actionId: action.id, message: 'Ação preparada para confirmação do usuário.' };
            }

            case 'propose_adjust_card_transaction_amount': {
                const action: PendingAssistantAction = {
                    id: randomUUID(),
                    type: 'adjust_card_transaction_amount',
                    title: `Ajustar valor para R$ ${Number(args.newAmount).toFixed(2)}`,
                    description: String(args.summary || args.transactionId),
                    payload: args,
                };
                pendingActions.push(action);
                return { queued: true, actionId: action.id, message: 'Ação preparada para confirmação do usuário.' };
            }

            default:
                return { error: `Ferramenta "${name}" não reconhecida.` };
        }
    }

    private async execCreateTransaction(workspaceId: string, payload: Record<string, any>) {
        const accounts = await this.prisma.account.findMany({
            where: { workspaceId },
            orderBy: { createdAt: 'asc' },
        });
        const accFilter = String(payload.accountName || '').trim().toLowerCase();
        const account =
            (accFilter ? accounts.find((a) => a.name.toLowerCase().includes(accFilter)) : null) ??
            accounts.find((a) => a.type === 'CHECKING') ??
            accounts[0];
        if (!account) throw new BadRequestException('Nenhuma conta encontrada.');

        let categoryId: string | undefined;
        if (payload.categoryName) {
            const cat = await this.prisma.category.findFirst({
                where: {
                    workspaceId,
                    name: { contains: String(payload.categoryName).trim(), mode: 'insensitive' },
                },
            });
            categoryId = cat?.id;
        }

        const created = await this.transactions.create(workspaceId, {
            description: String(payload.description).trim(),
            amount: Number(payload.amount),
            type: payload.type === 'INCOME' ? 'INCOME' : 'EXPENSE',
            date: `${payload.date}T12:00:00.000Z`,
            accountId: account.id,
            categoryId,
            installments: Number(payload.installments) > 1 ? Number(payload.installments) : undefined,
            isFixed: Boolean(payload.isFixed),
        });
        return { ok: true, message: 'Lançamento criado com sucesso!', created };
    }

    private async execCreateCardTransaction(workspaceId: string, payload: Record<string, any>) {
        const cards = await this.prisma.creditCard.findMany({
            where: { workspaceId },
            include: { holders: true },
            orderBy: { createdAt: 'asc' },
        });
        const cardFilter = String(payload.cardName || '').trim().toLowerCase();
        const card = (cardFilter ? cards.find((c) => c.name.toLowerCase().includes(cardFilter)) : null) ?? cards[0];
        if (!card) throw new BadRequestException('Nenhum cartão encontrado.');

        const holderFilter = String(payload.holderName || '').trim().toLowerCase();
        const holder =
            (holderFilter ? card.holders.find((h) => h.name.toLowerCase().includes(holderFilter)) : null) ??
            card.holders.find((h) => h.isMain) ??
            card.holders[0];

        let categoryId: string | undefined;
        if (payload.categoryName) {
            const cat = await this.prisma.category.findFirst({
                where: {
                    workspaceId,
                    name: { contains: String(payload.categoryName).trim(), mode: 'insensitive' },
                },
            });
            categoryId = cat?.id;
        }

        const created = await this.cardTransactions.create(workspaceId, {
            description: String(payload.description).trim(),
            amount: Number(payload.amount),
            date: `${payload.date}T12:00:00.000Z`,
            creditCardId: card.id,
            cardHolderId: holder?.id,
            categoryId,
            installments: Number(payload.installments) > 1 ? Number(payload.installments) : 1,
            isFixed: Boolean(payload.isFixed),
        });
        return { ok: true, message: 'Compra lançada no cartão com sucesso!', created };
    }

    private async execMoveCardInvoices(workspaceId: string, payload: Record<string, any>) {
        const ids: string[] = Array.isArray(payload.transactionIds) ? payload.transactionIds : [];
        const targetMonth = Number(payload.targetMonth);
        const targetYear = Number(payload.targetYear);
        if (ids.length === 0 || !targetMonth || !targetYear) {
            throw new BadRequestException('Parâmetros inválidos para mover fatura.');
        }

        let updatedCount = 0;
        for (const id of ids) {
            const tx = await this.prisma.cardTransaction.findFirst({
                where: { id, workspaceId },
                include: { creditCard: true },
            });
            if (!tx) continue;
            const dueDay = tx.creditCard?.dueDay ?? 5;
            const lastDay = new Date(targetYear, targetMonth, 0).getDate();
            const newInvoiceDate = new Date(Date.UTC(targetYear, targetMonth - 1, Math.min(dueDay, lastDay), 12, 0, 0));
            await this.prisma.cardTransaction.update({
                where: { id: tx.id },
                data: { invoiceDate: newInvoiceDate },
            });
            updatedCount++;
        }

        return { ok: true, message: `${updatedCount} lançamento(s) movido(s) para ${String(targetMonth).padStart(2, '0')}/${targetYear}.` };
    }

    private async execUpdateTransactionDate(workspaceId: string, payload: Record<string, any>) {
        const id = String(payload.transactionId);
        const updated = await this.transactions.update(workspaceId, id, {
            date: `${payload.newDate}T12:00:00.000Z`,
        });
        return { ok: true, message: 'Data atualizada com sucesso!', updated };
    }

    private async execSettleTransaction(workspaceId: string, payload: Record<string, any>) {
        const id = String(payload.transactionId);
        const updated = await this.transactions.updateStatus(workspaceId, id, { status: 'PAID' });
        return { ok: true, message: 'Lançamento marcado como pago/recebido!', updated };
    }

    private async execAdjustCardAmount(workspaceId: string, payload: Record<string, any>) {
        const id = String(payload.transactionId);
        const existing = await this.prisma.cardTransaction.findFirst({ where: { id, workspaceId } });
        if (!existing) throw new NotFoundException('Lançamento de cartão não encontrado.');
        const updated = await this.prisma.cardTransaction.update({
            where: { id },
            data: { amount: Number(payload.newAmount) },
        });
        return { ok: true, message: `Valor ajustado para R$ ${Number(payload.newAmount).toFixed(2)}.`, updated };
    }

    private async extractPdfText(buffer: Buffer, password?: string): Promise<string> {
        try {
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
            const doc = await pdfjsLib.getDocument({
                data: new Uint8Array(buffer),
                password: password || undefined,
            }).promise;

            let fullText = '';
            for (let p = 1; p <= doc.numPages; p++) {
                const page = await doc.getPage(p);
                const content = await page.getTextContent();
                const lines: string[] = [];
                let currentY: number | null = null;
                let line: string[] = [];
                for (const item of content.items) {
                    const y = Math.round(item.transform[5]);
                    if (currentY !== null && Math.abs(y - currentY) > 3) {
                        lines.push(line.join(' ').trim());
                        line = [];
                    }
                    currentY = y;
                    if (item.str && item.str.trim()) line.push(item.str.trim());
                }
                if (line.length) lines.push(line.join(' ').trim());
                fullText += lines.filter(Boolean).join('\n') + '\n';
            }
            return fullText;
        } catch (err: any) {
            if (err?.name === 'PasswordException' || String(err?.message || '').includes('Password')) {
                throw new BadRequestException(
                    'O PDF está protegido por senha. Informe a senha do arquivo no campo de senha e envie novamente.',
                );
            }
            throw new BadRequestException('Não foi possível ler o arquivo PDF anexado.');
        }
    }
}
