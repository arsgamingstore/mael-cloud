import jwtUtils from '../utils/jwt-utils';
import constant from '../const/constant';
import KvConst from '../const/kv-const';
import permService from '../service/perm-service';

// Validasi token handshake (query atau Authorization), pastikan sesinya masih ada di KV.
export async function getWsUser(env, token) {
	if (!token) {
		return null;
	}

	const result = await jwtUtils.verifyToken({ env }, token);
	if (!result || result.gen !== constant.AUTH_GEN) {
		return null;
	}

	const { userId, token: sessionToken } = result;
	if (!userId || !sessionToken) {
		return null;
	}

	const authInfo = await env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });
	if (!authInfo?.tokens?.includes(sessionToken)) {
		return null;
	}

	return authInfo.user;
}

// Channel semua email: cuma admin atau user yang punya all-email:query yang boleh subscribe.
export async function canWatchAllEmail(env, user) {
	if (!user?.userId) {
		return false;
	}
	if (user.email && env.admin && user.email === env.admin) {
		return true;
	}
	const keys = await permService.userPermKeys({ env }, user.userId);
	return keys.includes('all-email:query');
}

// Validasi Origin, biar situs lain nggak bisa nyambung pakai token.
// Di production host harus sama; di lokal localhost / 127.0.0.1 boleh beda port (Vite + wrangler).
export function hasValidWsOrigin(request) {
	const origin = request.headers.get('Origin');
	if (!origin) {
		return true;
	}

	try {
		const originHost = new URL(origin).hostname;
		const reqHost = new URL(request.url).hostname;
		if (originHost === reqHost) {
			return true;
		}
		return isLocalHostname(originHost) && isLocalHostname(reqHost);
	} catch {
		return false;
	}
}

function isLocalHostname(host) {
	return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.local');
}
