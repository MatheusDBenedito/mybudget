export interface ParsedPdfInvoiceItem {
    dateStr: string;
    description: string;
    amount: number;
    holderHint?: string;
}

export interface DbCardTransactionForReconcile {
    id: string;
    description: string;
    amount: number;
    date: string;
    invoiceDate: string;
    isFixed: boolean;
    ignoredInvoices?: string | null;
    installmentGroupId?: string | null;
    holderName?: string | null;
}

export interface InvoiceReconciliationReport {
    pdfTotal: number;
    pdfItemCount: number;
    dbTotal: number;
    dbItemCount: number;
    matchedCount: number;
    inDbNotInPdf: DbCardTransactionForReconcile[];
    inPdfNotInDb: ParsedPdfInvoiceItem[];
    centDiffCandidates: Array<{
        dbItem: DbCardTransactionForReconcile;
        pdfItem: ParsedPdfInvoiceItem;
        diff: number;
    }>;
}

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/**
 * Extracts purchase lines from Brazilian credit card PDF text (e.g., C6, Nubank, Itaú, Bradesco).
 * Ignores bill payments (`Pag Fatura Boleto`) and fee-reversal pairs when clearly labeled.
 */
export function parseBankInvoiceText(text: string): {
    declaredTotal: number | null;
    items: ParsedPdfInvoiceItem[];
} {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

    let declaredTotal: number | null = null;
    for (const line of lines) {
        const m = /(?:Valor da fatura|Total a pagar|Total da fatura)\s*:?\s*R?\$?\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i.exec(line);
        if (m) {
            declaredTotal = Number(m[1].replace(/\./g, '').replace(',', '.'));
            break;
        }
    }

    let currentHolder: string | undefined;
    const items: ParsedPdfInvoiceItem[] = [];
    // Matches "12 nov ESTABELECIMENTO 123,45" or "12/11 ESTABELECIMENTO 123,45"
    const lineRe = /^(\d{2}(?:\/\d{2}(?:\/\d{2,4})?|\s+(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)))\s+(.+?)\s+(-?\d{1,3}(?:\.\d{3})*,\d{2})$/i;

    for (const line of lines) {
        if (/Final\s+\d{4}\s*-\s*([A-ZÀ-Ú\s]+)/i.test(line)) {
            const hm = /Final\s+\d{4}\s*-\s*([A-ZÀ-Ú]+(?:\s+[A-ZÀ-Ú]+)?)/i.exec(line);
            if (hm) currentHolder = hm[1].trim();
            continue;
        }

        const m = lineRe.exec(line);
        if (!m) continue;

        const [, dateStr, description, valStr] = m;
        const amount = Number(valStr.replace(/\./g, '').replace(',', '.'));
        if (!Number.isFinite(amount) || amount <= 0) continue;

        if (/Pag\s*Fatura|Pagamento\s+(?:em\s+)?Fatura|Estorno\s+Tarifa|Anuidade\s+Diferenciada/i.test(description)) {
            continue;
        }

        items.push({
            dateStr: dateStr.trim(),
            description: description.trim(),
            amount,
            holderHint: currentHolder,
        });
    }

    return { declaredTotal, items };
}

/**
 * Reconciles parsed PDF invoice items against DB CardTransactions for the same invoice month.
 */
export function reconcileInvoiceWithDb(
    pdfItems: ParsedPdfInvoiceItem[],
    dbTransactions: DbCardTransactionForReconcile[],
): InvoiceReconciliationReport {
    const usedDb = new Set<number>();
    const unmatchedPdf: ParsedPdfInvoiceItem[] = [];

    for (const p of pdfItems) {
        let idx = dbTransactions.findIndex(
            (d, i) =>
                !usedDb.has(i) &&
                Math.abs(d.amount - p.amount) < 0.005 &&
                Boolean(p.holderHint && d.holderName && p.holderHint.toLowerCase().includes(d.holderName.toLowerCase())),
        );
        if (idx === -1) {
            idx = dbTransactions.findIndex(
                (d, i) => !usedDb.has(i) && Math.abs(d.amount - p.amount) < 0.005,
            );
        }
        if (idx !== -1) {
            usedDb.add(idx);
        } else {
            unmatchedPdf.push(p);
        }
    }

    const unmatchedDb = dbTransactions.filter((_, i) => !usedDb.has(i));

    // Detect near-matches within R$ 0.10 (common 1st-installment rounding differences)
    const centDiffCandidates: InvoiceReconciliationReport['centDiffCandidates'] = [];
    const usedUnmatchedDb = new Set<string>();
    const usedUnmatchedPdf = new Set<number>();

    unmatchedPdf.forEach((p, pIdx) => {
        const matchIdx = unmatchedDb.findIndex(
            (d) => !usedUnmatchedDb.has(d.id) && Math.abs(p.amount - d.amount) > 0.004 && Math.abs(p.amount - d.amount) <= 0.1,
        );
        if (matchIdx !== -1) {
            const dbItem = unmatchedDb[matchIdx];
            usedUnmatchedDb.add(dbItem.id);
            usedUnmatchedPdf.add(pIdx);
            centDiffCandidates.push({
                dbItem,
                pdfItem: p,
                diff: round2(p.amount - dbItem.amount),
            });
        }
    });

    const finalDbNotInPdf = unmatchedDb.filter((d) => !usedUnmatchedDb.has(d.id));
    const finalPdfNotInDb = unmatchedPdf.filter((_, idx) => !usedUnmatchedPdf.has(idx));

    return {
        pdfTotal: round2(pdfItems.reduce((s, i) => s + i.amount, 0)),
        pdfItemCount: pdfItems.length,
        dbTotal: round2(dbTransactions.reduce((s, i) => s + i.amount, 0)),
        dbItemCount: dbTransactions.length,
        matchedCount: usedDb.size + centDiffCandidates.length,
        inDbNotInPdf: finalDbNotInPdf,
        inPdfNotInDb: finalPdfNotInDb,
        centDiffCandidates,
    };
}
