// wrangler の rules(Text)で文字列として読み込むモジュール
declare module "*.client.js" {
  const src: string;
  export default src;
}
declare module "*.vendor.js" {
  const src: string;
  export default src;
}
declare module "*.css" {
  const src: string;
  export default src;
}
