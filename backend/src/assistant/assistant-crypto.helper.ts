import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

function deriveKey(secret: string): Buffer {
    return createHash('sha256').update(secret).digest();
}

export function encryptApiKey(plain: string, secret: string): string {
    const key = deriveKey(secret);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plain.trim(), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptApiKey(payload: string | null | undefined, secret: string): string | null {
    if (!payload) return null;
    const parts = payload.split(':');
    if (parts.length !== 3) return null;
    try {
        const [ivHex, tagHex, dataHex] = parts;
        const decipher = createDecipheriv(
            'aes-256-gcm',
            deriveKey(secret),
            Buffer.from(ivHex, 'hex'),
        );
        decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
        const decrypted = Buffer.concat([
            decipher.update(Buffer.from(dataHex, 'hex')),
            decipher.final(),
        ]);
        return decrypted.toString('utf8');
    } catch {
        return null;
    }
}

export function maskApiKey(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.length <= 10) {
        return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
    }
    return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}
