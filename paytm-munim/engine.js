// Munim data engine: ~30 days of individual synthetic transactions, and every dashboard number is
// calculated from that list. Add, delete or settle a transaction and every metric recalculates.

const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const today = new Date();
const TODAY = dayStr(today);
const YESTERDAY = dayStr(addDays(today, -1));

export const merchant = { name: 'Sharma Kirana Store', city: 'Jaipur', category: 'Kirana', soundbox: 'Paytm AI Soundbox' };

// ---- Paytm UPI MDR rules (0.4% above Rs 2,000, capped at Rs 300 per payment) ----
const MDR_RATE = 0.004;
const MDR_CAP = 300;
const MDR_THRESHOLD = 2000;
export const mdrTxn = (amount) => (amount > MDR_THRESHOLD ? Math.min(amount * MDR_RATE, MDR_CAP) : 0);
export const MONEY_IN = ['sale', 'cash_in', 'payment_received'];
export const CHANNELS = ['cash', 'paytm', 'other_upi', 'card'];
const isUpi = (ch) => ch === 'paytm' || ch === 'other_upi';

// Tunable demo assumptions
const WINDOW_DAYS = 30;
const OPENING_BALANCE_TODAY = 28000; // cash + bank balance today, before anything the merchant adds
const WEEKLY_SUPPLIER_PAYMENT = 40000; // scheduled supplier payment, due every 7th day
const SAFETY_BALANCE = 5000;

// ---- deterministic seed data ----
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const round10 = (n) => Math.max(10, Math.round(n / 10) * 10);

const REGULARS = ['Ramesh', 'Sunita Devi', 'Mohan Lal', 'Suresh', 'Geeta', 'Anil', 'Kavita', 'Pooja', 'Deepak Raj', 'Lakshmi'];
export const CATEGORIES = ['stock', 'wages', 'rent_utilities', 'transport', 'packaging', 'loan_emi', 'personal', 'other'];
const EXPENSES = [
	['Gupta Wholesale (stock)', 0.55, 'stock'],
	['Staff wages', 0.15, 'wages'],
	['Electricity & rent', 0.12, 'rent_utilities'],
	['Transport', 0.1, 'transport'],
	['Packaging', 0.08, 'packaging'],
];

function saleAmount() {
	const r = rnd();
	if (r < 0.68) return round10(60 + rnd() * 840);
	if (r < 0.9) return round10(900 + rnd() * 1100);
	return round10(2000 + rnd() * 5000);
}
function saleChannel() {
	const r = rnd();
	return r < 0.36 ? 'cash' : r < 0.61 ? 'paytm' : r < 0.94 ? 'other_upi' : 'card';
}
const timeOf = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

let txns = [];
let nextId = 1;
const dues = {};

