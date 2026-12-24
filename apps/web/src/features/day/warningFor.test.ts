import { expect, test } from "vite-plus/test";
import type { DayPlan, PlanItem } from "../../data/day.ts";
import { warningFor } from "./DayPlanList.tsx";
import { formatDuration } from "./plan.ts";

test("a Visit outside the opening hours still says that you arrive late", () => {
  const item = { key: "a", anchor: "08:00", hoursProblem: "Closed at 08:00" } as PlanItem;
  const plan = { warnings: [{ kind: "lateForAnchor", key: "a", minutes: 20 }] } as DayPlan;
  expect(warningFor(plan, item)).toBe(
    `Closed at 08:00 · Arrives ${formatDuration(20)} late for the 08:00 Anchor`,
  );
  expect(warningFor(plan, { ...item, hoursProblem: null } as PlanItem)).toBe(
    `Arrives ${formatDuration(20)} late for the 08:00 Anchor`,
  );
  expect(warningFor({ warnings: [] as DayPlan["warnings"] } as DayPlan, item)).toBe("Closed at 08:00");
  expect(warningFor(plan, { key: "b" } as PlanItem)).toBeUndefined();
});
