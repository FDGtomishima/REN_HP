// サイト全体を配信する Cloudflare Worker
// - 静的ファイル（Astro のビルド結果 dist/）は Workers の静的アセット配信がそのまま返す（このコードは通らない）
// - /api/live：配信中かどうかを KV から読んで返す（HOME の配信状況アイコンが読む）
// - 定期実行（Cron Trigger）：YouTube と Twitch の配信状態を調べて KV に保存する
//
// 外部 API への問い合わせは定期実行の中だけで行い、閲覧者が増えても回数は変わらない。
// API キーなどは Worker のシークレットに置き、コードには書かない。

import { parse } from 'yaml';
// 配信の確認先（YouTube チャンネル・Twitch のログイン名）はプロフィールと同じファイルから読む
import profileYaml from '../src/data/profile.yaml';

interface Env {
	/** 静的アセット（dist/） */
	ASSETS: Fetcher;
	/** 配信状況の保存先 */
	LIVE: KVNamespace;
	/** シークレット：YouTube Data API のキー */
	YOUTUBE_API_KEY?: string;
	/** シークレット：Twitch のアプリのクライアント ID と秘密鍵 */
	TWITCH_CLIENT_ID?: string;
	TWITCH_CLIENT_SECRET?: string;
}

type Platform = 'youtube' | 'twitch';

/** /api/live が返す内容（HOME の画面側と同じ形） */
type LiveStatus = { live: true; platform: Platform; url: string; title?: string } | { live: false };

/** KV のキー */
const KEY_STATUS = 'status';
const KEY_TWITCH_TOKEN = 'twitch-token';
const KEY_YOUTUBE_CHANNEL = 'youtube-channel-id';

/** /api/live の結果をキャッシュする秒数（KV の読み取りと Worker の実行回数を抑える） */
const API_CACHE_SECONDS = 60;

// ---------- 設定（profile.yaml） ----------

interface LiveConfig {
	/** "UC" で始まるチャンネル ID。未設定なら youtubeHandle から調べる */
	youtubeChannelId?: string;
	/** "@ren_kisaragi__" のようなハンドル（profile.yaml の SNS の YouTube の id） */
	youtubeHandle?: string;
	twitchLogin?: string;
}

function readConfig(): LiveConfig {
	const profile = parse(profileYaml) as {
		sns?: { service: string; id?: string }[];
		live_check?: { youtube_channel_id?: string; twitch_login?: string };
	};
	const channelId = profile.live_check?.youtube_channel_id;
	return {
		// "UC" ＋22文字の正しい形のときだけ使う（ダミー値は無視してハンドルから調べる）
		youtubeChannelId: channelId && /^UC[\w-]{22}$/.test(channelId) ? channelId : undefined,
		youtubeHandle: profile.sns?.find((s) => s.service === 'youtube')?.id,
		twitchLogin: profile.live_check?.twitch_login,
	};
}

// ---------- YouTube ----------

/** ハンドルからチャンネル ID を調べる（1回調べたら KV に保存して使い回す） */
async function resolveYoutubeChannelId(env: Env, config: LiveConfig, apiKey: string) {
	if (config.youtubeChannelId) return config.youtubeChannelId;
	const cached = await env.LIVE.get(KEY_YOUTUBE_CHANNEL);
	if (cached) return cached;
	if (!config.youtubeHandle) throw new Error('YouTube のチャンネル ID もハンドルも設定されていません');

	const url = new URL('https://www.googleapis.com/youtube/v3/channels');
	url.searchParams.set('part', 'id');
	url.searchParams.set('forHandle', config.youtubeHandle);
	url.searchParams.set('key', apiKey);
	const res = await fetch(url);
	if (!res.ok) throw new Error(`YouTube channels: ${res.status}`);
	const data = (await res.json()) as { items?: { id: string }[] };
	const id = data.items?.[0]?.id;
	if (!id) throw new Error(`YouTube のハンドル ${config.youtubeHandle} が見つかりません`);
	await env.LIVE.put(KEY_YOUTUBE_CHANNEL, id);
	return id;
}

/**
 * YouTube：チャンネルの RSS で最新の動画（15件）を取り、YouTube Data API でその中に配信中のものがあるか確かめる。
 * 検索 API は利用上限（クォータ）の消費が大きいので使わない（この方法は1回 1〜2 ユニット）
 */
async function checkYoutube(env: Env, config: LiveConfig): Promise<LiveStatus> {
	const apiKey = env.YOUTUBE_API_KEY;
	if (!apiKey) return { live: false };
	const channelId = await resolveYoutubeChannelId(env, config, apiKey);

	const feed = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
	if (!feed.ok) throw new Error(`YouTube RSS: ${feed.status}`);
	const xml = await feed.text();
	const ids = [...xml.matchAll(/<yt:videoId>([\w-]{11})<\/yt:videoId>/g)].map((m) => m[1]);
	if (ids.length === 0) return { live: false };

	const url = new URL('https://www.googleapis.com/youtube/v3/videos');
	url.searchParams.set('part', 'snippet,liveStreamingDetails');
	url.searchParams.set('id', ids.join(','));
	url.searchParams.set('key', apiKey);
	const res = await fetch(url);
	if (!res.ok) throw new Error(`YouTube videos: ${res.status}`);
	const data = (await res.json()) as {
		items?: {
			id: string;
			snippet?: { title?: string; liveBroadcastContent?: string };
			liveStreamingDetails?: { actualStartTime?: string; actualEndTime?: string };
		}[];
	};
	// 配信が始まっていて、まだ終わっていないもの
	const live = data.items?.find(
		(v) =>
			v.snippet?.liveBroadcastContent === 'live' &&
			v.liveStreamingDetails?.actualStartTime &&
			!v.liveStreamingDetails.actualEndTime,
	);
	return live
		? { live: true, platform: 'youtube', url: `https://www.youtube.com/watch?v=${live.id}`, title: live.snippet?.title }
		: { live: false };
}

