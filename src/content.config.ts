// コンテンツコレクションの定義（NEWS の Markdown と src/data/ の YAML）
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { yamlLoader } from './lib/yaml-loader';

// NEWS のカテゴリ一覧（カテゴリを増やすときはここに追加する）
export const NEWS_CATEGORIES = ['お知らせ', '配信予定', 'グッズ', 'コラボ'] as const;

/** "2024-04-01" 形式の日付 */
const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日付は "YYYY-MM-DD" 形式で書いてください');
/** 名前＋SNSリンク（主催者・チームメンバー・絵師など） */
const person = z.object({ name: z.string(), url: z.url().optional() });

// NEWS 記事：src/content/news/ の Markdown（1記事1ファイル、ファイル名が URL になる）
const news = defineCollection({
	loader: glob({ pattern: '**/*.md', base: './src/content/news' }),
	schema: z.object({
		title: z.string(),
		date: z.coerce.date(),
		category: z.enum(NEWS_CATEGORIES),
		/** SNS でシェアされたときの説明文（OGP）。省略時はサイトの説明文 */
		description: z.string().optional(),
	}),
});

// サイト共通設定：src/data/site.yaml
const site = defineCollection({
	loader: yamlLoader('src/data/site.yaml', { mode: 'single' }),
	schema: z.object({
		name: z.string(),
		shortName: z.string(),
		description: z.string(),
		disclaimer: z.string(),
		copyright: z.string(),
		contactFormUrl: z.url(),
	}),
});

// ライバーのプロフィール：src/data/profile.yaml
const labelValue = z.object({ label: z.string(), value: z.string() });
const credit = z.object({ name: z.string(), role: z.string().optional() });
const profile = defineCollection({
	loader: yamlLoader('src/data/profile.yaml', { mode: 'single' }),
	schema: z
		.object({
			name: z.string(),
			height: z.string(),
			birthday: z.string().regex(/^\d{2}-\d{2}$/, '誕生日は "MM-DD" 形式で書いてください'),
			anniversary: z.string().regex(/^\d{2}-\d{2}$/, '周年記念日は "MM-DD" 形式で書いてください'),
			debut: dateString,
			intro: z.string(),
			official_profile: z.url(),
			/** 最初に表示する衣装の id */
			initial_outfit: z.string(),
			outfits: z
				.array(
					z.object({
						id: z.string(),
						name: z.string(),
						released: dateString,
						/** お披露目を告知した X のポスト */
						x_post: z.url().optional(),
						/** お披露目配信 */
						debut_stream: z.url().optional(),
						/** イラスト・Live2D の担当者（name は creators のキー。role は「デザイン」などの補足） */
						illustration: z.array(credit).min(1),
						live2d: z.array(credit).default([]),
						/** 補足（リニューアルなど） */
						note: z.string().optional(),
						/** src/assets/ からの相対パス（例：outfits/1st.png） */
						image: z.string(),
					}),
				)
				.min(1),
			/** 所属事務所（HOME のアイコンのリンク先。ロゴ画像は使わない） */
			agency: z.object({ name: z.string(), url: z.url() }),
			/** 衣装の担当者の X アカウント（名前 → URL） */
			creators: z.record(z.string(), z.url()).default({}),
			sns: z.array(
				z.object({
					service: z.enum(['youtube', 'twitch', 'x', 'tiktok', 'instagram', 'other']),
					/** ABOUT での表示名（省略時はサービス名。指定時はアイコンの隣にこの名前だけを出す） */
					label: z.string().optional(),
					id: z.string(),
					url: z.url(),
					/** true なら ABOUT だけに出す（ヘッダー・フッターには出さない） */
					about_only: z.boolean().default(false),
				}),
			),
			live_check: z.object({
				youtube_channel_id: z.string().optional(),
				twitch_login: z.string().optional(),
			}),
			/** ファンマーク（基本情報に表示） */
			fan_mark: z.string().optional(),
			tags: z.array(labelValue).default([]),
			/** その他の項目（url があればリンクにする） */
			extras: z.array(labelValue.extend({ url: z.url().optional() })).default([]),
			games: z
				.array(
					z.object({
						title: z.string(),
						description: z.string(),
						details: z.array(labelValue).default([]),
					}),
				)
				.default([]),
			other_games: z.array(z.string()).default([]),
			ambassador: z
				.object({
					title: z.string(),
					description: z.string(),
					url: z.url(),
					url_label: z.string(),
					members: z.array(
						z.object({
							year: z.number().int(),
							names: z.array(z.union([z.string(), person])),
						}),
					),
				})
				.optional(),
		})
		.refine((p) => p.outfits.some((o) => o.id === p.initial_outfit), {
			message: 'initial_outfit には outfits の id のどれかを書いてください',
		}),
});

// 年表：src/data/history.yaml
const history = defineCollection({
	loader: yamlLoader('src/data/history.yaml', { mode: 'list' }),
	schema: z.object({
		date: dateString,
		title: z.string(),
		text: z.string(),
		/** 元配信（配信タイトルとURL。押すと配信ページへ移動する） */
		streams: z.array(z.object({ title: z.string(), url: z.url() })).default([]),
		/** achievements.yaml の id（実績でなければ null） */
		achievement: z.string().nullable().default(null),
	}),
});

// 実績：src/data/achievements.yaml
const achievements = defineCollection({
	loader: yamlLoader('src/data/achievements.yaml', { mode: 'list' }),
	schema: z.object({
		id: z.string().regex(/^[a-z0-9-]+$/, 'id は英小文字・数字・ハイフンで書いてください'),
		title: z.string(),
		datetime: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/, '日時は "YYYY-MM-DDTHH:MM" 形式で書いてください'),
		category: z.string(),
		result: z.string().optional(),
		organizers: z.array(person).min(1),
		team: z.array(person).default([]),
		streams: z.array(z.object({ label: z.string(), url: z.url() })).default([]),
		description: z.string().optional(),
	}),
});

// 制作クレジット：src/data/credits.yaml
const credits = defineCollection({
	loader: yamlLoader('src/data/credits.yaml', { mode: 'list' }),
	schema: z.object({
		name: z.string(),
		role: z.string(),
		url: z.url().optional(),
	}),
});

// HOME の設定：src/data/home.yaml
const home = defineCollection({
	loader: yamlLoader('src/data/home.yaml', { mode: 'single' }),
	schema: z.object({
		/** 配信状況アイコンの画像（src/assets/ からの相対パス） */
		live_icon: z.string(),
		/** カルーセルが入れ替わるまでの秒数 */
		carousel_interval: z.number().positive().default(6),
		carousel: z
			.array(
				z.object({
					label: z.string().optional(),
					title: z.string(),
					text: z.string().optional(),
					image: z.string().optional(),
					url: z.string().optional(),
				}),
			)
			.min(1),
	}),
});

// MUSIC：src/data/music.yaml
const youtubeUrl = z
	.url()
	.refine((u) => /^https:\/\/(www\.youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{11}/.test(u), {
		message: 'url は YouTube の動画 URL（https://www.youtube.com/watch?v=… または https://youtu.be/…）で書いてください',
	});
const music = defineCollection({
	loader: yamlLoader('src/data/music.yaml', { mode: 'list' }),
	schema: z.object({
		title: z.string(),
		url: youtubeUrl,
		performers: z.array(person).min(1),
	}),
});

export const collections = { news, site, profile, history, achievements, credits, home, music };
