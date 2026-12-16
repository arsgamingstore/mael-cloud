// Nama Durable Object yang dipakai bareng halaman semua email; inbox pribadi pakai userId.
export const ALL_EMAIL_HUB = 'all-email';

// Push setelah email baru masuk DB: kalau ada userId, kabarin inbox user itu; channel semua email selalu dikabarin.
// Kalau nggak ada yang nerima, userId = 0, nggak ada inbox pribadi, jadi cuma push ke semua email.
// Gagal nggak mengganggu penerimaan email, pakai waitUntil biar nempel ke lifecycle Worker saat ini.
export function notifyMailWs(env, ctx, emailRow) {
	if (!env?.ws) {
		return;
	}

	const payload = {
		type: 'new_message',
		emailId: emailRow?.emailId,
		accountId: emailRow?.accountId,
		userId: emailRow?.userId || 0
	};

	const tasks = [];
	if (emailRow?.userId) {
		tasks.push(env.ws.getByName(String(emailRow.userId)).notify(payload));
	}
	tasks.push(env.ws.getByName(ALL_EMAIL_HUB).notify(payload));

	const task = Promise.all(tasks).catch(err => {
		console.error('ws notify failed', err);
	});

	if (ctx && typeof ctx.waitUntil === 'function') {
		ctx.waitUntil(task);
	} else {
		void task;
	}
}

// Ambil executionCtx dari request Hono baru push (kirim antar pengguna lewat HTTP, nggak ada ctx email handler sendiri).
export function notifyMailWsFromContext(c, emailRow) {
	let ctx;
	try {
		ctx = c.executionCtx;
	} catch {
		ctx = undefined;
	}
	notifyMailWs(c.env, ctx, emailRow);
}
