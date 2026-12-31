import { DropdownMenu } from "@cloudflare/kumo";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("DropdownMenu.Label context requirement", () => {
  it("renders DropdownMenu.Label inside DropdownMenu.Group without throwing MenuGroupContext errors", () => {
    const html = renderToStaticMarkup(
      <DropdownMenu.Group>
        <DropdownMenu.Label>Active track: Indonesian translation</DropdownMenu.Label>
      </DropdownMenu.Group>,
    );
    expect(html).toContain("Active track: Indonesian translation");
  });

  it("throws when DropdownMenu.Label is placed outside DropdownMenu.Group", () => {
    expect(() => renderToStaticMarkup(<DropdownMenu.Label>Orphan</DropdownMenu.Label>)).toThrow(/MenuGroupContext/);
  });
});
