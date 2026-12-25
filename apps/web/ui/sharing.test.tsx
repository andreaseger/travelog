import { screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "bun:test";
import { demoTrip, eventually } from "./app.tsx";

test("the Owner invites a Co-editor by email, and withdraws the invite", async () => {
  const { user, trip, open, call } = await demoTrip();
  await open(`${trip}/settings`);
  await user.type(await screen.findByLabelText("Invite a Co-editor by email"), "kim@example.com");
  await user.click(screen.getByRole("button", { name: "Invite" }));
  const people = screen.getByRole("list", { name: "People with access" });
  await waitFor(() => expect(people.textContent).toMatch(/kim@example\.com.*Invited/));

  await user.click(within(people).getByRole("button", { name: "Withdraw the invite for kim@example.com" }));
  await waitFor(() => expect(people.textContent).not.toContain("kim@example.com"));
  await eventually(async () => (await call("GET", `${trip}/sharing`)).invites, []);
});
