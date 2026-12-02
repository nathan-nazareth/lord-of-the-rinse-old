import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ADMIN_URL =
	process.env.TEST_DATABASE_URL ??
	"postgresql://postgres:postgres@localhost:5432/lotr_test";

// The suite shares one database with the API integration tests, so it builds
// its own scratch database and tears it down afterwards.
const SCRATCH_DB = `lotr_migrate_check_${Date.now().toString(36)}`;

let admin: ReturnType<typeof postgres> | null = null;
let scratch: ReturnType<typeof postgres> | null = null;

async function reachable(): Promise<boolean> {
	try {
		const probe = postgres(ADMIN_URL, { max: 1, connect_timeout: 3 });
		await probe`select 1`;
		await probe.end();
		return true;
	} catch {
		return false;
	}
}

const run = await reachable();

describe.skipIf(!run)("drizzle migrations apply cleanly", () => {
	// Creating the scratch database stalls past Vitest's 10 s hook default when
	// the machine or Postgres is under load, so give it room.
	beforeAll(async () => {
		admin = postgres(ADMIN_URL, { max: 1 });
		await admin.unsafe(`create database ${SCRATCH_DB}`);
		scratch = postgres(ADMIN_URL.replace(/\/[^/]+$/, `/${SCRATCH_DB}`), {
			max: 1,
		});
	}, 120_000);

	afterAll(async () => {
		if (admin) {
			await admin.unsafe(
				`select pg_terminate_backend(pid) from pg_stat_activity where datname = '${SCRATCH_DB}'`,
			);
			await admin.unsafe(`drop database if exists ${SCRATCH_DB}`);
			await admin.end();
		}
		await scratch?.end();
	});

	it("runs every journal entry in order and leaves the expected schema", async () => {
		const db = scratch;
		if (!db) throw new Error("scratch database was not created");
		const journal = JSON.parse(
			readFileSync(
				join(import.meta.dirname, "..", "drizzle/meta/_journal.json"),
				"utf8",
			),
		) as { entries: Array<{ idx: number; tag: string }> };
		expect(journal.entries.length).toBeGreaterThanOrEqual(3);

		for (const entry of journal.entries) {
			const file = readFileSync(
				join(import.meta.dirname, "..", "drizzle", `${entry.tag}.sql`),
				"utf8",
			);
			for (const statement of file.split("--> statement-breakpoint")) {
				const trimmed = statement.trim();
				if (trimmed.length > 0) {
					await db.unsafe(trimmed);
				}
			}
		}

		const tables = await db`
      select table_name from information_schema.tables
      where table_schema = 'public'`;
		const names = tables.map((t) => t.table_name).sort();
		for (const expected of [
			"orders",
			"order_lines",
			"soap_variants",
			"stock_movements",
			"variant_attributes",
			"users",
		]) {
			expect(names).toContain(expected);
		}

		const indexes = await db`
      select indexname from pg_indexes
      where tablename in ('order_lines', 'stock_movements')`;
		const indexNames = indexes.map((i) => i.indexname);
		expect(indexNames).toContain("order_lines_order_id_index");
		expect(indexNames).toContain("stock_movements_variant_id_index");

		const unique = await db`
      select count(*)::int as n from pg_constraint
      where conname = 'variant_attributes_variant_id_attribute_id_unique'`;
		expect(unique[0].n).toBe(1);
	}, 120_000);
});
