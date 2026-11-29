// サイト内のページ一覧（ヘッダー・フッターのメニューで共用）
export const NAV_ITEMS = [
	{ label: 'TOP', href: '/' },
	{ label: 'ABOUT', href: '/about/' },
	{ label: 'NEWS', href: '/news/' },
	{ label: 'HISTORY', href: '/history/' },
	{ label: 'ACHIEVEMENTS', href: '/achievements/' },
	{ label: 'MUSIC', href: '/music/' },
	{ label: 'CONTACT', href: '/contact/' },
];

/** 現在のページか（NEWS 記事ページでは NEWS を現在地にする） */
export function isCurrentPath(pathname: string, href: string) {
	const path = pathname.replace(/\/?$/, '/');
	return href === '/' ? path === '/' : path.startsWith(href);
}
