/**
 * The only database access modules get. The shop id is always bound as ?1, and a query that does not
 * filter on `shop_id` with ?1 is refused, so forgetting the shop filter fails loudly instead of leaking data.
 */
export class TenantDb {
  readonly shopId: string;
  readonly #db: D1Database;

  constructor(db: D1Database, shopId: string) {
    this.#db = db;
    this.shopId = shopId;
  }

  sql(query: string, ...params: unknown[]): D1PreparedStatement {
    if (!/\bshop_id\b/.test(query) || !/\?1(?!\d)/.test(query)) throw new Error("Tenant query must use shop_id with ?1");
    return this.#db.prepare(query).bind(this.shopId, ...params);
  }

  async all<Row>(query: string, ...params: unknown[]): Promise<Row[]> {
    return (await this.sql(query, ...params).all<Row>()).results;
  }

  first<Row>(query: string, ...params: unknown[]): Promise<Row | null> {
    return this.sql(query, ...params).first<Row>();
  }

  /** Runs every statement or none. */
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
    return this.#db.batch(statements);
  }
}