// ---------- Twitch ----------

/** Twitch のアプリ用アクセストークン（有効期限まで KV に保存して使い回す） */
async function twitchToken(env: Env, clientId: string, clientSecret: string, refresh = false) {
	if (!refresh) {
		const cached = await env.LIVE.get(KEY_TWITCH_TOKEN);
		if (cached) return cached;
	}
	const res = await fetch('https://id.twitch.tv/oauth2/token', {
		method: 'POST',
		body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials' }),
	});
	if (!res.ok) throw new Error(`Twitch token: ${res.status}`);
	const data = (await res.json()) as { access_token: string; expires_in: number };
	// 期限の少し前に切れるように保存する（KV の最短は60秒）
	await env.LIVE.put(KEY_TWITCH_TOKEN, data.access_token, {
		expirationTtl: Math.max(60, data.expires_in - 600),
	});
	return data.access_token;
}

/** Twitch：配信状態取得 API（streams）で配信中かを確かめる */
async function checkTwitch(env: Env, config: LiveConfig): Promise<LiveStatus> {
	const { TWITCH_CLIENT_ID: clientId, TWITCH_CLIENT_SECRET: clientSecret } = env;
	const login = config.twitchLogin;
	if (!clientId || !clientSecret || !login) return { live: false };

	const request = async (token: string) =>
		fetch(`https://api.twitch.tv/helix/streams?user_login=${encodeURIComponent(login)}`, {
			headers: { 'Client-ID': clientId, Authorization: `Bearer ${token}` },
		});

	let res = await request(await twitchToken(env, clientId, clientSecret));
	// トークンが無効になっていたら取り直して1回だけやり直す
	if (res.status === 401) res = await request(await twitchToken(env, clientId, clientSecret, true));
	if (!res.ok) throw new Error(`Twitch streams: ${res.status}`);
	const data = (await res.json()) as { data?: { type?: string; title?: string }[] };
	const stream = data.data?.find((s) => s.type === 'live');
	return stream
		? { live: true, platform: 'twitch', url: `https://www.twitch.tv/${login}`, title: stream.title }
		: { live: false };
}

// ---------- 定期実行 ----------

/**
 * 両方を調べて KV に保存する。両方で配信中のときは YouTube を優先する。
 * 片方の確認に失敗しても、もう片方の結果で判定する（失敗した側は配信していない扱い）
 */
async function updateLiveStatus(env: Env) {
	const config = readConfig();
	const results = await Promise.allSettled([checkYoutube(env, config), checkTwitch(env, config)]);
	for (const r of results) {
		if (r.status === 'rejected') console.error('配信状況の確認に失敗:', r.reason);
	}
	const live = results
		.map((r) => (r.status === 'fulfilled' ? r.value : null))
		.find((s): s is LiveStatus & { live: true } => !!s?.live);
	const status: LiveStatus = live ?? { live: false };

	// KV の書き込みは無料枠で1日1,000回までなので、変わったときだけ書く
	const next = JSON.stringify(status);
	const prev = await env.LIVE.get(KEY_STATUS);
	if (prev !== next) await env.LIVE.put(KEY_STATUS, next);
}

// ---------- /api/live ----------

async function handleLiveApi(request: Request, env: Env, ctx: ExecutionContext) {
	// 同じ内容を短い間キャッシュして、KV の読み取りを減らす（独自ドメインで公開したときに効く）
	const cache = caches.default;
	const cacheKey = new Request(new URL('/api/live', request.url).toString());
	const hit = await cache.match(cacheKey);
	if (hit) return hit;

	let status: LiveStatus = { live: false };
	try {
		const stored = await env.LIVE.get(KEY_STATUS);
		if (stored) status = JSON.parse(stored) as LiveStatus;
	} catch (e) {
		// 読めないときは配信していない扱い（ページの表示には影響させない）
		console.error('/api/live の読み取りに失敗:', e);
	}
	const response = Response.json(status, {
		headers: { 'Cache-Control': `public, max-age=${API_CACHE_SECONDS}` },
	});
	ctx.waitUntil(cache.put(cacheKey, response.clone()));
	return response;
}

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url);
		if (url.pathname === '/api/live') {
			if (request.method !== 'GET' && request.method !== 'HEAD') {
				return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
			}
			return handleLiveApi(request, env, ctx);
		}
		// それ以外は静的アセット（見つからなければ 404 ページ）
		return env.ASSETS.fetch(request);
	},

	async scheduled(_controller, env, ctx) {
		ctx.waitUntil(updateLiveStatus(env));
	},
} satisfies ExportedHandler<Env>;
