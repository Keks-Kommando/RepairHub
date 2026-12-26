// Runtime switches the super admin sets in Admin → Einrichtung (table app_setting).
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { appSetting } from '#lib/server/db/schema.ts';
import { stripeEnabled } from '#lib/server/stripe.ts';

const PAYMENTS_OFF = 'payments_off';

type Db = Pick<typeof db, 'select'>;

/** Whether the super admin switched Stripe payments off (default: on). */
export async function paymentsSwitchedOff(tx: Db = db): Promise<boolean> {
	const [row] = await tx
		.select({ value: appSetting.value })
		.from(appSetting)
		.where(eq(appSetting.key, PAYMENTS_OFF));
	return row?.value === true;
}

/**
 * Whether customers pay through Stripe Checkout right now: Stripe is set up and not switched off.
 * When it's off, "Jetzt bezahlen" marks the order paid without any money moving (for demos).
 */
export async function paymentsActive(tx: Db = db): Promise<boolean> {
	return stripeEnabled && !(await paymentsSwitchedOff(tx));
}

export async function setPaymentsOff(off: boolean, actorId: string) {
	await db
		.insert(appSetting)
		.values({ key: PAYMENTS_OFF, value: off, updatedBy: actorId })
		.onConflictDoUpdate({
			target: appSetting.key,
			set: { value: off, updatedBy: actorId, updatedAt: new Date() }
		});
}