for (let i = WINDOW_DAYS - 1; i >= 0; i--) {
	const d = addDays(today, -i);
	const date = dayStr(d);
	const wk = d.getDay();
	const factor = (wk === 0 || wk === 6 ? 1.35 : 1) * (0.85 + rnd() * 0.3);
	const rows = [];

	let total = 0;
	const target = 26000 * factor;
	while (total < target) {
		const amount = saleAmount();
		const channel = saleChannel();
		total += amount;
		rows.push({ type: 'sale', party: rnd() < 0.35 ? pick(REGULARS) : 'Walk-in', amount, channel, minute: 8 * 60 + Math.floor(rnd() * 13.5 * 60) });
	}

	let expTotal = 0;
	const expTarget = 24500 * (0.9 + rnd() * 0.2);
	for (const [name, share, category] of EXPENSES) {
		const amount = round10(expTarget * share * (0.85 + rnd() * 0.3));
		expTotal += amount;
		rows.push({ type: 'expense', party: name, amount, channel: null, category, minute: 9 * 60 + Math.floor(rnd() * 9 * 60) });
	}

	// customer credit: occasional udhaar, and part-payments against what each customer owes
	if (rnd() < 0.6) {
		const party = pick(REGULARS);
		const amount = round10(300 + rnd() * 2700);
		dues[party] = (dues[party] || 0) + amount;
		rows.push({ type: 'udhaar_given', party, amount, channel: null, minute: 10 * 60 + Math.floor(rnd() * 600) });
	}
	if (rnd() < 0.4) {
		const owing = Object.keys(dues).filter((p) => dues[p] > 200);
		if (owing.length) {
			const party = pick(owing);
			const amount = Math.min(dues[party], round10(200 + rnd() * 1800));
			dues[party] -= amount;
			rows.push({ type: 'payment_received', party, amount, channel: pick(['cash', 'paytm', 'other_upi']), minute: 11 * 60 + Math.floor(rnd() * 480) });
		}
	}

	if (i === 0) for (const r of rows) r.minute = Math.min(r.minute, Math.max(8 * 60, today.getHours() * 60 + today.getMinutes() - Math.floor(rnd() * 5)));
	rows.sort((a, b) => a.minute - b.minute);
	for (const r of rows) {
		let status = 'settled';
		if (r.channel === 'paytm') status = date < TODAY ? 'settled' : 'pending'; // Paytm UPI settles next day
		if (r.channel === 'card') status = date < YESTERDAY ? 'settled' : 'pending'; // card settles in 2 days
		txns.push({ id: nextId++, date, time: timeOf(r.minute), type: r.type, party: r.party, amount: r.amount, channel: r.channel, category: r.category || null, note: '', status, source: 'seed' });
	}
}

// One Paytm settlement that never reached the bank: the biggest Paytm sale of the day 9 days ago
{
	const day = dayStr(addDays(today, -9));
	const candidates = txns.filter((t) => t.date === day && t.channel === 'paytm' && t.type === 'sale');
	const biggest = candidates.sort((a, b) => b.amount - a.amount)[0];
	if (biggest) biggest.status = 'missing';
}

// Starting balance is chosen so that today's balance matches OPENING_BALANCE_TODAY before the merchant adds anything
const netOf = (list) => list.reduce((a, t) => a + (MONEY_IN.includes(t.type) ? t.amount : t.type === 'expense' ? -t.amount : 0), 0);
const START_BALANCE = OPENING_BALANCE_TODAY - netOf(txns);

// ---- queries ----
const windowTxns = () => {
	const from = dayStr(addDays(today, -(WINDOW_DAYS - 1)));
	return txns.filter((t) => t.date >= from);
};

function balances() {
	const map = {};
	for (const t of txns) {
		if (t.type === 'udhaar_given') map[t.party] = (map[t.party] || 0) + t.amount;
		if (t.type === 'payment_received') map[t.party] = (map[t.party] || 0) - t.amount;
	}
	return Object.entries(map)
		.map(([party, due]) => ({ party, due }))
		.filter((b) => b.due > 0)
		.sort((a, b) => b.due - a.due);
}

