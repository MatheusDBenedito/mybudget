import { parseBankInvoiceText, reconcileInvoiceWithDb } from '../assistant-invoice.helper';

describe('assistant-invoice.helper', () => {
    it('parses C6 invoice PDF text ignoring bill payment and fee/reversal lines', () => {
        const sample = `
Valor da fatura: R$ 150,00
C6 Carbon Final 7972 - MATHEUS D BENEDITO Subtotal deste cartão R$ 150,00
05 nov Pag Fatura Boleto 8.586,32
24 nov Estorno Tarifa - Estorno 98,00
24 nov Anuidade Diferenciada - Parcela 2/12 98,00
17 nov EC *TERABYTESHOP - Parcela 1/3 31,68
20 nov POSTO CAMPEIRO 118,32
        `;

        const parsed = parseBankInvoiceText(sample);
        expect(parsed.declaredTotal).toBe(150);
        expect(parsed.items).toHaveLength(2);
        expect(parsed.items[0]).toMatchObject({
            dateStr: '17 nov',
            description: 'EC *TERABYTESHOP - Parcela 1/3',
            amount: 31.68,
            holderHint: 'MATHEUS D',
        });
        expect(parsed.items[1].amount).toBe(118.32);
    });

    it('reconciles PDF items against DB transactions detecting missing items and cent diffs', () => {
        const pdfItems = [
            { dateStr: '17 nov', description: 'TERABYTESHOP 1/3', amount: 31.68 },
            { dateStr: '20 nov', description: 'POSTO CAMPEIRO', amount: 118.32 },
            { dateStr: '22 nov', description: 'PADARIA NOVA', amount: 25.00 },
        ];
        const dbItems = [
            {
                id: 'db-1',
                description: 'Cooler (1/3)',
                amount: 31.67,
                date: '2026-11-17',
                invoiceDate: '2026-12-05',
                isFixed: false,
            },
            {
                id: 'db-2',
                description: 'Gasolina',
                amount: 118.32,
                date: '2026-11-20',
                invoiceDate: '2026-12-05',
                isFixed: false,
            },
            {
                id: 'db-3',
                description: 'Mercado',
                amount: 20.93,
                date: '2026-11-27',
                invoiceDate: '2026-12-05',
                isFixed: false,
            },
        ];

        const report = reconcileInvoiceWithDb(pdfItems, dbItems);
        expect(report.matchedCount).toBe(2);
        expect(report.centDiffCandidates).toHaveLength(1);
        expect(report.centDiffCandidates[0].diff).toBe(0.01);
        expect(report.inDbNotInPdf.map((i) => i.id)).toEqual(['db-3']);
        expect(report.inPdfNotInDb.map((i) => i.description)).toEqual(['PADARIA NOVA']);
    });
});
