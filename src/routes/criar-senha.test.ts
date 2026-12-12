import { describe, expect, it } from "vitest";
import { readInviteLink } from "./criar-senha";

describe("readInviteLink", () => {
  it("lê o código do convite do endereço", () => {
    expect(readInviteLink({ search: "?token_hash=abc&type=invite", hash: "" })).toEqual({
      kind: "token",
      tokenHash: "abc",
    });
  });
  it("lê a sessão dos links antigos", () => {
    expect(
      readInviteLink({ search: "", hash: "#access_token=a&refresh_token=r&type=invite" }),
    ).toEqual({ kind: "session", accessToken: "a", refreshToken: "r" });
  });
  it("sem convite no endereço", () => {
    expect(readInviteLink({ search: "", hash: "" })).toBeNull();
  });
});
