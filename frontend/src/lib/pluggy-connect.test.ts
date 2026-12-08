import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { extractPluggyItemInfo, resolvePluggyConnectConfig } from "./pluggy-connect.ts";

describe("pluggy-connect helpers", () => {
    test("extractPluggyItemInfo extracts itemId and trimmed institution name", () => {
        const parsed = extractPluggyItemInfo({
            item: {
                id: "  item-123-abc  ",
                connector: { name: "  Mercado Pago  " },
            },
        });

        assert.deepEqual(parsed, {
            itemId: "item-123-abc",
            institutionName: "Mercado Pago",
        });
    });

    test("extractPluggyItemInfo handles missing connector name and invalid payloads", () => {
        assert.deepEqual(extractPluggyItemInfo({ item: { id: "item-456", connector: null } }), {
            itemId: "item-456",
        });
        assert.equal(extractPluggyItemInfo(null), null);
        assert.equal(extractPluggyItemInfo({ item: {} }), null);
        assert.equal(extractPluggyItemInfo({ item: { id: "   " } }), null);
    });

    test("resolvePluggyConnectConfig sets includeSandbox strictly from sandbox flag", () => {
        assert.deepEqual(resolvePluggyConnectConfig("  tok-abc  ", true), {
            connectToken: "tok-abc",
            includeSandbox: true,
        });
        assert.deepEqual(resolvePluggyConnectConfig("tok-prod", false), {
            connectToken: "tok-prod",
            includeSandbox: false,
        });
        assert.deepEqual(resolvePluggyConnectConfig("tok-default"), {
            connectToken: "tok-default",
            includeSandbox: false,
        });
    });
});
