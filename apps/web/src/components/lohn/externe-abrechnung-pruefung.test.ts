import { describe, expect, it } from "vitest";
import { felderFuer, pruefeExterne, type ExterneEingabe } from "./externe-abrechnung-pruefung.ts";

const gut: ExterneEingabe = {
  monat: "2026-10",
  bezug: "laufend",
  betraege: { brutto: "3.163,40", lohnsteuer: "349,25", svArbeitnehmer: "616,36", svArbeitgeber: "703,79", auszahlung: "2.197,79" },
  notiz: " ",
  datei: true,
};

const fehlerVon = (art: Parameters<typeof pruefeExterne>[0], e: ExterneEingabe) =>
  Object.fromEntries(Object.entries(pruefeExterne(art, e).fehler).filter(([, f]) => f !== null));

describe("Prüfung „Externe Abrechnung buchen“ (#2159)", () => {
  it("nimmt eine stimmige Abrechnung an; leere Beträge sind 0", () => {
    const { fehler, werte } = pruefeExterne("beschaeftigt", gut);
    expect(Object.values(fehler).every((f) => f === null)).toBe(true);
    expect(werte).toEqual({
      monat: "2026-10",
      bezug: "laufend",
      notiz: "",
      betraege: {
        brutto: 3163_40,
        lohnsteuer: 349_25,
        soli: 0,
        kirchensteuer: 0,
        svArbeitnehmer: 616_36,
        svArbeitgeber: 703_79,
        pauschsteuer: 0,
        auszahlung: 2197_79,
      },
    });
  });

  it("Felder je Beschäftigungsart: ohne Sozialversicherung beim Geschäftsführer, Pauschsteuer nur im Minijob", () => {
    expect(felderFuer("ggf")).toEqual(["brutto", "lohnsteuer", "soli", "kirchensteuer", "auszahlung"]);
    expect(felderFuer("minijob")).toContain("pauschsteuer");
    expect(felderFuer("beschaeftigt")).not.toContain("pauschsteuer");
    // Was die Art nicht hat, geht als 0 an den Server, auch wenn noch Text darin stand
    expect(pruefeExterne("ggf", { ...gut, betraege: { ...gut.betraege, auszahlung: "2.814,15" } }).werte.betraege.svArbeitnehmer).toBe(0);
  });

  it("meldet Pflichtfelder, Monat und Datei je Feld", () => {
    expect(fehlerVon("beschaeftigt", { ...gut, monat: "", datei: false, betraege: {} })).toEqual({
      monat: "Wähle den Monat der Abrechnung.",
      datei: "Wähle die Abrechnung als PDF oder Bild.",
      brutto: "Brutto fehlt.",
      auszahlung: "Auszahlung fehlt.",
    });
  });

  it("meldet unlesbare und negative Beträge, den Abgleich erst, wenn alles lesbar ist", () => {
    expect(fehlerVon("beschaeftigt", { ...gut, betraege: { ...gut.betraege, lohnsteuer: "viel" } })).toEqual({
      lohnsteuer: "Trag den Betrag ein, etwa 1.234,56, oder lass das Feld leer.",
    });
    expect(fehlerVon("beschaeftigt", { ...gut, betraege: { ...gut.betraege, soli: "-1" } }).soli).toMatch(/von 0 bis 10\.000\.000,00/);
    expect(fehlerVon("beschaeftigt", { ...gut, betraege: { ...gut.betraege, auszahlung: "1.875,15" } })).toEqual({
      auszahlung: expect.stringMatching(/ergibt 2\.197,79\s€, die Auszahlung ist 1\.875,15\s€/),
    });
  });

  it("Pauschsteuer nicht höher als der Aufwand des Arbeitgebers", () => {
    const minijob = { ...gut, betraege: { brutto: "556,00", svArbeitnehmer: "20,02", svArbeitgeber: "10,00", pauschsteuer: "11,12", auszahlung: "535,98" } };
    expect(fehlerVon("minijob", minijob)).toEqual({ pauschsteuer: "Die Pauschsteuer ist Teil des Aufwands des Arbeitgebers und kann nicht höher sein." });
  });
});
