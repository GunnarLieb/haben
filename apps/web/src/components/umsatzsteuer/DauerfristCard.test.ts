import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({ Link: () => null, useRouter: () => ({ invalidate: vi.fn() }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("../../server/functions/elster-klaerung.ts", () => ({ klaereElsterUebermittlung: vi.fn() }));
vi.mock("../../server/functions/eric.ts", () => ({ getElsterAuftrag: vi.fn() }));
vi.mock("../../server/functions/vat.ts", () => ({ saveVatDauerfrist: vi.fn(), submitVatDauerfrist: vi.fn() }));
import { DauerfristCard } from "./DauerfristCard.tsx";

type Overview = ComponentProps<typeof DauerfristCard>["overview"];
type Vorschlag = NonNullable<Overview["vorschlag"]>;

const karte = (vorschlag: Vorschlag | null, angaben: Partial<Overview> = {}) =>
  renderToStaticMarkup(
    createElement(DauerfristCard, {
      overview: {
        year: 2026,
        frequency: "monatlich",
        termin: { zeitraum: { year: 2026, month: 1 }, datum: "2026-02-10" },
        active: false,
        beginn: { year: 2026, month: 1 },
        zeitraeume: [{ period: { year: 2026, month: 1 }, fromMonth: null, termin: "2026-02-10" }],
        own: null,
        sent: false,
        vorschlag,
        submissions: [],
        unklar: null,
        ...angaben,
      },
      setup: { certificate: null, herstellerIdConfigured: false, mode: "eric", companyIssues: [] },
    }),
  ).replaceAll("\u00a0", " ");

// #2789, Fall „spät gebucht“: Die Karte sagt, dass der Vorschlag unvollständig ist, und nennt die Zeiträume (Review #3879)
describe("Dauerfristverlängerung: Hinweis zum Vorschlag der Sondervorauszahlung (#2789)", () => {
  const spaetGebucht: Vorschlag = {
    betrag: 174_500,
    vorauszahlungen: 1_600_000,
    angerechnet: 0,
    months: 10,
    periods: 8,
    fehlend: [
      { year: 2025, month: 3 },
      { year: 2025, month: 4 },
    ],
  };

  it("fehlende Voranmeldungen: unvollständig, mit den Zeiträumen und den Monaten der Hochrechnung", () => {
    const html = karte(spaetGebucht);
    expect(html).toContain("Vorschlag 1.745,00 €");
    expect(html).toContain("hochgerechnet von 10 Monaten");
    expect(html).toContain("Unvollständig, ohne gesendete Voranmeldung: März und April 2025.");
  });

  it("keine Voranmeldung des Vorjahres da: kein Betrag als Vorschlag, nur die Zeiträume", () => {
    const fehlend = Array.from({ length: 12 }, (_, i) => ({ year: 2025, month: i + 1 }));
    const html = karte({ ...spaetGebucht, betrag: null, vorauszahlungen: 0, months: 12, periods: 0, fehlend });
    expect(html).toContain("Kein Vorschlag, ohne gesendete Voranmeldung: Januar bis Dezember 2025.");
    expect(html).not.toContain("Vorschlag 0,00 €");
  });

  it("ein Monat, eine Voranmeldung: in der Einzahl", () => {
    const html = karte({ ...spaetGebucht, months: 1, periods: 1, fehlend: [] });
    expect(html).toContain("hochgerechnet von einem Monat (aus einer gesendeten Voranmeldung).");
  });

  it("alle Voranmeldungen da und ganzjährig tätig: weder unvollständig noch hochgerechnet", () => {
    const html = karte({ ...spaetGebucht, months: 12, periods: 12, fehlend: [] });
    expect(html).toContain("aus 12 gesendeten Voranmeldungen");
    expect(html).not.toContain("Unvollständig");
    expect(html).not.toContain("hochgerechnet");
  });
});

// #2788: Ein Antrag gilt ab der Voranmeldung, deren Termin noch aussteht (§ 48 Abs. 1 Satz 1 UStDV)
describe("Dauerfristverlängerung: Beginn im Lauf des Jahres (#2788)", () => {
  const monate = Array.from({ length: 12 }, (_, i) => ({
    period: { year: 2026, month: i + 1 },
    fromMonth: i === 0 ? null : i + 1,
    termin: i === 0 ? "2026-02-10" : i === 5 ? "2026-07-10" : `2026-${String(i + 2).padStart(2, "0")}-10`,
  }));
  const abJuni = {
    zeitraeume: monate,
    beginn: { year: 2026, month: 6 },
    termin: { zeitraum: { year: 2026, month: 6 }, datum: "2026-07-10" },
  } satisfies Partial<Overview>;
  const eintrag = { year: 2026, active: true, sondervorauszahlung: 240_000, fromMonth: 6 };

  it("vor dem Antrag: Termin 10.07.2026, ab welcher Voranmeldung er gilt; der Eintrag von Hand beginnt beim ersten Zeitraum", () => {
    const html = karte(null, abJuni);
    // Beim ersten Antrag ist die Sondervorauszahlung gleichzeitig zu zahlen (§ 48 Abs. 1 Satz 5 UStDV)
    expect(html).toContain(
      "(§ 47, 48 UStDV). Melde sie mit dem Antrag an und zahle sie gleichzeitig, spätestens bis zum 10.07.2026, dem Termin der Voranmeldung für Juni 2026 ohne die Verlängerung;",
    );
    expect(html).toContain("Ein Antrag von heute gilt ab der Voranmeldung für Juni 2026.");
    expect(html).toContain('<option value="" selected="">Januar 2026</option>');
    expect(html).toContain("Für alle Voranmeldungen 2026. Sondervorauszahlung bis zum 10.02.2026.");
  });

  it("eingetragen: Stand und Auswahl nennen Juni", () => {
    const html = karte(null, { ...abJuni, active: true, own: eintrag });
    expect(html).toContain("Besteht ab der Voranmeldung für Juni 2026, Sondervorauszahlung 2.400,00 €.");
    expect(html).toContain("(§ 47, 48 UStDV). Melde und zahle sie bis zum 10.07.2026, dem Termin der Voranmeldung für Juni 2026 ohne die Verlängerung;");
    expect(html).not.toContain("Ein Antrag von heute");
    expect(html).toContain('<option value="6" selected="">Juni 2026</option>');
    expect(html).toContain("Die Voranmeldungen davor bleiben am 10. nach Ablauf des Zeitraums fällig. Sondervorauszahlung bis zum 10.07.2026.");
  });

  it("vierteljährlich ab dem 3. Quartal: ohne Sondervorauszahlung und ohne Betragsfeld", () => {
    const quartale = [41, 42, 43, 44].map((month, i) => ({ period: { year: 2026, month }, fromMonth: i === 0 ? null : i * 3 + 1, termin: null }));
    const html = karte(null, {
      frequency: "vierteljaehrlich",
      termin: null,
      active: true,
      beginn: { year: 2026, month: 43 },
      zeitraeume: quartale,
      own: { ...eintrag, sondervorauszahlung: null, fromMonth: 7 },
    });
    expect(html).toContain("Besteht ab der Voranmeldung für das 3. Quartal 2026.");
    expect(html).toContain("Ohne Sondervorauszahlung.");
    expect(html).not.toContain("Kz 38");
  });

  it("nach dem letzten Termin des Jahres: kein Senden und kein vergangener Termin, nur der Eintrag von Hand", () => {
    // Ohne Beginn nennt die Übersicht den Termin für das ganze Jahr
    const html = karte(null, { zeitraeume: monate, beginn: null });
    expect(html).not.toContain("dem Termin der Voranmeldung");
    expect(html).toContain("(§ 47, 48 UStDV). In der letzten Voranmeldung des Jahres wird sie abgezogen (Kz 39).");
    expect(html).toContain("Für einen Antrag für 2026 ist es zu spät");
    expect(html).not.toContain("Über ERiC senden");
    expect(html).toContain("Stand speichern");
  });
});
