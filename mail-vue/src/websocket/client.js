// Client WebSocket buat Inbox / Semua Email.
// Selama konek, list di-refresh lewat push; kalau putus, reconnect pakai exponential backoff (1s, 2s, 4s… maksimal 30s), setelah reconnect sukses tarik ulang, nggak polling per interval lagi.
const HEARTBEAT_MS = 25_000;
const RECONNECT_MAX_MS = 30_000;
const PULL_DEBOUNCE_MS = 150;
// Kesepakatan sama Worker: kalau auth / Origin / izin semua email gagal, pakai close code ini, nggak reconnect lagi.
const CLOSE_UNAUTHORIZED = 4401;

// autoRefresh: 1 = mati, selain itu (termasuk 2) = nyala.
export function isAutoRefreshEnabled(value) {
	return Number(value) !== 1;
}

// Bikin koneksi realtime buat satu scope.
// scope=inbox nyambung ke hub user; scope=all-email nyambung ke hub sharing.
export function createWsClient(scope) {
	let options = null;
	let socket = null;
	let heartbeatTimer = null;
	let reconnectTimer = null;
	let pullTimer = null;
	let connected = false;
	let hasConnected = false;
	let listenersBound = false;
	let sessionToken = '';
	let authRejected = false;
	let reconnectAttempt = 0;

// Mulai konek setelah login; opts.isEnabled / onMessage / onReconnect.
	function start(opts) {
		options = opts;
		hasConnected = false;
		authRejected = false;
		reconnectAttempt = 0;
		sessionToken = getToken();
		if (!listenersBound) {
			bindListeners();
			listenersBound = true;
		}
		sync();
	}

// Tutup koneksi pas keluar halaman atau logout.
	function stop() {
		options = null;
		clearPullTimer();
		disconnect();
	}

// Konek atau putus sesuai toggle auto refresh.
	function sync() {
		if (shouldConnect()) {
			connect();
			return;
		}
		disconnect();
	}

	function shouldConnect() {
		return Boolean(options && getToken() && options.isEnabled?.() && !authRejected);
	}

	function getToken() {
		return localStorage.getItem('token') || '';
	}

// Rakit alamat ws(s) dari VITE_BASE_URL, token ditaruh di query (WebSocket browser nggak bisa custom header).
	function getWsUrl() {
		const token = getToken();
		if (!token) {
			return '';
		}
		const base = import.meta.env.VITE_BASE_URL || '/api';
		const httpUrl = new URL(base, window.location.origin);
		const protocol = httpUrl.protocol === 'https:' ? 'wss:' : 'ws:';
		const wsUrl = new URL(`${protocol}//${httpUrl.host}/realtime`);
		wsUrl.searchParams.set('token', token);
		if (scope && scope !== 'inbox') {
			wsUrl.searchParams.set('scope', scope);
		}
		return wsUrl.toString();
	}

	function bindListeners() {
		window.addEventListener('storage', onStorageChange);
		document.addEventListener('visibilitychange', onVisibilityChange);
	}

// Kalau tab lain login/logout, halaman ini ikut reconnect atau putus.
	function onStorageChange() {
		if (sessionToken === getToken()) {
			return;
		}
		sessionToken = getToken();
		authRejected = false;
		reconnectAttempt = 0;
		disconnect();
		sync();
	}

// Pas tab balik ke depan dan belum konek, coba reconnect; tarik ulang cuma dilakukan di onopen.
	function onVisibilityChange() {
		if (document.visibilityState !== 'visible') {
			return;
		}
		if (!shouldConnect()) {
			return;
		}
		if (connected) {
			return;
		}
		connect();
	}

	function connect() {
		if (!shouldConnect() || (socket && socket.readyState !== WebSocket.CLOSED)) {
			return;
		}

		const url = getWsUrl();
		if (!url) {
			return;
		}

		clearReconnectTimer();
		try {
			socket = new WebSocket(url);
		} catch (e) {
			console.error(e);
			scheduleReconnect();
			return;
		}

		socket.onopen = () => {
			reconnectAttempt = 0;
			setConnected(true);
			sendHeartbeat();
			heartbeatTimer = window.setInterval(sendHeartbeat, HEARTBEAT_MS);
			if (hasConnected) {
				schedulePull();
			}
			hasConnected = true;
		};

		socket.onmessage = (event) => {
			if (event.data === 'pong' || typeof event.data !== 'string') {
				return;
			}
			let payload;
			try {
				payload = JSON.parse(event.data);
			} catch {
				return;
			}
			if (payload?.type === 'error') {
				authRejected = true;
				setConnected(false);
				clearHeartbeat();
				return;
			}
			if (payload?.type !== 'new_message') {
				return;
			}
			options?.onMessage?.(payload);
		};

		socket.onerror = () => {
			socket?.close();
		};

		socket.onclose = (event) => {
			clearHeartbeat();
			socket = null;
			setConnected(false);
			if (event.code === CLOSE_UNAUTHORIZED || authRejected) {
				authRejected = true;
				return;
			}
			scheduleReconnect();
		};
	}

	function disconnect() {
		clearHeartbeat();
		clearReconnectTimer();
		if (socket) {
			socket.onclose = null;
			socket.close(1000, 'client closed');
			socket = null;
		}
		setConnected(false);
	}

// Setelah putus pakai exponential backoff: 1s, 2s, 4s… mentok di 30s.
	function scheduleReconnect() {
		if (!shouldConnect() || reconnectTimer) {
			return;
		}
		const delay = Math.min(1_000 * 2 ** reconnectAttempt, RECONNECT_MAX_MS);
		reconnectAttempt += 1;
		reconnectTimer = window.setTimeout(() => {
			reconnectTimer = null;
			connect();
		}, delay);
	}

	function sendHeartbeat() {
		if (socket?.readyState === WebSocket.OPEN) {
			socket.send(JSON.stringify({ type: 'ping' }));
		}
	}

	function setConnected(value) {
		connected = value;
	}

// Debounce tarik ulang setelah reconnect, biar nggak kelewatan email baru yang masuk pas koneksi putus.
	function schedulePull() {
		if (!options?.onReconnect) {
			return;
		}
		clearPullTimer();
		pullTimer = window.setTimeout(() => {
			pullTimer = null;
			options?.onReconnect?.();
		}, PULL_DEBOUNCE_MS);
	}

	function clearHeartbeat() {
		if (heartbeatTimer) {
			window.clearInterval(heartbeatTimer);
			heartbeatTimer = null;
		}
	}

	function clearReconnectTimer() {
		if (reconnectTimer) {
			window.clearTimeout(reconnectTimer);
			reconnectTimer = null;
		}
	}

	function clearPullTimer() {
		if (pullTimer) {
			window.clearTimeout(pullTimer);
			pullTimer = null;
		}
	}

// Setelah refresh list manual sukses: backoff di-reset; kalau belum konek langsung reconnect.
	function retryNow() {
		reconnectAttempt = 0;
		if (!shouldConnect() || connected) {
			return;
		}
		if (socket && socket.readyState !== WebSocket.CLOSED) {
			return;
		}
		clearReconnectTimer();
		connect();
	}

	return { start, stop, sync, retryNow };
}

export const inboxWs = createWsClient('inbox');
export const allEmailWs = createWsClient('all-email');
