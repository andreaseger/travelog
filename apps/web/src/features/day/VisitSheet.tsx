import { useState } from "react";
import { ActionRow, Button, Icon, IconButton, LinkButton, separated, Sheet } from "../../components/index.ts";
import type { DayPlan } from "../../data/day.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import type { DayContext } from "./context.ts";
import { visitName } from "./DayPlanList.tsx";
import { DayStrip } from "./MoveSheet.tsx";
import { formatDuration, isFrame, type VisitItem } from "./plan.ts";
import type { DayActions } from "./useDayActions.tsx";
import { VisitDetail } from "./VisitDetail.tsx";
import styles from "./VisitSheet.module.css";

/**
 * What to do with one entry of a Day Plan, on the phone: skip it, move it, edit it. A bottom sheet as
 * high as what is in it; Edit goes on to the Visit's details.
 */
export function VisitSheet({
  item,
  plan,
  ctx,
  actions,
  nextUp,
  edit = false,
  onClose,
}: {
  item: VisitItem;
  plan: DayPlan;
  ctx: DayContext;
  actions: DayActions;
  /** Opened from Next up, which has Navigate and Show driver itself. */
  nextUp: boolean;
  /** Opens on the Visit's details. */
  edit?: boolean;
  onClose: () => void;
}) {
  const maps = useMapLinks();
  const [editing, setEditing] = useState(edit);
  const { idea, status } = item.entry;
  const isVisit = item.kind === "visit" && !!idea;
  if (editing && isVisit)
    return (
      <Sheet title={visitName(item)} bare open onClose={onClose}>
        <VisitDetail item={item} plan={plan} ctx={ctx} actions={actions} onClose={onClose} />
      </Sheet>
    );

  const and = (act: () => void) => () => {
    onClose();
    act();
  };
  const order = plan.items.filter((i) => !isFrame(i));
  const at = order.findIndex((i) => i.key === item.key);
  const day = ctx.date === ctx.today ? "Today" : ctx.dayName(ctx.date).split(" · ")[1]!;
  return (
    <Sheet
      title={visitName(item)}
      subtitle={separated([
        `${day} ${item.arrive}${item.anchor ? ", fixed time" : ""}`,
        idea && formatDuration(item.entry.durationMin ?? idea.durationMin),
      ])}
      fit
      open
      onClose={onClose}
    >
      {idea && !nextUp && (
        <div className={styles.buttons}>
          <LinkButton size="large" {...maps.directions(idea, item.hop?.mode)}>
            Navigate
          </LinkButton>
          <Button size="large" onClick={and(() => actions.showDriver(item))}>
            Show driver
          </Button>
        </div>
      )}
      {isVisit && status === "planned" && (
        <ActionRow
          icon="redo"
          label="Skip"
          text="Stays in your Ideas"
          onClick={and(() => actions.status(item, "skipped"))}
        />
      )}
      {isVisit && status === "skipped" && (
        <ActionRow icon="undo" label="Don't skip" onClick={and(() => actions.status(item, "planned"))} />
      )}
      <section className={styles.move} aria-label="Move to another day">
        <h3 className={styles.line}>
          <Icon name="event" size={22} />
          Move to another day
        </h3>
        <DayStrip
          ctx={ctx}
          current={ctx.date}
          hours={idea?.hours}
          onPick={(date) => (onClose(), actions.moveTo(item, date))}
        />
      </section>
      {order.length > 1 && (
        <div className={styles.order}>
          <Icon name="swap_vert" size={22} />
          <span className={styles.words}>Move within the day</span>
          <IconButton
            icon="arrow_upward"
            label="Move up"
            disabled={at <= 0}
            onClick={() => actions.moveBy(item, -1)}
          />
          <IconButton
            icon="arrow_downward"
            label="Move down"
            disabled={at === order.length - 1}
            onClick={() => actions.moveBy(item, 1)}
          />
        </div>
      )}
      {isVisit ? (
        <ActionRow
          icon="edit"
          label="Edit"
          text="Time, duration, price"
          chevron
          onClick={() => setEditing(true)}
        />
      ) : (
        <ActionRow icon="event_busy" label="Remove from day" onClick={and(() => actions.remove(item))} />
      )}
    </Sheet>
  );
}
