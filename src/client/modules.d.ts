// wrangler.jsonc の rules で *.client.js は文字列(Text モジュール)として読み込む
declare module "*.client.js" {
  const text: string;
  export default text;
}
