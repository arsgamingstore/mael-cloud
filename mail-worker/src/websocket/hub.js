import { DurableObject } from 'cloudflare:workers';

// Satu instance per user (dinamai sesuai userId), semua email pakai bareng ALL_EMAIL_HUB.
// Pakai Hibernation WebSocket: kalau idle bisa tidur, tapi koneksi tetap nyambung.
export class MailHub extends DurableObject {

	// Terima upgrade WebSocket dari browser, sambungkan ke hub ini.
	async fetch(request) {
		if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
			return new Response('Expected WebSocket upgrade', { status: 426 });
		}

		const pair = new WebSocketPair();
		this.ctx.acceptWebSocket(pair[1]);
		return new Response(null, { status: 101, webSocket: pair[0] });
	}

	// Push ringkasan email baru ke semua koneksi di hub ini. Pesan keluar nggak dihitung request.
	async notify(payload) {
		const message = JSON.stringify(payload);
		for (const socket of this.ctx.getWebSockets()) {
			try {
				socket.send(message);
			} catch {
				socket.close(1011, 'Delivery failed');
			}
		}
	}

	// Tangani heartbeat client: ping / { type: 'ping' } dibalas pong, biar proxy di tengah nggak mutusin koneksi.
	async webSocketMessage(socket, message) {
		if (message === 'ping') {
			socket.send('pong');
			return;
		}
		if (typeof message !== 'string') {
			return;
		}
		try {
			const parsed = JSON.parse(message);
			if (parsed?.type === 'ping') {
				socket.send('pong');
			}
		} catch {
			// ignore malformed client frames
		}
	}

	// Waktu client disconnect, tutup socket server biar objeknya gampang tidur.
	async webSocketClose(socket) {
		socket.close();
	}
}
