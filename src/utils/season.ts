import type { Item } from "../db/database";
import type { SeasonMode } from "../store/useAppStore";

// The season the calendar says it is, by month alone: April to September is
// summer, October to March is winter. Northern hemisphere, no settings, no
// network. The season kit uses it to suggest switching the app's mode.
export function seasonForDate(date: Date): SeasonMode {
  const month = date.getMonth(); // 0 = January
  return month >= 3 && month <= 8 ? "summer" : "winter";
}

// What switching to `season` asks for: the other season's items still inside
// go out, this season's items that are out come back in. Shared by the
// changeover dialog and the counts on its Settings card, so they always agree.
export function splitSeasonChangeover<T extends Pick<Item, "season" | "out_of_van">>(
  items: T[],
  season: SeasonMode
): { toRemove: T[]; toAdd: T[] } {
  const opposite: SeasonMode = season === "summer" ? "winter" : "summer";
  return {
    toRemove: items.filter((i) => i.season === opposite && !i.out_of_van),
    toAdd: items.filter((i) => i.season === season && i.out_of_van),
  };
}
