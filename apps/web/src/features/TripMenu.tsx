import { useLocation, useNavigate, useParams } from "@tanstack/react-router";
import { Menu, type MenuItem } from "../components/index.ts";
import { useSignOut } from "./SignOut.tsx";

/** The top bar's menu: what belongs to the Trip, then what belongs to you. */
export function TripMenu({ tripId, inboxCount }: { tripId: string; inboxCount: number }) {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (l) => l.pathname });
  const params = { tripId };
  return (
    <AppMenu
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
          current: pathname.endsWith("/settings"),
          onSelect: () => void navigate({ to: "/trips/$tripId/settings", params }),
        },
      ]}
    />
  );
}

/** What belongs to you, on every page; `items` come before it. */
export function AppMenu({ items = [] }: { items?: MenuItem[] }) {
  const navigate = useNavigate();
  const { tripId } = useParams({ strict: false });
  const pathname = useLocation({ select: (l) => l.pathname });
  const signOut = useSignOut();
  return (
    <>
      <Menu
        label="Menu"
        icon="menu"
        size={22}
        items={[
          ...items,
          {
            id: "trips",
            label: "All Trips",
            icon: "luggage",
            separated: items.length > 0,
            current: pathname === "/",
            onSelect: () => void navigate({ to: "/" }),
          },
          {
            id: "allIdeas",
            label: "All Ideas",
            icon: "lightbulb",
            current: pathname === "/ideas",
            onSelect: () => void navigate({ to: "/ideas" }),
          },
          {
            id: "settings",
            label: "Settings",
            icon: "settings",
            current: pathname === "/settings",
            onSelect: () => void navigate({ to: "/settings", search: { from: tripId } }),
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
