export interface PluggyWebhookPayload {
    event?: string;
    eventId?: string;
    itemId?: string;
    id?: string;
    error?: {
        code?: string;
        message?: string;
        providerMessage?: string;
    } | null;
}

export type PluggyWebhookAction =
    | { kind: 'SYNC'; itemId: string }
    | { kind: 'UPDATE_STATUS'; itemId: string; status: string; errorSummary?: string }
    | { kind: 'IGNORE'; reason: string };

const SYNC_EVENTS = new Set([
    'item/created',
    'item/updated',
    'transactions/created',
    'transactions/updated',
]);

function formatErrorSummary(error?: PluggyWebhookPayload['error']): string | undefined {
    if (!error) return undefined;
    const summary = [error.code, error.message ?? error.providerMessage].filter(Boolean).join(': ').trim();
    return summary || undefined;
}

/**
 * Maps a Pluggy webhook event payload to the corresponding local Open Finance action.
 */
export function resolvePluggyWebhookAction(payload?: PluggyWebhookPayload | null): PluggyWebhookAction {
    const itemId = (payload?.itemId ?? payload?.id ?? '').trim();
    if (!itemId) {
        return { kind: 'IGNORE', reason: 'missing_item_id' };
    }

    const event = payload?.event?.trim();
    if (!event) {
        return { kind: 'IGNORE', reason: 'unhandled_event' };
    }

    if (SYNC_EVENTS.has(event)) {
        return { kind: 'SYNC', itemId };
    }

    const errorSummary = formatErrorSummary(payload?.error);

    if (event === 'item/login_error') {
        return {
            kind: 'UPDATE_STATUS',
            itemId,
            status: 'LOGIN_ERROR',
            ...(errorSummary ? { errorSummary } : {}),
        };
    }

    if (event === 'item/error') {
        const isLoginError = Boolean(payload?.error?.code && /LOGIN|INVALID_CREDENTIALS/i.test(payload.error.code));
        return {
            kind: 'UPDATE_STATUS',
            itemId,
            status: isLoginError ? 'LOGIN_ERROR' : 'ERROR',
            ...(errorSummary ? { errorSummary } : {}),
        };
    }

    if (event === 'item/waiting_user_input') {
        return { kind: 'UPDATE_STATUS', itemId, status: 'WAITING_USER_INPUT' };
    }

    if (event === 'item/deleted') {
        return { kind: 'UPDATE_STATUS', itemId, status: 'DELETED' };
    }

    return { kind: 'IGNORE', reason: 'unhandled_event' };
}
