import { decryptApiKey, encryptApiKey, maskApiKey } from '../assistant-crypto.helper';

describe('assistant-crypto.helper', () => {
    const secret = 'myfinance-super-secret-jwt-key-32-chars-min';

    it('encrypts and decrypts API keys round-trip using AES-256-GCM', () => {
        const original = 'AIzaSyTestKeyExample1234567890';
        const encrypted = encryptApiKey(original, secret);

        expect(encrypted).not.toContain(original);
        expect(encrypted.split(':')).toHaveLength(3);
        expect(decryptApiKey(encrypted, secret)).toBe(original);
        expect(decryptApiKey(encrypted, 'wrong-secret')).toBeNull();
    });

    it('masks API keys without exposing middle characters', () => {
        expect(maskApiKey('AIzaSyTestKeyExample1234567890')).toBe('AIzaSy••••7890');
        expect(maskApiKey('short')).toBe('sh••••rt');
        expect(maskApiKey('')).toBeNull();
        expect(maskApiKey(null)).toBeNull();
    });
});
