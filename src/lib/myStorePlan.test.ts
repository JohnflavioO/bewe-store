import { describe, expect, it } from "vitest";
import { planAlert, type MyStorePlan } from "./myStorePlan";

const NOW = new Date("2026-12-10T12:00:00Z").getTime();
const base: MyStorePlan = {
  store_id: "x",
  store_name: "Loja",
  store_slug: "loja",
  plan_name: "Essencial",
  price_monthly: 59.9,
  max_products: 50,
  products: 3,
  subscription_status: "active",
  trial_ends_at: null,
  current_period_end: null,
};
const inDays = (d: number) => new Date(NOW + d * 86_400_000).toISOString();

describe("planAlert", () => {
  it("não avisa quando está em dia, em cortesia ou com teste longe do fim", () => {
    expect(planAlert(base, NOW)).toBeNull();
    expect(planAlert({ ...base, subscription_status: "courtesy" }, NOW)).toBeNull();
    expect(
      planAlert({ ...base, subscription_status: "trialing", trial_ends_at: inDays(10) }, NOW),
    ).toBeNull();
    expect(planAlert(null, NOW)).toBeNull();
  });

  it("avisa teste acabando, teste vencido, atraso e cancelamento", () => {
    expect(
      planAlert({ ...base, subscription_status: "trialing", trial_ends_at: inDays(3) }, NOW),
    ).toEqual({ tone: "warn", text: "Seu teste grátis termina em 3 dias." });
    expect(
      planAlert({ ...base, subscription_status: "trialing", trial_ends_at: inDays(-2) }, NOW)?.tone,
    ).toBe("danger");
    expect(planAlert({ ...base, subscription_status: "past_due" }, NOW)?.tone).toBe("danger");
    expect(planAlert({ ...base, subscription_status: "canceled" }, NOW)?.tone).toBe("danger");
  });
});
