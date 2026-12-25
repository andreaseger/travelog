import { useLayoutEffect, useRef } from "react";
import { longDate, weekdayOf } from "./plan.ts";
import styles from "./DayHeading.module.css";

/** A day as the heading: "Wednesday 23 December", or "Wed 23 December" where that needs a second line. */
export function DayHeading({ date }: { date: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  const full = longDate(date);
  const weekday = weekdayOf(date);
  useLayoutEffect(() => {
    const element = title.current;
    if (!element) return;
    const measure = () => {
      // Measured in full, whatever shows now.
      element.dataset["short"] = "false";
      element.dataset["short"] = String(element.scrollWidth > element.clientWidth);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    void document.fonts.ready.then(measure);
    return () => observer.disconnect();
  }, [full]);
  return (
    <h1 ref={title} className={styles.title}>
      {weekday}
      <span>{full.slice(weekday.length, full.indexOf(" "))}</span>
      {full.slice(full.indexOf(" "))}
    </h1>
  );
}
