// The server injects its provider. The browser runs the deterministic planner only.
export type Generate = typeof import('@/lib/llm/router').generateStructuredJson
export const localOnly: Generate = async () => ({data:null,providerUsed:'Waydrift local planner',attempts:0})
