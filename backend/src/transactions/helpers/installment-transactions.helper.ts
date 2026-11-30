import { distributeInstallments } from '../../common/helpers/penny-pinching.helper';

export type InstallmentDraftInput = {
    description: string;
    amount: number;
    date: Date;
    explicitStatus?: 'PAID' | 'PENDING' | 'CANCELLED';
    installments: number;
    today?: Date;
};

export type InstallmentDraft = {
    description: string;
    amount: number;
    date: Date;
    status: 'PAID' | 'PENDING' | 'CANCELLED';
    installments: number;
    installmentNumber: number;
};

/**
 * Advances `baseDate` by `monthsToAdd` months, clamping the day to the last valid day of the target month
 * (e.g., Jan 31 + 1 month -> Feb 28/29) while preserving the time-of-day.
 */
export function addMonthsClamped(baseDate: Date, monthsToAdd: number): Date {
    if (monthsToAdd === 0) return new Date(baseDate.getTime());
    const targetYear = baseDate.getFullYear();
    const targetMonthIndex = baseDate.getMonth() + monthsToAdd;
    const normalized = new Date(targetYear, targetMonthIndex, 1);
    const lastDay = new Date(normalized.getFullYear(), normalized.getMonth() + 1, 0).getDate();
    return new Date(
        normalized.getFullYear(),
        normalized.getMonth(),
        Math.min(baseDate.getDate(), lastDay),
        baseDate.getHours(),
        baseDate.getMinutes(),
        baseDate.getSeconds(),
        baseDate.getMilliseconds(),
    );
}

/**
 * Builds the flat installment drafts for a non-fixed account transaction (e.g. 10x IPTU, 48x car financing),
 * distributing remainder pennies across the first installments and resolving each installment's
 * initial status (`PAID` if `date <= end of today`, else `PENDING`) when no explicit status is provided.
 */
export function buildTransactionInstallments(input: InstallmentDraftInput): InstallmentDraft[] {
    const count = Math.min(480, Math.max(1, Math.trunc(input.installments || 1)));
    const amounts = distributeInstallments(input.amount, count);
    const baseDescription = input.description.trim();

    const endOfToday = input.today ? new Date(input.today.getTime()) : new Date();
    endOfToday.setHours(23, 59, 59, 999);

    return amounts.map((amount, index) => {
        const parcelDate = addMonthsClamped(input.date, index);
        const status =
            input.explicitStatus ?? (parcelDate <= endOfToday ? 'PAID' : 'PENDING');

        return {
            description: count > 1 ? `${baseDescription} (${index + 1}/${count})` : baseDescription,
            amount,
            date: parcelDate,
            status,
            installments: count,
            installmentNumber: index + 1,
        };
    });
}

/**
 * Determines whether a newly created installment should immediately adjust the account balance.
 * Retroactive installments (`parcelDate < start of today`) are already settled in the user's
 * real-world balance, so they are recorded as `PAID` without deducting from the account again.
 */
export function shouldAdjustAccountBalanceForInstallment(
    parcelDate: Date,
    status: 'PAID' | 'PENDING' | 'CANCELLED',
    today = new Date(),
): boolean {
    if (status !== 'PAID') return false;
    const startOfToday = new Date(today.getTime());
    startOfToday.setHours(0, 0, 0, 0);
    return parcelDate >= startOfToday;
}

export type TransactionInstallmentSibling = {
    id: string;
    description: string;
    date: Date;
};

/**
 * Extracts the 1-based installment number from a description suffix like "(2/4)".
 */
export function extractTransactionInstallmentNumber(
    description: string,
    fallbackPosition: number,
): number {
    const match = /\((\d+)\s*\/\s*\d+\)\s*$/.exec(description.trim());
    if (!match) return fallbackPosition;
    const parsed = parseInt(match[1], 10);
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallbackPosition;
}

/**
 * Recomputes dates for all other installments in an `installmentGroupId` when one
 * installment's date changes, keeping each `(k/N)` offset relative to the edited installment.
 */
export function planTransactionInstallmentDates(params: {
    siblings: TransactionInstallmentSibling[];
    editedId: string;
    newEditedDate: Date;
}): Array<{ id: string; date: Date }> {
    const sorted = [...params.siblings].sort(
        (a, b) =>
            extractTransactionInstallmentNumber(a.description, 0) -
                extractTransactionInstallmentNumber(b.description, 0) ||
            a.date.getTime() - b.date.getTime(),
    );

    const editedIdx = sorted.findIndex((s) => s.id === params.editedId);
    if (editedIdx === -1) return [];

    const editedNumber = extractTransactionInstallmentNumber(
        sorted[editedIdx].description,
        editedIdx + 1,
    );

    return sorted
        .map((sib, idx) => ({
            sib,
            num: extractTransactionInstallmentNumber(sib.description, idx + 1),
        }))
        .filter(({ sib }) => sib.id !== params.editedId)
        .map(({ sib, num }) => ({
            id: sib.id,
            date: addMonthsClamped(params.newEditedDate, num - editedNumber),
        }));
}

