// wrangler.jsonc の rules で YAML ファイルを文字列として読み込むための型
declare module '*.yaml' {
	const content: string;
	export default content;
}
