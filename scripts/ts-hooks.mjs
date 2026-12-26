// Lets plain Node run the app's TypeScript modules for scripts (`node --import ./scripts/ts-hooks.mjs`):
// Node strips the types itself, this only resolves the extensionless relative imports
// (`./auth.schema`) that Vite allows.
import { registerHooks } from 'node:module';

registerHooks({
	resolve(specifier, context, next) {
		try {
			return next(specifier, context);
		} catch (e) {
			if (!specifier.startsWith('.') || /\.[cm]?[jt]s$/.test(specifier)) throw e;
			return next(`${specifier}.ts`, context);
		}
	}
});
