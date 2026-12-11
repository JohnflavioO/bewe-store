/**
 * Domínios do projeto na Vercel (API REST). Só roda no servidor: usa a chave VERCEL_API_TOKEN,
 * que nunca vai para o navegador.
 * Variáveis: VERCEL_API_TOKEN, VERCEL_PROJECT_ID e, se o projeto for de uma equipe, VERCEL_TEAM_ID.
 */

const API = "https://api.vercel.com";

export type VercelConfig = { token: string; projectId: string; teamId: string };

export function vercelConfig(): VercelConfig | null {
  const token = process.env["VERCEL_API_TOKEN"] ?? "";
  const projectId = process.env["VERCEL_PROJECT_ID"] ?? "";
  const teamId = process.env["VERCEL_TEAM_ID"] ?? "";
  return token && projectId ? { token, projectId, teamId } : null;
}

/** Registro TXT pedido pela Vercel quando o domínio já foi usado em outra conta. */
export type VerificationRecord = { type: string; domain: string; value: string };

export type HostStatus = {
  name: string;
  /** A Vercel confirmou que o domínio pode ser usado neste projeto. */
  verified: boolean;
  /** O DNS ainda não aponta para a Vercel. */
  misconfigured: boolean;
  verification: VerificationRecord[];
};

export class VercelError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

async function call<T>(cfg: VercelConfig, method: string, path: string, body?: object): Promise<T> {
  const url = new URL(API + path);
  if (cfg.teamId) url.searchParams.set("teamId", cfg.teamId);
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : null,
  });
  const json = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };
  if (!res.ok)
    throw new VercelError(
      json.error?.message ?? `Vercel respondeu ${res.status}`,
      res.status,
      json.error?.code ?? "",
    );
  return json as T;
}

type ProjectDomain = {
  name: string;
  verified: boolean;
  verification?: VerificationRecord[];
};

const project = (cfg: VercelConfig) => `/projects/${encodeURIComponent(cfg.projectId)}/domains`;

/** Adiciona o domínio ao projeto; "redirectTo" faz o www levar ao domínio principal. */
export async function addDomain(cfg: VercelConfig, name: string, redirectTo?: string) {
  try {
    await call(cfg, "POST", `/v10${project(cfg)}`, {
      name,
      ...(redirectTo ? { redirect: redirectTo, redirectStatusCode: 308 } : {}),
    });
  } catch (err) {
    // Já está neste projeto: segue normalmente.
    if (err instanceof VercelError && err.code === "domain_already_in_use") {
      const existing = await call<ProjectDomain>(cfg, "GET", `/v9${project(cfg)}/${name}`).catch(
        () => null,
      );
      if (existing) return;
    }
    throw err;
  }
}

export async function removeDomain(cfg: VercelConfig, name: string) {
  try {
    await call(cfg, "DELETE", `/v9${project(cfg)}/${encodeURIComponent(name)}`);
  } catch (err) {
    if (err instanceof VercelError && err.status === 404) return;
    throw err;
  }
}

/** Pede à Vercel para conferir de novo e devolve a situação do domínio. */
export async function hostStatus(cfg: VercelConfig, name: string): Promise<HostStatus> {
  const path = `/v9${project(cfg)}/${encodeURIComponent(name)}`;
  let domain: ProjectDomain;
  try {
    domain = await call<ProjectDomain>(cfg, "GET", path);
    if (!domain.verified)
      domain = await call<ProjectDomain>(cfg, "POST", `${path}/verify`).catch(() => domain);
  } catch (err) {
    if (err instanceof VercelError && err.status === 404)
      return { name, verified: false, misconfigured: true, verification: [] };
    throw err;
  }
  const config = await call<{ misconfigured?: boolean }>(
    cfg,
    "GET",
    `/v6/domains/${encodeURIComponent(name)}/config`,
  ).catch(() => ({ misconfigured: true }));
  return {
    name,
    verified: domain.verified,
    misconfigured: config.misconfigured !== false,
    verification: domain.verification ?? [],
  };
}