export function summarize() {
	const win = windowTxns();
	const tot = { cash: 0, paytm: 0, otherUpi: 0, card: 0 };
	let mdrAll = 0;
	let mdrPaytm = 0;
	const rec = { paytm: { logged: 0, settled: 0, pending: 0, missing: 0 }, card: { logged: 0, settled: 0, pending: 0, missing: 0 } };
	const missingList = [];
	const daily = {};
	for (let i = WINDOW_DAYS - 1; i >= 0; i--) daily[dayStr(addDays(today, -i))] = { cash: 0, paytm: 0, other_upi: 0, card: 0, expense: 0 };
	const live = { entries: 0, moneyIn: 0, paytm: 0, digital: 0, mdr: 0, recovered: 0, collected: 0 };
	let recovered = 0;
	const running = {};

	for (const t of txns) {
		// running dues: a payment is only "recovered" up to what the customer owed at that point
		const owed = Math.max(running[t.party] || 0, 0);
		if (t.type === 'udhaar_given') running[t.party] = (running[t.party] || 0) + t.amount;
		if (t.type === 'payment_received') {
			running[t.party] = (running[t.party] || 0) - t.amount;
			const rcv = Math.min(t.amount, owed);
			recovered += rcv;
			if (t.source === 'user') live.recovered += rcv;
		}
		if (t.source === 'user') live.entries++;
	}

	for (const t of win) {
		const day = daily[t.date];
		if (t.type === 'expense') { if (day) day.expense += t.amount; continue; }
		if (!MONEY_IN.includes(t.type)) continue;
		const ch = t.channel || 'cash';
		tot[ch === 'other_upi' ? 'otherUpi' : ch] += t.amount;
		if (day) day[ch] += t.amount;
		if (isUpi(ch)) {
			const m = mdrTxn(t.amount);
			mdrAll += m;
			if (ch === 'paytm') mdrPaytm += m;
			if (t.source === 'user') live.mdr += m;
		}
		if (ch === 'paytm' || ch === 'card') {
			rec[ch].logged += t.amount;
			rec[ch][t.status === 'settled' ? 'settled' : t.status === 'missing' ? 'missing' : 'pending'] += t.amount;
			if (t.status === 'missing') missingList.push(t);
		}
		if (t.source === 'user') {
			live.moneyIn++;
			live.collected += t.amount;
			if (ch === 'paytm') live.paytm += t.amount;
			if (ch !== 'cash') live.digital += t.amount;
		}
	}

	const spendMap = {};
	let creditGiven = 0;
	for (const t of win) {
		if (t.type === 'expense') { const c = CATEGORIES.includes(t.category) ? t.category : 'other'; spendMap[c] = (spendMap[c] || 0) + t.amount; }
		if (t.type === 'udhaar_given') creditGiven += t.amount;
	}
	const spend = Object.entries(spendMap).map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
	if (creditGiven) spend.push({ category: 'credit', amount: creditGiven });
	const digital = tot.paytm + tot.otherUpi + tot.card;
	const share1 = digital ? Math.round((tot.paytm / digital) * 1000) / 10 : 0;
	const share = Math.round(share1);
	// share excluding what the merchant added in the app, so we can show the movement
	const seedTot = { paytm: 0, other: 0, card: 0 };
	for (const t of win) {
		if (t.source === 'user' || !MONEY_IN.includes(t.type)) continue;
		if (t.channel === 'paytm') seedTot.paytm += t.amount;
		else if (t.channel === 'other_upi') seedTot.other += t.amount;
		else if (t.channel === 'card') seedTot.card += t.amount;
	}
	const seedDigital = seedTot.paytm + seedTot.other + seedTot.card;
	const baseShare1 = seedDigital ? Math.round((seedTot.paytm / seedDigital) * 1000) / 10 : 0;

	// forecast: weekday-average net cash flow from the 30 days of transactions, next 14 days
	const byWk = Array.from({ length: 7 }, () => []);
	for (const [date, v] of Object.entries(daily)) {
		const [y, m, dd] = date.split('-').map(Number);
		byWk[new Date(y, m - 1, dd).getDay()].push(v.cash + v.paytm + v.other_upi + v.card - v.expense);
	}
	const avgWk = byWk.map((a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0));
	let bal = START_BALANCE + netOf(txns);
	const forecast = [];
	for (let i = 1; i <= 14; i++) {
		const d = addDays(today, i);
		const lump = i % 7 === 5 ? -WEEKLY_SUPPLIER_PAYMENT : 0;
		bal += avgWk[d.getDay()] + lump;
		forecast.push({ date: dayStr(d), balance: Math.round(bal) });
	}
	const shortfall = forecast.find((f) => f.balance < SAFETY_BALANCE) || null;

	// value delivered: all derived from the transactions (hourly rate is the one assumption)
	const RATE = 150;
	const userEntries = txns.filter((t) => t.source === 'user').length;
	const seedCount = win.length - win.filter((t) => t.source === 'user').length;
	const valueTime = Math.round(((seedCount * 0.75 + userEntries * 3) / 60) * RATE); // auto-matched txn 45s, voice entry 3 min of bookkeeping
	const duesRecovered = Math.round(recovered * 0.12); // 12% of recovered dues credited to Munim reminders
	const valueAvoided = Math.floor(WINDOW_DAYS / 7) * 150; // assumption: one avoided late-payment penalty (Rs 150) per week of warnings
	const valueTotal = valueTime + duesRecovered + valueAvoided;
	const liveValue = Math.round(((userEntries * 3) / 60) * RATE + live.recovered * 0.12);

	const limitFor = (sharePct) => Math.round(((digital * sharePct) / 100) * 1.4 / 1000) * 1000;
	const credit = {
		current: limitFor(share),
		sharePct: share,
		atShare: [50, 65, 80].map((p) => ({ share: p, limit: limitFor(p) })),
	};

	const recon = {
		missingCount: missingList.length,
		missingAmt: rec.paytm.missing,
		firstMissing: missingList.map((t) => t.date).sort()[0] || null,
		pendingCount: win.filter((t) => t.status === 'pending').length,
		rows: [
			{ ch: 'paytm', ...rec.paytm },
			{ ch: 'card', ...rec.card },
		],
	};

	return {
		merchant,
		windowDays: WINDOW_DAYS,
		txnCount: win.length,
		totals: { cash: tot.cash, paytm: tot.paytm, otherUpi: tot.otherUpi, card: tot.card, digital },
		share,
		share1,
		shareDelta: Math.round((share1 - baseShare1) * 10) / 10,
		mdr: { all: Math.round(mdrAll), paytm: Math.round(mdrPaytm) },
		value: { time: valueTime, duesRecovered, avoided: valueAvoided, total: valueTotal },
		recon,
		live: { entries: live.entries, moneyIn: live.moneyIn, paytm: live.paytm, digital: live.digital, mdr: Math.round(live.mdr), value: liveValue, collected: live.collected },
		forecast,
		shortfall,
		credit,
		daily: Object.entries(daily).map(([date, v]) => ({ date, ...v })),
		balances: balances(),
		spend,
	};
}

