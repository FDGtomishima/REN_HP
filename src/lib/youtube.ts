// YouTube の動画 URL から動画 ID とサムネイルを取り出す

/** https://www.youtube.com/watch?v=ID / https://youtu.be/ID から ID を取り出す */
export function youtubeId(url: string) {
	const u = new URL(url);
	const id = u.hostname === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v');
	if (!id) throw new Error(`YouTube の動画 ID を読み取れません：${url}`);
	return id;
}

/** 動画のサムネイル画像（480×360） */
export function youtubeThumbnail(url: string) {
	return `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId(url))}/hqdefault.jpg`;
}
