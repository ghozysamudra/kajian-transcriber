import { beforeEach, describe, expect, it } from "vitest";
import { favorites, favoritesIn, resetFavorites, toggleFavorite, USUAL } from "./favorites.ts";

describe("favorites", () => {
  beforeEach(resetFavorites);

  it("starts with what nearly every video needs", () => {
    expect(favorites.get().ids).toEqual(USUAL);
  });

  it("adds a setting, and takes it away again", () => {
    toggleFavorite("fade");
    expect(favorites.get().ids).toEqual([...USUAL, "fade"]);
    toggleFavorite("fade");
    toggleFavorite("font");
    expect(favorites.get().ids).toEqual(USUAL.filter((id) => id !== "font"));
  });

  it("can be empty, which isn't the same as never having chosen any", () => {
    expect(favoritesIn([])).toEqual([]);
    expect(favoritesIn(null)).toBeNull();
  });

  it("forgets settings of other versions, and what isn't a list", () => {
    expect(favoritesIn(["font", "gone", 7, "toString"])).toEqual(["font"]);
    expect(favoritesIn({ ids: ["font"] })).toBeNull();
  });
});
