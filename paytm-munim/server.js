import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarize, listTxns, addTxn, removeTxn, settlePending, resolveMissing } from './engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---- tiny .env loader (no dependencies) ----
try {
	for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
		const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
		if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
	}
} catch {
	/* no .env, fallback parser will be used */
}
const PORT = process.env.PORT || 3000;
const MODEL = process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4.1-flash-1214';

// ---- parsing: LLM via OpenRouter with a regex fallback ----
const SYSTEM = `You turn a shopkeeper's spoken sentence (Hindi, Telugu, Kannada, Tamil, English or mixed, possibly in transliterated Latin script) into ONE ledger entry.
Return ONLY JSON: {"type":"udhaar_given|payment_received|cash_in|expense","party":string|null,"amount":number,"mode":"udhaar|cash|upi","channel":"paytm|other_upi|card|cash|null","category":"stock|wages|rent_utilities|transport|packaging|loan_emi|personal|other|null","reason":string|null,"confidence":0..1,"readback_en":string}
Rules: "udhaar"/"baaki"/"credit given" = udhaar_given. "diye/paid back/jama" from a customer = payment_received. "cash aaya" = cash_in. Shop costs = expense. Amount in rupees as a number. Keep party name in Latin script. readback_en is a short English confirmation sentence.
category and reason are for type expense (null otherwise). reason is a short English phrase for WHY the money was spent, e.g. \"bought rice stock\". category: buying goods/stock/maal/inventory for the shop = stock; salary/staff/worker = wages; rent/electricity/water/phone bill = rent_utilities; petrol/delivery/freight = transport; bags/boxes/packing = packaging; loan/EMI/debt repayment/interest = loan_emi; home/family/personal use = personal; anything else = other.
channel is how money came in, only for payment_received and cash_in (null otherwise): "Paytm" or an unspecified UPI/QR/scan = paytm; PhonePe, GPay, Google Pay, BHIM, other UPI app = other_upi; card/swipe = card; cash/nakad/नकद = cash (also the default).`;

function fallbackParse(text) {
	const t = text.toLowerCase();
	const amt = Number((t.match(/(\d[\d,]*)/) || [])[1]?.replace(/,/g, '')) || 0;
	let type = 'cash_in';
	if (/udhaar|udhar|baaki|credit|అప్పు|ಸಾಲ|கடன்|उधार/.test(t)) type = 'udhaar_given';
	else if (/diye|jama|paid|return|received|తిరిగి|ಕೊಟ್ಟ|திருப்பி|दिए|जमा/.test(t)) type = 'payment_received';
	else if (/kharch|expense|kharcha|खर्च/.test(t)) type = 'expense';
	const party = (text.match(/^\s*([A-Za-z]+(?: [A-Za-z]+)?)\s+(?:ko|ne|ki|ka)\b/i) || [])[1] || null;
	let channel = null;
	if (type === 'payment_received' || type === 'cash_in') {
		channel = /phonepe|gpay|google ?pay|bhim|other upi/.test(t) ? 'other_upi' : /paytm|upi|qr|scan|पेटीएम|యూపీఐ|யூபிஐ|ಯುಪಿಐ/.test(t) ? 'paytm' : /card|कार्ड|కార్డ్|ಕಾರ್ಡ್|கார்டு/.test(t) ? 'card' : 'cash';
	}
	let category = null;
	if (type === 'expense') {
		category = /stock|maal|goods|purchase|bought|kharida|खरीद|సరుకు|ಸರಕು|சரக்கு/.test(t) ? 'stock' : /salary|wage|staff|worker|तनख्वाह|జీతం|ಸಂಬಳ|சம்பளம்/.test(t) ? 'wages' : /rent|electric|bill|किराया|బిల్లు|ಬಿಲ್|வாடகை/.test(t) ? 'rent_utilities' : /petrol|diesel|transport|delivery|freight|भाड़ा/.test(t) ? 'transport' : /bag|box|packing|packaging/.test(t) ? 'packaging' : /loan|emi|debt|interest|कर्ज|ऋण/.test(t) ? 'loan_emi' : /home|family|personal|घर/.test(t) ? 'personal' : 'other';
	}
	return { type, party, amount: amt, channel, category, reason: type === 'expense' ? text.slice(0, 80) : null, mode: type === 'udhaar_given' ? 'udhaar' : 'cash', confidence: 0.55, readback_en: `${type.replace('_', ' ')} Rs ${amt}${party ? ' ' + party : ''}`, engine: 'fallback' };
}

async function parse(text, lang) {
	const key = process.env.OPENROUTER_API_KEY;
	if (!key) return fallbackParse(text);
	try {
		const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
			method: 'POST',
			headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model: MODEL,
				temperature: 0,
				max_tokens: 1000,
				response_format: { type: 'json_object' },
				messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: `Language hint: ${lang}\nSentence: ${text}` }],
			}),
		});
		const j = await r.json();
		const out = JSON.parse(j.choices[0].message.content.replace(/```json|```/g, '').trim());
		return { ...out, amount: Number(out.amount) || 0, engine: 'llm' };
	} catch (e) {
		console.error('LLM parse failed, using fallback:', e.message);
		return fallbackParse(text);
	}
}

