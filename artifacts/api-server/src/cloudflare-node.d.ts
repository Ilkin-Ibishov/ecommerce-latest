// Types for the one Workers runtime module worker.ts uses (no @cloudflare/workers-types dependency for one function).
declare module "cloudflare:node" {
  export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}
