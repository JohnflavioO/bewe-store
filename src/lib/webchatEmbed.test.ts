// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { installWebchat, isWebchatHiddenPath, parseWebchatEmbed } from "./webchatEmbed";

const SNIPPET = `<!-- Tendidesk -->
<div id="td-chat"></div>
<script>window.TDESK = { token: "abc123" };</script>
<script src="https://cdn.tendidesk.com/widget.js" async data-token="abc123"></script>`;

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("parseWebchatEmbed", () => {
  it("aceita o código típico de um webchat (contêiner, configuração e script https)", () => {
    const parsed = parseWebchatEmbed(SNIPPET);
    expect(parsed.errors).toEqual([]);
    expect(parsed.scripts).toHaveLength(2);
    expect(parsed.scripts[1]?.src).toBe("https://cdn.tendidesk.com/widget.js");
    expect(parsed.hosts).toEqual(["cdn.tendidesk.com"]);
    expect(parsed.containers).toEqual([{ tag: "div", attributes: [["id", "td-chat"]] }]);
  });

  it("recusa script sem https, tags estranhas, texto solto e atributos de evento", () => {
    expect(parseWebchatEmbed(`<script src="http://x.com/a.js"></script>`).errors[0]).toMatch(
      /https/,
    );
    expect(parseWebchatEmbed(`<script src="//x.com/a.js"></script>`).errors).toEqual([]);
    expect(parseWebchatEmbed(`<iframe src="https://x.com"></iframe>`).errors[0]).toMatch(/iframe/);
    expect(
      parseWebchatEmbed(`cole aqui <script src="https://x.com/a.js"></script>`).errors[0],
    ).toMatch(/texto solto/);
    expect(
      parseWebchatEmbed(`<div onclick="alert(1)"></div><script src="https://x.com/a.js"></script>`)
        .errors[0],
    ).toMatch(/onclick/);
  });

  it("pede um script quando o código não tem nenhum", () => {
    expect(parseWebchatEmbed("<div></div>").errors[0]).toMatch(/Nenhum <script>/);
    expect(parseWebchatEmbed("   ").errors).toEqual([]);
  });
});

describe("installWebchat", () => {
  it("cria scripts executáveis uma única vez", () => {
    const parsed = parseWebchatEmbed(SNIPPET);
    expect(installWebchat(parsed)).toBe(true);
    expect(installWebchat(parsed)).toBe(false);
    const scripts = document.body.querySelectorAll("script[data-bewe-webchat]");
    expect(scripts).toHaveLength(2);
    expect((scripts[1] as HTMLScriptElement).src).toBe("https://cdn.tendidesk.com/widget.js");
    expect(scripts[1]?.getAttribute("data-token")).toBe("abc123");
    expect(document.getElementById("td-chat")).not.toBeNull();
  });

  it("não instala código com erro", () => {
    expect(installWebchat(parseWebchatEmbed(`<iframe></iframe>`))).toBe(false);
    expect(document.body.children).toHaveLength(0);
  });
});

describe("isWebchatHiddenPath", () => {
  it("esconde só no painel administrativo", () => {
    expect(isWebchatHiddenPath("/admin")).toBe(true);
    expect(isWebchatHiddenPath("/admin/banners")).toBe(true);
    expect(isWebchatHiddenPath("/admin-login")).toBe(true);
    expect(isWebchatHiddenPath("/")).toBe(false);
    expect(isWebchatHiddenPath("/produto/x")).toBe(false);
    expect(isWebchatHiddenPath("/administrador")).toBe(false);
  });
});
