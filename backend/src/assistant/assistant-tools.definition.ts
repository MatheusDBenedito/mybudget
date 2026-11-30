import type { LlmToolDefinition } from './assistant-llm.client';

export type PendingAssistantActionType =
    | 'create_transaction'
    | 'create_card_transaction'
    | 'move_card_invoices'
    | 'update_transaction_date'
    | 'settle_transaction'
    | 'adjust_card_transaction_amount';

export interface PendingAssistantAction {
    id: string;
    type: PendingAssistantActionType;
    title: string;
    description: string;
    payload: Record<string, any>;
}

export const HULK_TOOLS: LlmToolDefinition[] = [
    {
        name: 'get_accounts',
        description: 'Lista todas as contas bancárias do workspace com saldo livre, cofrinhos e saldo total líquido.',
        parameters: {
            type: 'object',
            properties: {},
        },
    },
    {
        name: 'get_cash_flow',
        description: 'Consulta o fluxo de caixa (receitas, despesas, faturas, saldo do mês e saldo projetado) a partir de um mês/ano.',
        parameters: {
            type: 'object',
            properties: {
                month: { type: 'number', description: 'Mês inicial (1 a 12). Padrão: mês atual.' },
                year: { type: 'number', description: 'Ano inicial (ex: 2026). Padrão: ano atual.' },
                monthsCount: { type: 'number', description: 'Quantidade de meses (1 a 12). Padrão: 3.' },
            },
        },
    },
    {
        name: 'get_transactions',
        description: 'Lista lançamentos de conta (receitas e despesas) de um mês/ano, com filtro opcional por texto.',
        parameters: {
            type: 'object',
            properties: {
                month: { type: 'number', description: 'Mês (1 a 12).' },
                year: { type: 'number', description: 'Ano (ex: 2026).' },
                search: { type: 'string', description: 'Filtro opcional na descrição.' },
            },
            required: ['month', 'year'],
        },
    },
    {
        name: 'get_card_invoice',
        description: 'Lista os cartões de crédito e as compras lançadas na fatura de um determinado mês/ano.',
        parameters: {
            type: 'object',
            properties: {
                month: { type: 'number', description: 'Mês da fatura (1 a 12).' },
                year: { type: 'number', description: 'Ano da fatura (ex: 2026).' },
                cardName: { type: 'string', description: 'Nome parcial do cartão (opcional, ex: C6, Nubank).' },
            },
            required: ['month', 'year'],
        },
    },
    {
        name: 'get_investments_and_goals',
        description: 'Consulta investimentos da carteira (valor bruto, IR, líquido) e metas de 10 anos salvas.',
        parameters: {
            type: 'object',
            properties: {},
        },
    },
    {
        name: 'get_financings',
        description: 'Consulta financiamentos imobiliários (prazo total, parcelas pagas, meses restantes e saldo devedor).',
        parameters: {
            type: 'object',
            properties: {},
        },
    },
    {
        name: 'reconcile_uploaded_invoice',
        description: 'Cruza os itens da fatura PDF anexada na mensagem atual com os lançamentos do cartão no banco de dados.',
        parameters: {
            type: 'object',
            properties: {
                month: { type: 'number', description: 'Mês da fatura (1 a 12).' },
                year: { type: 'number', description: 'Ano da fatura (ex: 2026).' },
                cardName: { type: 'string', description: 'Nome parcial do cartão (ex: C6, Nubank, Bradesco).' },
            },
            required: ['month', 'year'],
        },
    },
    {
        name: 'propose_create_transaction',
        description: 'Propõe (sem gravar ainda) criar um lançamento em conta (receita ou despesa). O usuário confirmará no card.',
        parameters: {
            type: 'object',
            properties: {
                description: { type: 'string', description: 'Descrição do lançamento.' },
                amount: { type: 'number', description: 'Valor total em reais.' },
                type: { type: 'string', description: 'INCOME ou EXPENSE.' },
                date: { type: 'string', description: 'Data YYYY-MM-DD.' },
                accountName: { type: 'string', description: 'Nome da conta (opcional; usa a principal se omitido).' },
                categoryName: { type: 'string', description: 'Nome da categoria (opcional).' },
                installments: { type: 'number', description: 'Qtd de parcelas (padrão 1).' },
                isFixed: { type: 'boolean', description: 'Se é conta fixa mensal.' },
            },
            required: ['description', 'amount', 'type', 'date'],
        },
    },
    {
        name: 'propose_create_card_transaction',
        description: 'Propõe (sem gravar ainda) lançar uma compra no cartão de crédito. O usuário confirmará no card.',
        parameters: {
            type: 'object',
            properties: {
                description: { type: 'string', description: 'Descrição da compra.' },
                amount: { type: 'number', description: 'Valor total em reais.' },
                date: { type: 'string', description: 'Data da compra YYYY-MM-DD.' },
                cardName: { type: 'string', description: 'Nome do cartão (ex: C6 Carbon, Nubank).' },
                holderName: { type: 'string', description: 'Nome do portador (ex: Matheus, Letícia).' },
                categoryName: { type: 'string', description: 'Nome da categoria (opcional).' },
                installments: { type: 'number', description: 'Número de parcelas (padrão 1).' },
                isFixed: { type: 'boolean', description: 'Se é assinatura/conta fixa no cartão.' },
            },
            required: ['description', 'amount', 'date'],
        },
    },
    {
        name: 'propose_move_card_invoices',
        description: 'Propõe (sem gravar ainda) mover uma ou mais compras do cartão para outra fatura mantendo a data original da compra (ajusta invoiceDate).',
        parameters: {
            type: 'object',
            properties: {
                transactionIds: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Lista de IDs de CardTransaction a mover.',
                },
                targetMonth: { type: 'number', description: 'Mês da fatura destino (1 a 12).' },
                targetYear: { type: 'number', description: 'Ano da fatura destino (ex: 2027).' },
                summary: { type: 'string', description: 'Resumo legível dos itens movidos.' },
            },
            required: ['transactionIds', 'targetMonth', 'targetYear', 'summary'],
        },
    },
    {
        name: 'propose_update_transaction_date',
        description: 'Propõe (sem gravar ainda) alterar a data de um lançamento em conta (se tiver parcelas, recalcula as demais em cascata).',
        parameters: {
            type: 'object',
            properties: {
                transactionId: { type: 'string', description: 'ID do lançamento em conta.' },
                newDate: { type: 'string', description: 'Nova data YYYY-MM-DD.' },
                summary: { type: 'string', description: 'Descrição legível da alteração.' },
            },
            required: ['transactionId', 'newDate', 'summary'],
        },
    },
    {
        name: 'propose_settle_transaction',
        description: 'Propõe (sem gravar ainda) marcar um lançamento pendente em conta como PAGO/RECEBIDO (PAID).',
        parameters: {
            type: 'object',
            properties: {
                transactionId: { type: 'string', description: 'ID do lançamento em conta.' },
                summary: { type: 'string', description: 'Resumo do lançamento a quitar.' },
            },
            required: ['transactionId', 'summary'],
        },
    },
    {
        name: 'propose_adjust_card_transaction_amount',
        description: 'Propõe (sem gravar ainda) ajustar o valor de uma compra no cartão (ex: diferença de centavos na 1ª parcela).',
        parameters: {
            type: 'object',
            properties: {
                transactionId: { type: 'string', description: 'ID do CardTransaction.' },
                newAmount: { type: 'number', description: 'Novo valor em reais.' },
                summary: { type: 'string', description: 'Resumo do ajuste.' },
            },
            required: ['transactionId', 'newAmount', 'summary'],
        },
    },
];
