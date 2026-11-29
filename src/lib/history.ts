// HISTORY の年（YEAR1・YEAR2…）と月の区切りの計算
// デビュー日（10月18日）を起点に1年ごとに区切り、その中を月ごと（10月→翌年9月）に分けて年表の各項目を振り分ける

/** "YYYY-MM-DD" から k 年後の日付文字列 */
function addYears(date: string, years: number) {
	const [y, m, d] = date.split('-');
	return `${Number(y) + years}-${m}-${d}`;
}

/** デビュー日から数えて、その日付が何年目に入るか（デビュー～1周年 = 0 → YEAR1） */
export function periodIndexOf(debut: string, date: string) {
	const years = Number(date.slice(0, 4)) - Number(debut.slice(0, 4));
	// 月日が記念日より前なら、まだその年の周年を迎えていない
	return date.slice(5) < debut.slice(5) ? years - 1 : years;
}

export interface Month<T> {
	/** 西暦 */
	year: number;
	/** 月（1〜12） */
	month: number;
	/** その月の初日（"YYYY-MM-01"。未来の月の判定用） */
	first: string;
	items: T[];
}

export interface Period<T> {
	index: number;
	/** 表示名（YEAR1・YEAR2…） */
	label: string;
	/** 期間の開始日（この日を含む） */
	start: string;
	/** 期間の終了日（この日を含まない＝次の周年） */
	end: string;
	/**
	 * 月ごとの項目（開始月から12か月）。
	 * 終了月（例：10月1日〜17日）の項目がある場合だけ、最後に13個目の月として加える
	 */
	months: Month<T>[];
	items: T[];
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 年表の項目を年・月ごとに振り分ける。
 * 現在の年の次の年まで作り、まだ来ていない期間は items が空になる（Coming Soon 表示用）。
 */
export function groupByPeriod<T extends { date: string }>(debut: string, items: T[], today: string) {
	const current = Math.max(0, periodIndexOf(debut, today));
	const last = Math.max(current + 1, ...items.map((i) => periodIndexOf(debut, i.date)));
	const startMonth = Number(debut.slice(5, 7));

	const periods: Period<T>[] = [];
	for (let k = 0; k <= last; k++) {
		const start = addYears(debut, k);
		const startYear = Number(start.slice(0, 4));
		const periodItems = items
			.filter((i) => periodIndexOf(debut, i.date) === k)
			.sort((a, b) => a.date.localeCompare(b.date));

		// 開始月から13か月分の枠を用意し、最後の枠（翌年の開始月）は項目があるときだけ残す
		const months: Month<T>[] = Array.from({ length: 13 }, (_, i) => {
			const month = ((startMonth - 1 + i) % 12) + 1;
			const year = startYear + Math.floor((startMonth - 1 + i) / 12);
			return { year, month, first: `${year}-${pad(month)}-01`, items: [] };
		});
		for (const item of periodItems) {
			const y = Number(item.date.slice(0, 4));
			const m = Number(item.date.slice(5, 7));
			months[(y - startYear) * 12 + (m - startMonth)].items.push(item);
		}
		if (months[12].items.length === 0) months.pop();

		periods.push({
			index: k,
			label: `YEAR${k + 1}`,
			start,
			end: addYears(debut, k + 1),
			months,
			items: periodItems,
		});
	}
	return { periods, current };
}

/** 今日の日付（"YYYY-MM-DD"、日本時間） */
export function todayInJapan() {
	return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
}
