import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import { Product } from "../../types/product.aggregate";
import { CatalogId, ProductId, WorkspaceId } from "../../types/product-identity.value-object";
import { catalogProducts } from "./schema";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ProductPersistenceMapper, parsePersistedSpecificationNumber } from "./product-persistence.mapper";
import { PRODUCT_READ_TRANSACTION_CONFIG } from "./postgresql-product.repository";

describe("ProductPersistenceMapper specification numbers", () => {
  it("accepts exactly the representation emitted by String(number)", () => {
    for (const value of [0, -0, 0.5, -42.25, 1e21, NaN, Infinity, -Infinity]) {
      const persisted = String(value);
      assert.ok(Object.is(parsePersistedSpecificationNumber(persisted), Number(persisted)));
    }
  });

  it("rejects non-canonical persisted number spellings", () => {
    for (const persisted of ["01", ".5", "1.", "1e+3", "1E21", "+1", "-0", "infinity", " NaN "]) {
      assert.throws(() => parsePersistedSpecificationNumber(persisted), /non-canonical representation/);
    }
  });
});

describe("PostgreSQL Product read transaction", () => {
  it("declares one read-only repeatable-read snapshot for Aggregate reconstruction", () => {
    assert.deepEqual(PRODUCT_READ_TRANSACTION_CONFIG, {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
  });
});


describe("Product full-snapshot SQL updates", () => {
  it("clears absent nullable state instead of omitting it from Drizzle UPDATE", () => {
    const product = Product.rehydrate({ workspaceId: WorkspaceId.create("workspace-clear"), productId: ProductId.create("product-clear"), catalogId: CatalogId.create("catalog-clear"), lifecycleState: "Published", revision: 5, createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-02") });
    const row = ProductPersistenceMapper.toRows(product).product;
    assert.equal(row.archiveReason, null);
    assert.equal(row.categoryId, null);
    assert.equal(row.productTypeId, null);
    assert.equal(row.productName, null);
    assert.equal(row.productCode, null);
    assert.equal(row.productModelId, null);
    assert.equal(row.brandId, null);
    assert.equal(row.wholesalePriceMinor, null);
    assert.equal(row.retailPriceMinor, null);
    assert.equal(Object.values(row).some((value) => value === undefined), false);
    const sql = drizzle({} as Pool).update(catalogProducts).set(row).toSQL();
    assert.match(sql.sql, /"archive_reason" = \$[0-9]+/);
    assert.match(sql.sql, /"retail_price_minor" = \$[0-9]+/);
    assert.ok(sql.params.includes(null));
  });

  it("keeps valid zero prices and false flags in the full snapshot", () => {
    const product = Product.rehydrate({ workspaceId: WorkspaceId.create("workspace-zero"), productId: ProductId.create("product-zero"), catalogId: CatalogId.create("catalog-zero"), lifecycleState: "Published", revision: 1, createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-02"), commercialDetails: { productName: "Zero price", isHighlighted: false, pricing: { retailPrice: { amountMinor: 0, currency: "USD" }, wholesalePrice: { amountMinor: 0, currency: "USD" } } }, specificationValues: [{ specificationFieldId: "boolean-spec", value: false }] });
    const rows = ProductPersistenceMapper.toRows(product);
    assert.equal(rows.product.retailPriceMinor, 0);
    assert.equal(rows.product.wholesalePriceMinor, 0);
    assert.equal(rows.product.isHighlighted, false);
    assert.equal(rows.specificationValues[0]?.booleanValue, false);
    assert.equal(rows.specificationValues[0]?.textValue, null);
  });
});
