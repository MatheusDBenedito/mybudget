export const PLUGGY_CONNECT_SCRIPT_URL = "https://cdn.pluggy.ai/connect/v2/pluggy-connect.js";

export interface PluggyConnectItemData {
    item?: {
        id?: string;
        connector?: {
            name?: string | null;
        } | null;
    } | null;
}

export interface PluggyConnectError {
    message?: string;
    data?: {
        item?: {
            id?: string;
        };
    };
}

export interface PluggyConnectOptions {
    connectToken: string;
    includeSandbox?: boolean;
    onSuccess?: (itemData: PluggyConnectItemData) => void;
    onError?: (error: PluggyConnectError) => void;
    onClose?: () => void;
}

export interface PluggyConnectInstance {
    init: () => Promise<void> | void;
    destroy?: () => void;
}

export interface PluggyConnectConstructor {
    new (options: PluggyConnectOptions): PluggyConnectInstance;
}

declare global {
    interface Window {
        PluggyConnect?: PluggyConnectConstructor;
    }
}

/**
 * Extracts normalized item ID and optional institution name from Pluggy Connect `onSuccess` payload.
 */
export function extractPluggyItemInfo(
    itemData: PluggyConnectItemData | null | undefined,
): { itemId: string; institutionName?: string } | null {
    const itemId = itemData?.item?.id?.trim();
    if (!itemId) return null;

    const rawName = itemData?.item?.connector?.name?.trim();
    return rawName ? { itemId, institutionName: rawName } : { itemId };
}

/**
 * Resolves Pluggy Connect widget constructor options from a server-generated token and sandbox flag.
 */
export function resolvePluggyConnectConfig(
    connectToken: string,
    sandbox?: boolean,
): { connectToken: string; includeSandbox: boolean } {
    return {
        connectToken: connectToken.trim(),
        includeSandbox: Boolean(sandbox),
    };
}

let scriptPromise: Promise<PluggyConnectConstructor> | null = null;

/**
 * Lazily loads the official Pluggy Connect v2 script in the browser and resolves `window.PluggyConnect`.
 */
export function loadPluggyConnectScript(): Promise<PluggyConnectConstructor> {
    if (typeof window === "undefined") {
        return Promise.reject(new Error("Pluggy Connect só pode ser carregado no navegador."));
    }
    if (window.PluggyConnect) {
        return Promise.resolve(window.PluggyConnect);
    }
    if (scriptPromise) {
        return scriptPromise;
    }

    scriptPromise = new Promise<PluggyConnectConstructor>((resolve, reject) => {
        const existing = document.querySelector<HTMLScriptElement>(`script[src="${PLUGGY_CONNECT_SCRIPT_URL}"]`);
        const script = existing ?? document.createElement("script");

        const handleLoad = () => {
            if (window.PluggyConnect) {
                resolve(window.PluggyConnect);
            } else {
                scriptPromise = null;
                reject(new Error("Script Pluggy Connect carregado, mas window.PluggyConnect não foi inicializado."));
            }
        };

        const handleError = () => {
            scriptPromise = null;
            reject(new Error("Falha ao carregar o script do Pluggy Connect."));
        };

        script.addEventListener("load", handleLoad, { once: true });
        script.addEventListener("error", handleError, { once: true });

        if (!existing) {
            script.src = PLUGGY_CONNECT_SCRIPT_URL;
            script.async = true;
            document.head.appendChild(script);
        }
    });

    return scriptPromise;
}
