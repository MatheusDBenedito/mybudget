export const CARD_INVOICE_EXTERNAL_ID_PREFIX = 'card-invoice:';

export function buildCardInvoiceExternalId(cardId: string, year: number, month: number): string {
    return `${CARD_INVOICE_EXTERNAL_ID_PREFIX}${cardId}:${year}-${String(month).padStart(2, '0')}`;
}

export function parseCardInvoiceExternalId(externalId?: string | null): {
    cardId: string;
    year: number;
    month: number;
} | null {
    if (!externalId || !externalId.startsWith(CARD_INVOICE_EXTERNAL_ID_PREFIX)) return null;
    const rest = externalId.slice(CARD_INVOICE_EXTERNAL_ID_PREFIX.length);
    const lastColon = rest.lastIndexOf(':');
    if (lastColon <= 0) return null;
    const cardId = rest.slice(0, lastColon);
    const ym = rest.slice(lastColon + 1);
    const match = /^(\d{4})-(\d{2})$/.exec(ym);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (!cardId || month < 1 || month > 12) return null;
    return { cardId, year, month };
}

export function isCardInvoiceTransaction(tx: { externalId?: string | null }): boolean {
    return Boolean(tx.externalId?.startsWith(CARD_INVOICE_EXTERNAL_ID_PREFIX));
}

export function getInvoiceDates(
    year: number,
    month: number,
    dueDay: number,
    invoiceClosingOffset: number,
): { dueDate: Date; closingDate: Date } {
    const lastDay = new Date(year, month, 0).getDate();
    const clampedDueDay = Math.min(Math.max(1, dueDay), lastDay);
    const dueDate = new Date(year, month - 1, clampedDueDay, 12, 0, 0, 0);
    const closingDate = new Date(year, month - 1, clampedDueDay - invoiceClosingOffset, 0, 0, 0, 0);
    return { dueDate, closingDate };
}

export function isInvoiceClosed(
    year: number,
    month: number,
    dueDay: number,
    invoiceClosingOffset: number,
    today: Date = new Date(),
): boolean {
    const { closingDate } = getInvoiceDates(year, month, dueDay, invoiceClosingOffset);
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0, 0);
    return todayStart.getTime() >= closingDate.getTime();
}

export type InvoiceCardTxLike = {
    amount: number;
    isFixed: boolean;
    invoiceDate: Date | string;
    ignoredInvoices?: string | null;
};

export function sumClosedInvoiceTotal(
    txs: InvoiceCardTxLike[],
    year: number,
    month: number,
): number {
    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 1);
    const ignoreKey = `${year}_${month}`;

    let total = 0;
    for (const tx of txs) {
        const invDate = new Date(tx.invoiceDate);
        if (tx.isFixed) {
            if (invDate >= endDate) continue;
            if (tx.ignoredInvoices && tx.ignoredInvoices.includes(ignoreKey)) continue;
            total += tx.amount;
        } else {
            if (invDate >= startDate && invDate < endDate) {
                total += tx.amount;
            }
        }
    }

    return Math.round(total * 100) / 100;
}

export function buildCardInvoiceDescription(cardName: string, year: number, month: number): string {
    return `Fatura ${cardName} (${String(month).padStart(2, '0')}/${year})`;
}
