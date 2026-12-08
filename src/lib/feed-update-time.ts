const eastern = { timeZone: "America/New_York" } as const;
const date = new Intl.DateTimeFormat("en-US", {
  ...eastern, month: "long", day: "numeric", year: "numeric",
});
const time = new Intl.DateTimeFormat("en-US", {
  ...eastern, hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short",
});

export function formatFeedUpdateTime(updatedAt: string): string {
  const instant = new Date(updatedAt);
  return `${date.format(instant)}, at ${time.format(instant)}`;
}
