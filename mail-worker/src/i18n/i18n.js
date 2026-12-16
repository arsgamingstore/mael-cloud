import i18next from 'i18next';
import id from './id.js'
import en from './en.js'
import app from '../hono/hono';

const resources = {
	en: {
		translation: en
	},
	id: {
		translation: id,
	},
};

app.use('*', async (c, next) => {
	let lang = c.req.header('accept-language')?.split('-')[0] || 'id'
	if (lang !== 'en') {
		lang = 'id'
	}
	i18next.init({
		lng: lang,
		fallbackLng: 'id',
		resources,
	});
	return await next()
})

i18next.init({
	fallbackLng: 'id',
	resources,
});

export const t = (key, values) => i18next.t(key, values)

export default i18next;
