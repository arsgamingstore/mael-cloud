import { canWatchAllEmail, getWsUser, hasValidWsOrigin } from './auth';
import { ALL_EMAIL_HUB } from './notify';
import constant from '../const/constant';

// Kalau auth gagal, pakai WebSocket close code 4401 biar frontend bisa berhenti reconnect (browser nggak bisa baca HTTP 401 di fase handshake).
const CLOSE_UNAUTHORIZED = 4401;

// Entry point Worker: selesaikan Upgrade dulu, baru cek Origin / status login / izin semua email.
// Kalau gagal, kirim pesan error lalu tutup dengan 4401; kalau sukses, arahkan ke Durable Object yang sesuai.
// scope=inbox (default) → hub milik user sendiri; scope=all-email → hub barengan semua email.
export async function handleWsUpgrade(request, env) {
	if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
		return new Response('Expected WebSocket upgrade', { status: 426 });
	}

	if (!env.ws) {
		return new Response('WebSocket unavailable', { status: 503 });
	}

	const url = new URL(request.url);
	const token = url.searchParams.get('token') || request.headers.get(constant.TOKEN_HEADER);
	const user = await getWsUser(env, token);
	const scope = url.searchParams.get('scope') || 'inbox';

	// Origin nggak valid, belum login, atau nggak punya izin semua email, semua dianggap 401 dan ditutup pakai 4401.
	if (!hasValidWsOrigin(request) || !user?.userId) {
		return rejectUnauthorized();
	}
	if (scope === 'all-email' && !await canWatchAllEmail(env, user)) {
		return rejectUnauthorized();
	}

	const hubName = scope === 'all-email' ? ALL_EMAIL_HUB : String(user.userId);
	const stub = env.ws.getByName(hubName);
	return stub.fetch(new Request('https://mail-ws/connect', request));
}

// Upgrade dulu baru kasih tahu client kalau gagal, close code 4401.
function rejectUnauthorized() {
	const pair = new WebSocketPair();
	const client = pair[0];
	const server = pair[1];
	server.accept();
	try {
		server.send(JSON.stringify({ type: 'error', code: 401 }));
	} catch {
		// ignore
	}
	server.close(CLOSE_UNAUTHORIZED, 'Unauthorized');
	return new Response(null, { status: 101, webSocket: client });
}
