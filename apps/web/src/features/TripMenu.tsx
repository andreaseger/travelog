import { useLocation, useNavigate } from "@tanstack/react-router";
import { Menu } from "../components/index.ts";
import { useSignOut } from "./SignOut.tsx";

/** The top bar's menu: what belongs to the Trip, then what belongs to you. */
export function TripMenu({ tripId, inboxCount }: { tripId: string; inboxCount: number }) {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (l) => l.pathname });
  const signOut = useSignOut();
  const params = { tripId };
  return (
    <>
      <Menu
        label="Menu"
        icon="menu"
        size={22}
        items={[
          {
            id: "inbox",
            label: "Inbox",
            icon: "inbox",
            count: inboxCount,
            current: pathname.endsWith("/inbox"),
            onSelect: () => void navigate({ to: "/trips/$tripId/inbox", params }),
          },
          {
            id: "share",
            label: "Share this Trip",
            icon: "group",
            onSelect: () => void navigate({ to: "/trips/$tripId/settings", params, hash: "share" }),
          },
          {
            id: "tripSettings",
            label: "Trip settings",
            icon: "edit_note",
            current: pathname.startsWith("/trips/") && pathname.endsWith("/settings"),
            onSelect: () => void navigate({ to: "/trips/$tripId/settings", params }),
          },
          {
            id: "trips",
            label: "All Trips",
            icon: "luggage",
            separated: true,
            onSelect: () => void navigate({ to: "/" }),
          },
          {
            id: "settings",
            label: "Settings",
            icon: "settings",
            onSelect: () => void navigate({ to: "/settings" }),
          },
          {
            id: "signOut",
            label: "Sign out",
            icon: "logout",
            separated: true,
            disabled: signOut.busy,
            onSelect: signOut.signOut,
          },
        ]}
      />
      {signOut.dialog}
    </>
  );
}