export function listTxns({ filter = 'all', q = '', page = 1, size = 20 } = {}) {
	const win = windowTxns();
	const match = (t) => {
		if (filter === 'expense' && t.type !== 'expense') return false;
		if (filter === 'udhaar' && t.type !== 'udhaar_given' && t.type !== 'payment_received') return false;
		if (CHANNELS.includes(filter) && t.channel !== filter) return false;
		if (filter === 'pending' && t.status !== 'pending' && t.status !== 'missing') return false;
		if (q && !`${t.party} ${t.amount}`.toLowerCase().includes(q.toLowerCase())) return false;
		return true;
	};
	const all = win.filter(match).sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
	const pages = Math.max(1, Math.ceil(all.length / size));
	const p = Math.min(Math.max(1, page), pages);
	const rows = all.slice((p - 1) * size, p * size).map((t) => ({ ...t, mdr: isUpi(t.channel) && MONEY_IN.includes(t.type) ? Math.round(mdrTxn(t.amount) * 100) / 100 : 0 }));
	return { rows, total: all.length, page: p, pages };
}

export function addTxn(e) {
	const channel = MONEY_IN.includes(e.type) ? (CHANNELS.includes(e.channel) ? e.channel : 'cash') : null;
	const now = new Date();
	const t = {
		id: nextId++, date: dayStr(now), time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, type: e.type, party: e.party || 'Walk-in',
		amount: Number(e.amount), channel, category: e.type === 'expense' ? (CATEGORIES.includes(e.category) ? e.category : 'other') : null, note: String(e.note || '').slice(0, 120), status: channel === 'paytm' || channel === 'card' ? 'pending' : 'settled', source: 'user',
	};
	txns.push(t);
	return t;
}

export function removeTxn(id) {
	const i = txns.findIndex((t) => t.id === id);
	if (i === -1) return false;
	txns.splice(i, 1);
	return true;
}

// Demo actions
export const settlePending = () => { for (const t of txns) if (t.status === 'pending') t.status = 'settled'; };
export const resolveMissing = () => { for (const t of txns) if (t.status === 'missing') t.status = 'pending'; };
