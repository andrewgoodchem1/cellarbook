"use client";

import { useEffect, useState } from "react";

export default function DashboardGreeting({ name }: { name: string }) {
  // Keep the server and first browser render identical; only use the device's
  // clock/time zone after mounting, never a cached build or server timestamp.
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const update = () => setNow(new Date());
    const initial = window.setTimeout(update, 0);
    const interval = window.setInterval(update, 1000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  const hour = now?.getHours();
  const greeting = hour === undefined ? "Welcome" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
        {now ? <time dateTime={now.toISOString()} className="flex flex-wrap gap-x-2 gap-y-1">
          <span>{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
          <span className="tabular-nums">{now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZoneName: "short" })}</span>
        </time> : "Your local date and time"}
      </p>
      <h2 className="mt-1 font-heading text-3xl tracking-tight sm:text-4xl">{greeting}, {name}.</h2>
    </>
  );
}
