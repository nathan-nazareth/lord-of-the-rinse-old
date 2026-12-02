import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { orders } from "./orders";

export const notificationAttempts = pgTable("notification_attempts", {
	id: uuid("id").defaultRandom().primaryKey(),
	orderId: uuid("order_id")
		.notNull()
		.unique()
		.references(() => orders.id),
	provider: text("provider").notNull(), // web3forms
	// pending, sent, failed, skipped, delivered
	status: text("status").notNull().default("pending"),
	attempts: integer("attempts").default(0).notNull(),
	lastError: text("last_error"),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});
