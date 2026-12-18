import type { IdeaCategory } from "@travelog/domain/schema";

// Google place types (Table A) → our Idea categories. The first type that maps wins, starting with
// the primary type, so a temple with a gift shop stays a temple.

const EXACT: Record<string, IdeaCategory> = {
  cafe: "cafe",
  coffee_shop: "cafe",
  tea_house: "cafe",
  cat_cafe: "cafe",
  dog_cafe: "cafe",
  bakery: "cafe",
  dessert_shop: "cafe",
  bar: "bar",
  pub: "bar",
  wine_bar: "bar",
  night_club: "bar",
  bar_and_grill: "food",
  buddhist_temple: "temple",
  hindu_temple: "temple",
  shinto_shrine: "temple",
  church: "temple",
  mosque: "temple",
  synagogue: "temple",
  place_of_worship: "temple",
  museum: "museum",
  art_gallery: "museum",
  history_museum: "museum",
  park: "park",
  national_park: "park",
  state_park: "park",
  garden: "park",
  botanical_garden: "park",
  hiking_area: "hike",
  beach: "beach",
  observation_deck: "viewpoint",
  scenic_spot: "viewpoint",
  lodging: "stay",
  hotel: "stay",
  hostel: "stay",
  ryokan: "stay",
  inn: "stay",
  shopping_mall: "shopping",
  market: "shopping",
  department_store: "shopping",
  food: "food",
  meal_takeaway: "food",
};

export function guessCategory(primaryType: string | null, types: readonly string[]): IdeaCategory {
  for (const type of [primaryType, ...types]) {
    if (!type) continue;
    const exact = EXACT[type];
    if (exact) return exact;
    if (type.endsWith("_restaurant") || type === "restaurant") return "food";
    if (type.endsWith("_store") || type.endsWith("_shop")) return "shopping";
    if (type.endsWith("_museum")) return "museum";
  }
  return "activity";
}
