import { DEMO_NOTICE, withoutDemoNotice } from "../demo-notice";

describe("withoutDemoNotice", () => {
  it("keeps the product text the notice was added to", () => {
    expect(
      withoutDemoNotice(
        `Lyophilisiertes Forschungspeptid für metabolische Modellforschung. ${DEMO_NOTICE}`,
      ),
    ).toBe("Lyophilisiertes Forschungspeptid für metabolische Modellforschung.");
  });

  it("keeps text written after the notice", () => {
    expect(withoutDemoNotice(`Vorher. ${DEMO_NOTICE} Nachher.`)).toBe(
      "Vorher. Nachher.",
    );
  });

  it("returns a description without the notice exactly as it was", () => {
    const written = "Eigener Text,\n\nmit  Absatz und Leerzeichen. ";
    expect(withoutDemoNotice(written)).toBe(written);
    expect(withoutDemoNotice(null)).toBeNull();
  });
});
