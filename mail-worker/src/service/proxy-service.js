import { parseHTML } from 'linkedom';
import { and, eq, or, sql } from 'drizzle-orm';
import orm from '../entity/orm';
import email from '../entity/email';
import settingService from './setting-service';

// Atribut yang mungkin nyimpen URL gambar remote; data-* nutup pola lazy-load.
const ATTRS = ['src', 'poster', 'background', 'data-src', 'data-original', 'data-lazy-src'];

const PROXY_BLOCKED_MEDIA_TYPES = new Set([
	'image/svg+xml', 'text/html', 'text/css',
	'application/pdf',
	'application/javascript', 'application/x-javascript', 'application/ecmascript', 'application/x-ecmascript',
	'text/javascript', 'text/ecmascript', 'text/xml', 'application/xml'
]);

const PROXY_IMAGE_EXTENSIONS = new Map([
	['avif', 'image/avif'], ['bmp', 'image/bmp'], ['gif', 'image/gif'],
	['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['jpe', 'image/jpeg'], ['jfif', 'image/jpeg'],
	['pjpeg', 'image/pjpeg'], ['png', 'image/png'], ['webp', 'image/webp'],
	['apng', 'image/apng'], ['ico', 'image/x-icon']
]);

const PROXY_IP_PLACEHOLDER = '192.0.2.1';
const PROXY_MAX_REDIRECTS = 20;
const PROXY_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const proxyService = {

	// Preview email Telegram pakai ID email, biar sisi proxy bisa verifikasi URL gambar berdasarkan isi email.
	async rewriteHtml(c, html, emailId) {
		if (!html || !emailId) {
			return html;
		}
		const { r2Domain } = await settingService.query(c);
		return this.applyRewrite(html, this.rewriter(emailId, r2Domain), r2Domain);
	},

	// Sebelum email dikirim, /proxy?url= dibalikin ke link eksternal asli, biar teks kutipan nggak bawa alamat proxy ke penerima.
	restoreHtml(html) {
		if (!html) {
			return html;
		}
		return this.applyRestore(html);
	},

	// Pintu masuk Worker /proxy: kalau isi email ada URL target, ambilin gambarnya.
	async fetchImage(c, params) {
		const rawUrl = params.get('url');
		const emailId = params.get('emailId');
		if (!rawUrl || !/^[1-9]\d{0,12}$/.test(emailId || '')) return new Response(null, { status: 403 });
		try {
			const target = this.proxyTarget(rawUrl);
			if (!target) return new Response(null, { status: 400 });
			const sourceForms = [rawUrl, rawUrl.replace(/&/g, '&amp;'), rawUrl.replace(/^https:/i, '')];
			const match = await orm(c).select({ emailId: email.emailId }).from(email)
				.where(and(
					eq(email.emailId, Number(emailId)),
					or(...sourceForms.map(source => sql`instr(${email.content}, ${source}) > 0`))
				))
				.limit(1)
				.get();
			if (!match) return new Response(null, { status: 403 });

			return this.fetchValidatedImage(target);
		} catch {
			return new Response(null, { status: 502 });
		}
	},

	async fetchValidatedImage(initialTarget) {
		try {
			let target = initialTarget;

			const requestOptions = {
				redirect: 'manual',
				// Pakai alamat reserved dokumentasi buat nimpa header IP pengunjung yang bisa dimodifikasi.
				headers: {
					'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
					'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
					'Accept-Encoding': 'gzip, deflate, br, zstd',
					'X-Real-IP': PROXY_IP_PLACEHOLDER,
					'CF-Connecting-IP': PROXY_IP_PLACEHOLDER
				}
			};

			let res = await fetch(target.href, requestOptions);

			for (let redirects = 0; PROXY_REDIRECT_STATUSES.has(res.status); redirects++) {
				const location = res.headers.get('Location');
				await res.body?.cancel();
				if (redirects >= PROXY_MAX_REDIRECTS) {
					return new Response(null, { status: 502 });
				}
				target = this.proxyTarget(location, target);
				if (!target) {
					return new Response(null, { status: 502 });
				}
				res = await fetch(target.href, requestOptions);
			}

			if (!res.ok) {
				return res;
			}

			let type = res.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();

			if (!type || type === 'application/octet-stream') {
				// Buang query param dan fragment dari URL final, terus tebak tipe gambar dari ekstensi di akhir.
				const urlWithoutQuery = target.href.split(/[?#]/, 1)[0];
				const extension = urlWithoutQuery.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
				type = PROXY_IMAGE_EXTENSIONS.get(extension) || 'application/octet-stream';
			}

			if (!res.body || (type !== 'image/svg+xml' && (PROXY_BLOCKED_MEDIA_TYPES.has(type) || type.endsWith('+xml')))) {
				await res.body?.cancel();
				return new Response(null, { status: 415 });
			}

			if (type === 'image/svg+xml') {
				const svg = await this.sanitizeSvg(await res.text());
				if (!svg) return new Response(null, { status: 415 });
				return new Response(svg, {
					status: res.status,
					headers: new Headers({
						'Content-Type': 'image/svg+xml',
						'X-Content-Type-Options': 'nosniff',
						'Content-Security-Policy': "sandbox; default-src 'none'",
						'Referrer-Policy': 'no-referrer',
						'Cache-Control': 'public, max-age=3600'
					})
				});
			}

			const headers = new Headers({
				'Content-Type': type,
				'X-Content-Type-Options': 'nosniff',
				'Content-Security-Policy': "sandbox; default-src 'none'",
				'Referrer-Policy': 'no-referrer',
				'Cache-Control': 'public, max-age=3600'
			});

			const disposition = res.headers.get('Content-Disposition');
			if (disposition) {
				headers.set('Content-Disposition', disposition);
			}

			let body = res.body;
			const length = res.headers.get('Content-Length');
			const encoding = res.headers.get('Content-Encoding')?.toLowerCase();

			// Workers bikin Content-Length dari fixed-length stream. Panjang upstream respons terkompresi bisa beda sama konten yang udah didekode.
			if (length && /^\d+$/.test(length) && Number.isSafeInteger(Number(length)) && (!encoding || encoding === 'identity')) {
				const { readable, writable } = new FixedLengthStream(Number(length));
				// Error transfer bakal diterusin ke client lewat readable.
				body.pipeTo(writable).catch(() => {});
				body = readable;
			}

			return new Response(body, { status: res.status, headers });
		} catch {
			return new Response(null, { status: 502 });
		}
	},

	sanitizeSvg(source) {
		let svg = String(source || '').match(/<svg\b[\s\S]*<\/svg\s*>/i)?.[0];
		if (!svg) return '';

		svg = svg.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, '');
		svg = svg.replace(/<(script|iframe|object|embed|foreignObject|audio|video|image|use|style|link|meta|animate|animateMotion|animateTransform|set|feImage)\b[^>]*>[\s\S]*?<\/\1\s*>|<(?:script|iframe|object|embed|foreignObject|audio|video|image|use|style|link|meta|animate|animateMotion|animateTransform|set|feImage)\b[^>]*\/?>/gi, '');
		svg = svg.replace(/\s+(?:on[a-z0-9_:-]*|style|srcdoc|xml:base)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
		svg = svg.replace(/\s+((?:xlink:)?href)\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+)/gi, (attribute, name, quotedValue, doubleQuotedValue, singleQuotedValue) => {
			const value = doubleQuotedValue ?? singleQuotedValue ?? quotedValue;
			return value.startsWith('#') ? attribute : '';
		});
		svg = svg.replace(/\s+([^\s=/>]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (attribute, name) => {
			return /url\s*\(/i.test(attribute) ? '' : attribute;
		});

		return svg;
	},

	// ---------- Method privat ----------

	rewriter(emailId, r2Domain) {
		return raw => {
			const restored = this.fromProxyPath(raw);
			const url = restored || (this.shouldProxyUrl(raw, r2Domain) ? this.absoluteUrl(raw) : null);
			if (!url) return null;
			return '/proxy?' + new URLSearchParams({ url, emailId: String(emailId) });
		};
	},

	proxyTarget(rawUrl, base) {
		if (!rawUrl?.trim()) {
			return null;
		}
		try {
			const url = new URL(rawUrl, base);
			const host = url.hostname.replace(/\.$/, '');
			if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
				return null;
			}
			// Saring IP literal dan domain lokal, nggak resolve DNS record.
			if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host) ||
				/\.(localhost|local|internal)$/.test(host)) {
				return null;
			}
			return url;
		} catch {
			return null;
		}
	},

	// Sebelum bikin link proxy, buang gambar yang dicurigai tracker: lebar atau tinggi 0, atau gambar eksternal yang lebar-tingginya 1px.
	// Cek sumber gambar biasa, lazy-load, dan responsive, juga kenali link proxy yang udah di-rewrite.
	removeTrackingImages(document, r2Domain) {
		const isExternal = url => this.fromProxyPath(url) || this.shouldProxyUrl(url, r2Domain);
		const hasExternalImage = el => ATTRS.some(attr => isExternal(el.getAttribute(attr))) ||
			el.getAttribute('srcset')?.split(',').some(candidate => isExternal(candidate.trim().split(/\s+/, 1)[0]));

		for (const img of document.querySelectorAll('img')) {
			const width = this.imageDimension(img, 'width');
			const height = this.imageDimension(img, 'height');
			if (width !== 0 && height !== 0 && !(width === 1 && height === 1)) {
				continue;
			}

			// source di picture juga bisa nyumbang link eksternal, kalau kena ikut dibuang.
			const picture = img.parentElement?.localName === 'picture' ? img.parentElement : null;
			if (hasExternalImage(img) || (picture && Array.from(picture.querySelectorAll('source')).some(hasExternalImage))) {
				(picture || img).remove();
			}
		}
	},

	// Baca inline style dulu, baru fallback ke atribut HTML-nya.
	// Cuma kenali 0 dan 1px yang dibutuhin aturan filter, nilai lain balikin undefined.
	imageDimension(img, name) {
		const value = (img.style.getPropertyValue(name) || img.getAttribute(name) || '').replace(/\s*!important$/i, '').trim();
		if (/^(?:0+(?:\.0+)?|\.0+)(?:px|%)?$/i.test(value)) {
			return 0;
		}
		if (/^0*1(?:\.0+)?(?:px)?$/i.test(value)) {
			return 1;
		}
	},

	// Preview Telegram ngubah atribut gambar, srcset, dan CSS url jadi alamat proxy same-origin.
	async applyRewrite(html, rewriteUrl, r2Domain) {
		const { document } = parseHTML(html);
		this.removeTrackingImages(document, r2Domain);
		const updates = [];
		const rewriteAttr = async (el, attr) => {
			const path = await rewriteUrl(el.getAttribute(attr));
			if (path) {
				el.setAttribute(attr, path);
			}
		};

		document.querySelectorAll('img,source,video,audio,track,input').forEach(el => {
			ATTRS.forEach(attr => updates.push(rewriteAttr(el, attr)));
			const srcset = el.getAttribute('srcset');
			if (srcset) {
				updates.push(this.rewriteSrcset(srcset, rewriteUrl).then(value => el.setAttribute('srcset', value)));
			}
		});

		document.querySelectorAll('[background]').forEach(el => updates.push(rewriteAttr(el, 'background')));
		document.querySelectorAll('[style]').forEach(el => {
			updates.push(this.rewriteCssUrls(el.getAttribute('style'), rewriteUrl).then(value => el.setAttribute('style', value)));
		});
		document.querySelectorAll('style').forEach(el => {
			updates.push(this.rewriteCssUrls(el.textContent, rewriteUrl).then(value => { el.textContent = value; }));
		});

		await Promise.all(updates);
		return document.toString();
	},

	// Balikin /proxy?url= di isi email ke alamat asli.
	applyRestore(html) {
		const { document } = parseHTML(html);
		const restoreAttr = (el, attr) => {
			const original = this.fromProxyPath(el.getAttribute(attr));
			if (original) {
				el.setAttribute(attr, original);
			}
		};

		document.querySelectorAll('img,source,video,audio,track,input').forEach(el => {
			ATTRS.forEach(attr => restoreAttr(el, attr));
			const srcset = el.getAttribute('srcset');
			if (srcset) {
				el.setAttribute('srcset', this.restoreSrcset(srcset));
			}
		});

		document.querySelectorAll('[background]').forEach(el => restoreAttr(el, 'background'));
		document.querySelectorAll('[style]').forEach(el => {
			el.setAttribute('style', this.restoreCssUrls(el.getAttribute('style')));
		});
		document.querySelectorAll('style').forEach(el => {
			el.textContent = this.restoreCssUrls(el.textContent);
		});

		return document.toString();
	},

	// Balikin alamat gambar asli dari link proxy lama maupun baru, kompatibel sama alamat relatif output editor.
	fromProxyPath(raw) {
		if (!raw || !String(raw).includes('proxy?')) {
			return null;
		}
		try {
			const path = new URL(raw, 'https://proxy.invalid/');
			if (path.pathname !== '/proxy') {
				return null;
			}
			const original = path.searchParams.get('url');
			return /^https?:\/\//i.test(original || '') ? original : null;
		} catch {
			return null;
		}
	},

	// Alamat protocol-relative //cdn.example/a.png dilengkapi jadi https:.
	absoluteUrl(value) {
		const trimmed = String(value).trim();
		if (trimmed.startsWith('//')) {
			return 'https:' + trimmed;
		}
		return trimmed;
	},

	// Cuma proxy link eksternal http(s); skip CID, data/blob, lampiran situs sendiri, alamat yang udah diproxy, dan R2 sendiri.
	shouldProxyUrl(raw, r2Domain) {
		if (!raw) {
			return false;
		}
		const value = String(raw).trim();
		if (!value || value.startsWith('{{domain}}') || /^(data:|blob:|cid:)/i.test(value)) {
			return false;
		}
		if (value.includes('proxy?url=')) {
			return false;
		}
		if (value.startsWith('//')) {
			return this.shouldProxyUrl('https:' + value, r2Domain);
		}
		if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) {
			return false;
		}

		let parsed;
		try {
			parsed = new URL(value);
		} catch {
			return false;
		}
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return false;
		}
		const origin = this.r2Origin(r2Domain);
		return !(origin && parsed.origin === origin);
	},

	// Rewrite tiap URL di srcset, descriptor kayak 1x / 2x tetap dipertahankan.
	async rewriteSrcset(srcset, rewriteUrl) {
		const parts = await Promise.all(String(srcset).split(',').map(async part => {
			const bits = part.trim().split(/\s+/);
			const path = await rewriteUrl(bits[0]);
			if (path) {
				bits[0] = path;
			}
			return bits.join(' ');
		}));
		return parts.join(', ');
	},

	// Balikin tiap alamat proxy di srcset.
	restoreSrcset(srcset) {
		return String(srcset).split(',').map(part => {
			const bits = part.trim().split(/\s+/);
			const original = this.fromProxyPath(bits[0]);
			if (original) {
				bits[0] = original;
			}
			return bits.join(' ');
		}).join(', ');
	},

	// Rewrite url(...) di style / <style>, biasanya buat gambar background.
	async rewriteCssUrls(css, rewriteUrl) {
		if (!css) {
			return css;
		}
		const pattern = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
		const paths = await Promise.all(Array.from(css.matchAll(pattern), match => rewriteUrl(match[2])));
		let index = 0;
		return css.replace(pattern, (match, quote) => {
			const path = paths[index++];
			return path ? 'url(' + quote + path + quote + ')' : match;
		});
	},

	// Balikin alamat proxy di CSS url(...).
	restoreCssUrls(css) {
		if (!css) {
			return css;
		}
		return String(css).replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, quote, url) => {
			const original = this.fromProxyPath(url);
			if (!original) {
				return match;
			}
			return `url(${quote}${original}${quote})`;
		});
	},

	// Rangkum domain R2 dari config jadi origin, buat ngenalin gambar di object storage sendiri.
	r2Origin(r2Domain) {
		if (!r2Domain) {
			return '';
		}
		try {
			const withScheme = /^https?:\/\//i.test(r2Domain) ? r2Domain : `https://${r2Domain}`;
			return new URL(withScheme).origin;
		} catch {
			return '';
		}
	}
};

export default proxyService;
