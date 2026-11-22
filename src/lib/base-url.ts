/** 券の URL の基点。PUBLIC_BASE_URL があればそれ、なければリクエストの origin */
export function publicBaseUrl(env: { PUBLIC_BASE_URL?: string }, reqUrl: string): string {
  return env.PUBLIC_BASE_URL || new URL(reqUrl).origin;
}
