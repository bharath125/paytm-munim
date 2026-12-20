import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

// ---- seeded synthetic merchant (deterministic) ----
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const DAYS = 90;
const today = new Date();
const dayStr = (d) => d.toISOString().slice(0, 10);

const merchant = { name: 'Sharma Kirana Store', city: 'Jaipur', category: 'Kirana', soundbox: 'Paytm AI Soundbox' };
const sales = []; // one row per day
for (let i = DAYS - 1; i >= 0; i--) {
	const d = new Date(today.getTime() - i * 86400000);
	const wk = d.getDay();
	const base = (wk === 0 || wk === 6 ? 1.35 : 1) * (0.85 + rnd() * 0.3);
	const cash = Math.round((9000 * base) / 10) * 10;
	// Paytm share grows slowly because merchant is spreading across several QR codes
	const upiTotal = Math.round((14000 * base) / 10) * 10;
	const paytmShare = 0.38 + rnd() * 0.08;
	const paytm = Math.round(upiTotal * paytmShare);
	const otherUpi = upiTotal - paytm;
	const card = Math.round((1500 * base) / 10) * 10;
	// bills over 2000 attract MDR: assume 42% of UPI volume
	sales.push({ date: dayStr(d), cash, paytm, otherUpi, card, expenses: Math.round((22000 * (0.9 + rnd() * 0.2)) / 10) * 10 });
}
// settlements: paytm UPI settles next day; one settlement is missing
const settlements = sales.map((s, i) => ({ date: s.date, expected: s.paytm, received: s.paytm }));
settlements[DAYS - 9].received = 0; // missing settlement to flag

const ledger = [
	{ id: 1, date: dayStr(today), type: 'udhaar_given', party: 'Ramesh', amount: 1200, mode: 'udhaar', source: 'seed' },
	{ id: 2, date: dayStr(today), type: 'udhaar_given', party: 'Sunita Devi', amount: 850, mode: 'udhaar', source: 'seed' },
	{ id: 3, date: dayStr(today), type: 'payment_received', party: 'Ramesh', amount: 400, mode: 'upi', source: 'seed' },
	{ id: 4, date: dayStr(today), type: 'udhaar_given', party: 'Mohan Lal', amount: 2300, mode: 'udhaar', source: 'seed' },
];
let nextId = 5;

// ---- business logic ----
const MDR_RATE = 0.004;
const MDR_CAP = 300;
const MDR_THRESHOLD = 2000;
const HIGH_VALUE_SHARE = 0.42; // share of UPI volume in bills above 2000 (assumption)

function mdrOn(volume) {
	// approximate: bills avg 3500 above threshold, per-transaction cap of 300
	const high = volume * HIGH_VALUE_SHARE;
	const txns = high / 3500;
	return Math.min(high * MDR_RATE, txns * MDR_CAP);
}

function balances() {
	const map = {};
	for (const e of ledger) {
		map[e.party] ??= 0;
		if (e.type === 'udhaar_given') map[e.party] += e.amount;
		if (e.type === 'payment_received') map[e.party] -= e.amount;
	}
	return Object.entries(map)
		.map(([party, due]) => ({ party, due }))
		.filter((b) => b.due !== 0)
		.sort((a, b) => b.due - a.due);
}