// ---- http ----
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const body = (req) => new Promise((res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => res(b ? JSON.parse(b) : {})); });
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

// ---- ElevenLabs (optional): Scribe speech-to-text + multilingual text-to-speech ----
const XI_KEY = () => process.env.ELEVENLABS_API_KEY;
const XI_VOICE = () => process.env.ELEVENLABS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM';
const LANG3 = { hi: 'hin', te: 'tel', kn: 'kan', ta: 'tam', en: 'eng' };
const raw = (req) => new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => res(Buffer.concat(c))); });

async function stt(audio, mime, lang) {
	const fd = new FormData();
	fd.append('model_id', 'scribe_v1');
	if (LANG3[lang]) fd.append('language_code', LANG3[lang]);
	fd.append('file', new Blob([audio], { type: mime || 'audio/webm' }), 'speech.webm');
	const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': XI_KEY() }, body: fd });
	if (!r.ok) throw new Error('stt ' + r.status + ' ' + (await r.text()).slice(0, 120));
	return (await r.json()).text || '';
}

async function tts(text) {
	const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${XI_VOICE()}?output_format=mp3_44100_64`, {
		method: 'POST',
		headers: { 'xi-api-key': XI_KEY(), 'Content-Type': 'application/json' },
		body: JSON.stringify({ text: text.slice(0, 300), model_id: process.env.ELEVENLABS_TTS_MODEL || 'eleven_v3' }),
	});
	if (!r.ok) throw new Error('tts ' + r.status + ' ' + (await r.text()).slice(0, 120));
	return Buffer.from(await r.arrayBuffer());
}

http
	.createServer(async (req, res) => {
		try {
			if (req.url === '/health') return send(res, 200, { ok: true });
			// Optional shared password (set APP_PASSWORD) so strangers cannot spend the ElevenLabs/OpenRouter credits
			if (process.env.APP_PASSWORD) {
				const given = Buffer.from((req.headers.authorization || '').replace(/^Basic /, ''), 'base64').toString().split(':').slice(1).join(':');
				if (given !== process.env.APP_PASSWORD) {
					res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Paytm Munim demo"' });
					return res.end('Password required');
				}
			}
			if (req.url === '/api/config') return send(res, 200, { eleven: !!XI_KEY(), llm: !!process.env.OPENROUTER_API_KEY });
			if (req.url.startsWith('/api/stt') && req.method === 'POST') {
				const lang = new URL(req.url, 'http://x').searchParams.get('lang') || 'hi';
				return send(res, 200, { text: await stt(await raw(req), req.headers['content-type'], lang) });
			}
			if (req.url === '/api/tts' && req.method === 'POST') {
				const { text } = await body(req);
				const mp3 = await tts(String(text || ''));
				res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
				return res.end(mp3);
			}
			if (req.url === '/api/state' && req.method === 'GET') return send(res, 200, summarize());
			if (req.url === '/api/parse' && req.method === 'POST') {
				const { text, lang } = await body(req);
				return send(res, 200, await parse(String(text || '').slice(0, 300), lang || 'hi'));
			}
			if (req.url === '/api/entries' && req.method === 'POST') {
				const e = await body(req);
				if (!e.amount || e.amount <= 0) return send(res, 400, { error: 'amount required' });
				addTxn(e);
				return send(res, 201, summarize());
			}
			if (req.url === '/api/settle' && req.method === 'POST') {
				settlePending(); // demo: next-day settlement of everything pending
				return send(res, 200, summarize());
			}
			if (req.url === '/api/resolve' && req.method === 'POST') {
				resolveMissing(); // demo: missing settlement raised with Paytm and re-processed
				return send(res, 200, summarize());
			}
			if (req.url.startsWith('/api/transactions') && req.method === 'GET') {
				const sp = new URL(req.url, 'http://x').searchParams;
				return send(res, 200, listTxns({ filter: sp.get('filter') || 'all', q: sp.get('q') || '', page: Number(sp.get('page')) || 1, size: 15 }));
			}
			const del = req.url.match(/^\/api\/entries\/(\d+)$/);
			if (del && req.method === 'DELETE') {
				if (!removeTxn(Number(del[1]))) return send(res, 404, { error: 'entry not found' });
				return send(res, 200, summarize());
			}
			const file = path.join(__dirname, 'public', req.url === '/' ? 'index.html' : req.url.split('?')[0]);
			if (!file.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
			res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
			res.end(fs.readFileSync(file));
		} catch (e) {
			send(res, 500, { error: e.message });
		}
	})
	.listen(PORT, () => console.log(`Munim demo on http://localhost:${PORT}  (LLM: ${process.env.OPENROUTER_API_KEY ? MODEL : 'OFF - fallback parser'})`));
