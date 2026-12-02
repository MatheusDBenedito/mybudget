import {
    buildCardInvoiceDescription,
    buildCardInvoiceExternalId,
    getInvoiceDates,
    isInvoiceClosed,
    parseCardInvoiceExternalId,
    sumClosedInvoiceTotal,
} from './closed-invoice.helper';

describe('closed-invoice.helper', () => {
    it('builds and parses deterministic externalId for card invoices', () => {
        const externalId = buildCardInvoiceExternalId('card-123', 2026, 12);
        expect(externalId).toBe('card-invoice:card-123:2026-12');
        expect(parseCardInvoiceExternalId(externalId)).toEqual({
            cardId: 'card-123',
            year: 2026,
            month: 12,
        });
        expect(parseCardInvoiceExternalId('other:123')).toBeNull();
    });

    it('detects closing date across month boundary (dueDay=5, offset=7 -> closes Nov 28 for Dec)', () => {
        const { dueDate, closingDate } = getInvoiceDates(2026, 12, 5, 7);
        expect(dueDate.getFullYear()).toBe(2026);
        expect(dueDate.getMonth()).toBe(11);
        expect(dueDate.getDate()).toBe(5);
        expect(closingDate.getFullYear()).toBe(2026);
        expect(closingDate.getMonth()).toBe(10);
        expect(closingDate.getDate()).toBe(28);

        expect(isInvoiceClosed(2026, 12, 5, 7, new Date(2026, 10, 27, 23, 59))).toBe(false);
        expect(isInvoiceClosed(2026, 12, 5, 7, new Date(2026, 10, 28, 0, 0))).toBe(true);
        expect(isInvoiceClosed(2026, 12, 5, 7, new Date(2026, 11, 2, 9, 30))).toBe(true);
    });

    it('sums regular, fixed and ignored card transactions accurately', () => {
        const total = sumClosedInvoiceTotal(
            [
                { amount: 120.5, isFixed: false, invoiceDate: '2026-12-05T12:00:00.000Z' },
                { amount: -20.0, isFixed: false, invoiceDate: '2026-12-05T12:00:00.000Z' },
                { amount: 50.0, isFixed: true, invoiceDate: '2026-10-05T12:00:00.000Z', ignoredInvoices: null },
                { amount: 99.0, isFixed: true, invoiceDate: '2026-10-05T12:00:00.000Z', ignoredInvoices: '2026_12' },
                { amount: 300.0, isFixed: false, invoiceDate: '2027-01-05T12:00:00.000Z' },
            ],
            2026,
            12,
        );

        expect(total).toBe(150.5);
        expect(buildCardInvoiceDescription('Nubank', 2026, 12)).toBe('Fatura Nubank (12/2026)');
    });
});
