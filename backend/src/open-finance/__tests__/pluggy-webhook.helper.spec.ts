import { resolvePluggyWebhookAction } from '../helpers/pluggy-webhook.helper';

describe('pluggy-webhook.helper', () => {
    it('triggers SYNC on item/created, item/updated, transactions/created and transactions/updated', () => {
        for (const event of ['item/created', 'item/updated', 'transactions/created', 'transactions/updated']) {
            expect(resolvePluggyWebhookAction({ event, itemId: '  item-1  ', eventId: 'evt-1' })).toEqual({
                kind: 'SYNC',
                itemId: 'item-1',
            });
        }
    });

    it('falls back to payload.id when itemId is omitted', () => {
        expect(resolvePluggyWebhookAction({ event: 'item/created', id: 'item-from-id' })).toEqual({
            kind: 'SYNC',
            itemId: 'item-from-id',
        });
    });

    it('maps item/error with login code to LOGIN_ERROR and generic item/error to ERROR', () => {
        expect(
            resolvePluggyWebhookAction({
                event: 'item/error',
                itemId: 'item-2',
                error: { code: 'INVALID_CREDENTIALS', message: 'Senha expirada' },
            }),
        ).toEqual({
            kind: 'UPDATE_STATUS',
            itemId: 'item-2',
            status: 'LOGIN_ERROR',
            errorSummary: 'INVALID_CREDENTIALS: Senha expirada',
        });

        expect(
            resolvePluggyWebhookAction({
                event: 'item/error',
                itemId: 'item-3',
                error: { code: 'SITE_NOT_AVAILABLE', providerMessage: 'Banco indisponível' },
            }),
        ).toEqual({
            kind: 'UPDATE_STATUS',
            itemId: 'item-3',
            status: 'ERROR',
            errorSummary: 'SITE_NOT_AVAILABLE: Banco indisponível',
        });
    });

    it('maps login_error, waiting_user_input, and deleted events properly', () => {
        expect(resolvePluggyWebhookAction({ event: 'item/login_error', itemId: 'i1' })).toEqual({
            kind: 'UPDATE_STATUS',
            itemId: 'i1',
            status: 'LOGIN_ERROR',
        });
        expect(resolvePluggyWebhookAction({ event: 'item/waiting_user_input', itemId: 'i2' })).toEqual({
            kind: 'UPDATE_STATUS',
            itemId: 'i2',
            status: 'WAITING_USER_INPUT',
        });
        expect(resolvePluggyWebhookAction({ event: 'item/deleted', itemId: 'i3' })).toEqual({
            kind: 'UPDATE_STATUS',
            itemId: 'i3',
            status: 'DELETED',
        });
    });

    it('ignores payloads missing itemId or unhandled events', () => {
        expect(resolvePluggyWebhookAction({ event: 'item/created' })).toEqual({
            kind: 'IGNORE',
            reason: 'missing_item_id',
        });
        expect(resolvePluggyWebhookAction({ event: 'connector/status_updated', itemId: 'i4' })).toEqual({
            kind: 'IGNORE',
            reason: 'unhandled_event',
        });
    });
});
