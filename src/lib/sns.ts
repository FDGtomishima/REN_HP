// SNS の表示名と、ヘッダー・フッターに出すアカウントの選び方

export const SNS_LABELS: Record<string, string> = {
	youtube: 'YouTube',
	twitch: 'Twitch',
	x: 'X',
	tiktok: 'TikTok',
	instagram: 'Instagram',
	other: 'Link',
};

/** ヘッダー・フッターにアイコンで並べるサービス（この順で表示） */
const HEADER_SERVICES = ['x', 'youtube', 'twitch'];

/** profile.yaml の SNS から、ヘッダー・フッター用のもの（X・YouTube・Twitch）を順に取り出す */
export function pickHeaderSns<T extends { service: string; about_only?: boolean }>(sns: T[]) {
	// サブアカウントなど ABOUT だけに出すものは除く
	return HEADER_SERVICES.flatMap((service) => sns.filter((s) => s.service === service && !s.about_only));
}