function summarize() {
	const last30 = sales.slice(-30);
	const sum = (k) => last30.reduce((a, s) => a + s[k], 0);
	const paytm = sum('paytm');
	const otherUpi = sum('otherUpi');
	const card = sum('card');
	const cash = sum('cash');
	const digital = paytm + otherUpi + card;
	const share = Math.round((paytm / digital) * 100);
	const mdrAll = Math.round(mdrOn(paytm + otherUpi));
	const mdrPaytm = Math.round(mdrOn(paytm));

	// value delivered (illustrative assumptions, shown in the UI)
	const hoursSaved = 9; // hrs/month bookkeeping saved
	const valueTime = hoursSaved * 150;
	const duesRecovered = Math.round(balances().reduce((a, b) => a + b.due, 0) * 0.12);
	const valueAvoided = 600; // avoided shortfall penalties
	const valueTotal = valueTime + duesRecovered + valueAvoided;

	// recon
	const missing = settlements.filter((s) => s.received < s.expected);
	const missingAmt = missing.reduce((a, s) => a + (s.expected - s.received), 0);

	// forecast: weekday-average net cash flow, next 14 days, opening balance assumed
	const byWk = Array.from({ length: 7 }, () => []);
	for (const s of sales.slice(-56)) byWk[new Date(s.date).getDay()].push(s.cash + s.paytm + s.otherUpi + s.card - s.expenses);
	const avgWk = byWk.map((a) => a.reduce((x, y) => x + y, 0) / a.length);
	let bal = 28000;
	const forecast = [];
	for (let i = 1; i <= 14; i++) {
		const d = new Date(today.getTime() + i * 86400000);
		// supplier payment every 7th day is a lumpy outflow
		const lump = i % 7 === 5 ? -38000 : 0;
		bal += avgWk[d.getDay()] + lump;
		forecast.push({ date: dayStr(d), balance: Math.round(bal) });
	}
	const shortfall = forecast.find((f) => f.balance < 5000) || null;

	// credit illustration: limit scales with Paytm-routed volume
	const limitFor = (sharePct) => Math.round(((digital * sharePct) / 100) * 1.4 / 1000) * 1000;
	const credit = {
		current: limitFor(share),
		sharePct: share,
		atShare: [50, 65, 80].map((p) => ({ share: p, limit: limitFor(p) })),
		note: 'Illustrative only. Real offers come from partner NBFCs after consent and a key fact statement.',
	};

	const days = sales.slice(-14).map((s) => ({ date: s.date.slice(5), total: s.cash + s.paytm + s.otherUpi + s.card }));
	return {
		merchant,
		totals: { cash, paytm, otherUpi, card, digital },
		share,
		mdr: { all: mdrAll, paytm: mdrPaytm },
		value: { time: valueTime, duesRecovered, avoided: valueAvoided, total: valueTotal },
		recon: { missingCount: missing.length, missingAmt, firstMissing: missing[0]?.date || null },
		forecast,
		shortfall,
		credit,
		days,
		balances: balances(),
		ledger: [...ledger].reverse().slice(0, 15),
	};
}

// ---- parsing: LLM via OpenRouter with a regex fallback ----
const SYSTEM = `You turn a shopkeeper's spoken sentence (Hindi, Telugu, Kannada, Tamil, English or mixed, possibly in transliterated Latin script) into ONE ledger entry.
Return ONLY JSON: {"type":"udhaar_given|payment_received|cash_in|expense","party":string|null,"amount":number,"mode":"udhaar|cash|upi","confidence":0..1,"readback_en":string}
Rules: "udhaar"/"baaki"/"credit given" = udhaar_given. "diye/paid back/jama" from a customer = payment_received. "cash aaya" = cash_in. Shop costs = expense. Amount in rupees as a number. Keep party name in Latin script. readback_en is a short English confirmation sentence.`;

function fallbackParse(text) {
	const t = text.toLowerCase();
	const amt = Number((t.match(/(\d[\d,]*)/) || [])[1]?.replace(/,/g, '')) || 0;
	let type = 'cash_in';
	if (/udhaar|udhar|baaki|credit|అప్పు|ಸಾಲ|கடன்|उधार/.test(t)) type = 'udhaar_given';
	else if (/diye|jama|paid|return|received|తిరిగి|ಕೊಟ್ಟ|திருப்பி|दिए|जमा/.test(t)) type = 'payment_received';
	else if (/kharch|expense|kharcha|खर्च/.test(t)) type = 'expense';
	const party = (text.match(/^\s*([A-Za-z]+(?: [A-Za-z]+)?)\s+(?:ko|ne|ki|ka)\b/i) || [])[1] || null;
	return { type, party, amount: amt, mode: type === 'udhaar_given' ? 'udhaar' : 'cash', confidence: 0.55, readback_en: `${type.replace('_', ' ')} Rs ${amt}${party ? ' ' + party : ''}`, engine: 'fallback' };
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
				ledger.push({ id: nextId++, date: dayStr(new Date()), type: e.type, party: e.party || 'Walk-in', amount: Number(e.amount), mode: e.mode || 'cash', source: 'voice' });
				return send(res, 201, summarize());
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
