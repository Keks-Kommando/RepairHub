import { relations } from 'drizzle-orm';
import { pgTable, text, timestamp, boolean, jsonb, index } from 'drizzle-orm/pg-core';

export const user = pgTable('user', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	email: text('email').notNull().unique(),
	emailVerified: boolean('email_verified').default(false).notNull(),
	image: text('image'),
	createdAt: timestamp('created_at').defaultNow().notNull(),
	updatedAt: timestamp('updated_at')
		.defaultNow()
		.$onUpdate(() => /* @__PURE__ */ new Date())
		.notNull(),
	bio: text('bio'),
	plz: text('plz'),
	city: text('city'),
	notificationPrefs: jsonb('notification_prefs'),
	isAdmin: boolean('is_admin').default(false).notNull(),
	bannedAt: timestamp('banned_at'),
	// Mirrors SUPER_ADMIN_EMAIL (synced on every request in hooks.server.ts); never set from the UI.
	isSuperAdmin: boolean('is_super_admin').default(false).notNull(),
	// Set when the super admin gives the user a temporary password; cleared once they chose a new one.
	mustChangePassword: boolean('must_change_password').default(false).notNull(),
	// Generated test account (admin test data). Looks like a normal user to everyone else.
	isTest: boolean('is_test').default(false).notNull(),
	// Anonymised by the super admin: name and email are scrubbed, login is gone, shared data stays.
	deletedAt: timestamp('deleted_at'),
	// #10: signed up while emails could be sent, so the email has to be confirmed before posting,
	// quoting or messaging. Everyone else (older accounts, sign-ups without email) counts as
	// confirmed.
	verificationRequired: boolean('verification_required').default(false).notNull()
});

export const session = pgTable(
	'session',
	{
		id: text('id').primaryKey(),
		expiresAt: timestamp('expires_at').notNull(),
		token: text('token').notNull().unique(),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
		ipAddress: text('ip_address'),
		userAgent: text('user_agent'),
		// The super admin acting as this user ("Anmelden als …").
		impersonatedBy: text('impersonated_by'),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' })
	},
	(table) => [index('session_userId_idx').on(table.userId)]
);

export const account = pgTable(
	'account',
	{
		id: text('id').primaryKey(),
		accountId: text('account_id').notNull(),
		providerId: text('provider_id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		accessToken: text('access_token'),
		refreshToken: text('refresh_token'),
		idToken: text('id_token'),
		accessTokenExpiresAt: timestamp('access_token_expires_at'),
		refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
		scope: text('scope'),
		password: text('password'),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull()
	},
	(table) => [index('account_userId_idx').on(table.userId)]
);

export const verification = pgTable(
	'verification',
	{
		id: text('id').primaryKey(),
		identifier: text('identifier').notNull(),
		value: text('value').notNull(),
		expiresAt: timestamp('expires_at').notNull(),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.defaultNow()
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull()
	},
	(table) => [index('verification_identifier_idx').on(table.identifier)]
);

export const userRelations = relations(user, ({ many }) => ({
	sessions: many(session),
	accounts: many(account)
}));

export const sessionRelations = relations(session, ({ one }) => ({
	user: one(user, {
		fields: [session.userId],
		references: [user.id]
	})
}));

export const accountRelations = relations(account, ({ one }) => ({
	user: one(user, {
		fields: [account.userId],
		references: [user.id]
	})
}));
