import { describe, expect, it } from "vitest";
import { hubOrigin, opening, readBounds, startBounds } from "../desktop/src/rules";

const HUB = "https://hub.example.com";
describe("application de bureau", () => {
  it("n'accepte qu'une adresse sûre", () => {
    expect(hubOrigin(`${HUB}/accueil`)).toBe(HUB);
    expect(hubOrigin("http://localhost:3100")).toBe("http://localhost:3100");
    expect(() => hubOrigin("http://hub.example.com")).toThrow();
  });
  it.each([
    [`${HUB}/devis?fiche=1`, "fenetre"],
    [`${HUB}/espace/abc`, "navigateur"],
    [`blob:${HUB}/1`, "apercu"],
    ["https://wa.me/33600000000", "navigateur"],
    ["mailto:a@example.com", "navigateur"],
    ["https://hub.example.com.pirate.fr/", "navigateur"],
    ["file:///etc/passwd", "refus"],
    ["javascript:alert(1)", "refus"],
  ])("%s : %s", (url, kind) => expect(opening(url, HUB)).toBe(kind));
  it("ne rouvre pas la fenêtre sur un écran débranché", () => {
    const screen = { x: 0, y: 0, width: 1920, height: 1080 };
    expect(startBounds({ x: 2500, y: 50, width: 1200, height: 800 }, [screen])).toEqual({ width: 1200, height: 800 });
    expect(startBounds({ x: 50, y: 50, width: 1200, height: 800 }, [screen])).toMatchObject({ x: 50, y: 50 });
    expect(readBounds("{abîmé")).toEqual({ bounds: null, maximized: false });
  });
});
