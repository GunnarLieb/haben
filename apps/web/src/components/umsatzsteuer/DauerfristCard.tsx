import { amountError, formatDecimal, formatEuro, isQuarter, parseEuro, periodLabel, periodsLabel, type VatPeriod } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { elsterNotice, ELSTER_KIND_LABEL, type ElsterKind } from "../../lib/elster.ts";
import { formatDate } from "../../lib/format.ts";
import { useAction } from "../../lib/use-action.ts";
import { ElsterSubmit, type ElsterSetup } from "../ElsterSubmit.tsx";
import { ERST_KLAEREN, UebermittlungKlaeren } from "../UebermittlungKlaeren.tsx";
import { HistoryList, outcomeError, outcomeStatus, outcomeTicket } from "../HistoryList.tsx";
import { saveVatDauerfrist, submitVatDauerfrist, type getVatPeriod } from "../../server/functions/vat.ts";
import { Field } from "../Field.tsx";
import { useElsterAuftrag } from "../../lib/use-elster-auftrag.ts";
import { DauerfristVonHand, eingetragen, type VonHand } from "./DauerfristVonHand.tsx";

type Overview = Awaited<ReturnType<typeof getVatPeriod>>["dauerfrist"];

/** Volle Euro für Kz 38: „4000“ oder „4.000,00“; Cent sind nicht erlaubt */
function wholeEuros(value: string): number | null {
  const cents = parseEuro(value);
  return cents !== null && cents >= 0 && cents % 100 === 0 ? cents : null;
}

/**
 * Wie der Vorschlag zustande kommt. Fehlen gesendete Voranmeldungen des Vorjahres, etwa die für Dezember, die mit der
 * Verlängerung erst mit der Sondervorauszahlung fällig ist, oder die vor dem Wechsel zu Haben, ist er unvollständig, und
 * die Karte nennt die Zeiträume (#2789). Ist gar keine da, gibt es keinen Betrag, nur die Zeiträume.
 */
function vorschlagHinweis(vorschlag: NonNullable<Overview["vorschlag"]>, year: number): string {
  const nachholen = `ohne gesendete Voranmeldung: ${periodsLabel(vorschlag.fehlend)}. Sende oder vermerke sie, sonst trägst du den Betrag mit ihren Vorauszahlungen selbst ein.`;
  if (vorschlag.betrag === null) return `Kein Vorschlag, ${nachholen}`;
  const hochgerechnet = vorschlag.months < 12 ? `, hochgerechnet von ${vorschlag.months === 1 ? "einem Monat" : `${vorschlag.months} Monaten`}` : "";
  const anzahl = vorschlag.periods === 1 ? "einer gesendeten Voranmeldung" : `${vorschlag.periods} gesendeten Voranmeldungen`;
  const herkunft = `Vorschlag ${formatEuro(vorschlag.betrag)}: ein Elftel von ${formatEuro(vorschlag.vorauszahlungen)} Vorauszahlungen ${year - 1} zuzüglich ${formatEuro(vorschlag.angerechnet)} angerechneter Sondervorauszahlung${hochgerechnet} (aus ${anzahl}).`;
  return vorschlag.fehlend.length === 0 ? herkunft : `${herkunft} Unvollständig, ${nachholen}`;
}

/** „Juni 2026“ oder „das 3. Quartal 2026“, nach „Voranmeldung für“ */
const fuerZeitraum = (period: VatPeriod) => `${isQuarter(period) ? "das " : ""}${periodLabel(period)}`;

/** Stand für das Jahr; beginnt die Verlängerung im Lauf des Jahres, mit dem ersten Zeitraum (`spaeter`, #2788) */
function standText({ year, active, own }: Overview, spaeter: string | null): string {
  if (!active) return "Nicht eingetragen. Voranmeldungen sind am 10. nach Ablauf des Zeitraums fällig.";
  const betrag = own?.sondervorauszahlung ? `, Sondervorauszahlung ${formatEuro(own.sondervorauszahlung)}` : "";
  return spaeter
    ? `Besteht ab der Voranmeldung für ${spaeter}${betrag}. Ab dieser sind Voranmeldungen einen Monat später fällig.`
    : `Besteht für ${year}${betrag}. Voranmeldungen sind einen Monat später fällig.`;
}

/** Beim ersten Antrag ist gleichzeitig zu zahlen (§ 48 Abs. 1 Satz 5 UStDV), in den Folgejahren bis zum Termin (Abs. 2) */
const zahleSie = (active: boolean, datum: string) => `zahle sie ${active ? "" : "gleichzeitig, spätestens "}bis zum ${formatDate(datum)}`;

/** Was die Verlängerung kostet und bis wann, solange ein Antrag noch gilt; dazu, ab wann er im Lauf des Jahres gilt (`spaeter`) */
function Erklaerung({ overview: { active, beginn, termin }, spaeter }: { overview: Overview; spaeter: string | null }) {
  return (
    <>
      {termin ? (
        <p className="small muted" style={{ margin: 0 }}>
          Einen Monat mehr Zeit, dafür zahlst du einmal im Jahr vorab ein Elftel der Vorauszahlungen des Vorjahres: die Sondervorauszahlung (§ 47, 48 UStDV).{" "}
          {beginn
            ? `Melde ${active ? "" : "sie mit dem Antrag an "}und ${zahleSie(active, termin.datum)}, dem Termin der Voranmeldung für ${periodLabel(termin.zeitraum)} ohne die Verlängerung; in der`
            : "In der"}{" "}
          letzten Voranmeldung des Jahres wird sie abgezogen (Kz 39).
        </p>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          Bei vierteljährlicher Abgabe beantragst du die Verlängerung einmal, ohne Sondervorauszahlung; sie gilt, bis du sie zurücknimmst oder das Finanzamt sie
          widerruft.
        </p>
      )}
      {!active && spaeter && (
        <p className="small" style={{ margin: 0 }}>
          Ein Antrag von heute gilt ab der Voranmeldung für {spaeter}. Für die Zeiträume davor ist der Termin vorbei (§ 48 Abs. 1 UStDV). Hast du die
          Verlängerung schon länger, trag sie zuerst unter „Außerhalb von Haben“ ein.
        </p>
      )}
    </>
  );
}

function Betragsfeld({ overview: { year, vorschlag }, amount, onAmount }: { overview: Overview; amount: string; onAmount: (amount: string) => void }) {
  const lesbar = wholeEuros(amount) !== null;
  const hinweis = vorschlag
    ? vorschlagHinweis(vorschlag, year)
    : "Ohne Vorjahr: ein Elftel der zu erwartenden Vorauszahlungen dieses Jahres (§ 47 Abs. 3 UStDV).";
  return (
    <Field
      label="Sondervorauszahlung (Kz 38, volle Euro)"
      error={lesbar ? undefined : amountError("die Sondervorauszahlung in vollen Euro", 400_000)}
      hint={lesbar ? hinweis : undefined}
    >
      {(control) => <input {...control} inputMode="decimal" value={amount} onChange={(e) => onAmount(e.target.value)} />}
    </Field>
  );
}

/**
 * Dauerfristverlängerung eines Jahres (§ 46–48 UStDV): Stand, Antrag über ELSTER (USt 1 H) und bei monatlicher Abgabe die
 * Sondervorauszahlung mit dem Vorschlag aus den Vorauszahlungen des Vorjahres; dazu der Eintrag von Hand, wenn der Antrag
 * außerhalb von Haben gestellt wurde oder die Verlängerung endet. Monatlich ist ein Jahr, sobald einer seiner Zeiträume
 * ab der Gründung monatlich ist (`dauerfristFrequency`, #2648); genau dann gibt es einen Termin für die
 * Sondervorauszahlung, und so prüft auch der Antrag. Ein Antrag im Lauf des Jahres gilt erst ab `beginn` (#2788).
 */
export function DauerfristCard({ overview, setup }: { overview: Overview; setup: ElsterSetup & { companyIssues: string[] } }) {
  const router = useRouter();
  const submit = useServerFn(submitVatDauerfrist);
  const abwarten = useElsterAuftrag();
  const save = useServerFn(saveVatDauerfrist);
  const action = useAction();
  const manual = useAction();
  const { year, frequency, termin, vorschlag, beginn, zeitraeume } = overview;
  const monthly = termin !== null;
  /** Erster verlängerter Zeitraum in Worten, wenn es nicht der erste des Jahres ist */
  const spaeter = beginn && beginn.month !== zeitraeume[0]?.period.month ? fuerZeitraum(beginn) : null;
  const [amount, setAmount] = useState(formatDecimal(overview.own?.sondervorauszahlung ?? vorschlag?.betrag ?? 0));
  const [berichtigt, setBerichtigt] = useState(overview.sent);
  // Unberührt folgt das Formular dem Eintrag, auch nach dem Senden: Sonst überschriebe „Stand speichern“ den neuen Beginn
  const [eingabe, setEingabe] = useState<VonHand | null>(null);
  const hand = eingabe ?? eingetragen(overview);
  const handMitBetrag = hand.active && zeitraeume.some((z) => z.fromMonth === hand.fromMonth && z.termin !== null);
  const parsed = wholeEuros(amount);

  if (frequency === "keine") {
    return (
      <section className="card" aria-labelledby="dauerfrist-heading">
        <h2 id="dauerfrist-heading">Dauerfristverlängerung {year}</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Für {year} ist keine Voranmeldung eingestellt; eine Dauerfristverlängerung braucht es dann nicht.
        </p>
      </section>
    );
  }

  const onSubmit = (kind: ElsterKind, pin?: string) =>
    action.run(async () => {
      const result = await abwarten(submit({ data: { year, kind, pin, sondervorauszahlung: monthly ? parsed : null, berichtigt: monthly && berichtigt } }));
      await router.invalidate();
      if (result.ok && kind === "send") setEingabe(null);
      const notice = elsterNotice(
        kind,
        result,
        `${monthly ? "Sondervorauszahlung angemeldet" : "Dauerfristverlängerung beantragt"} und für ${year} eingetragen.`,
      );
      action.setNotice(result.euerHinweis && notice ? { tone: "info", text: `${notice.text}\n${result.euerHinweis}` } : notice);
    });

  function onManual() {
    void manual.run(async () => {
      const result = await save({
        data: { year, active: hand.active, sondervorauszahlung: handMitBetrag ? parsed : null, fromMonth: hand.active ? hand.fromMonth : null },
      });
      await router.invalidate();
      setEingabe(null);
      const success = hand.active ? `Dauerfristverlängerung für ${year} eingetragen.` : `Dauerfristverlängerung ab ${year} beendet.`;
      manual.setNotice({ tone: result.euerHinweis ? "info" : "ok", text: result.euerHinweis ? `${success}\n${result.euerHinweis}` : success });
    });
  }

  return (
    <section className="card" aria-labelledby="dauerfrist-heading">
      <h2 id="dauerfrist-heading">Dauerfristverlängerung {year}</h2>
      <p className="small" style={{ margin: 0 }}>
        {standText(overview, spaeter)}
      </p>
      <UebermittlungKlaeren unklar={overview.unklar} />
      <Erklaerung overview={overview} spaeter={spaeter} />
      {(monthly || handMitBetrag) && (
        <>
          <Betragsfeld overview={overview} amount={amount} onAmount={setAmount} />
          {monthly && overview.sent && (
            <label className="checkbox">
              <input type="checkbox" checked={berichtigt} onChange={(e) => setBerichtigt(e.target.checked)} />
              Berichtigte Anmeldung (Kz 10)
            </label>
          )}
        </>
      )}
      {beginn ? (
        <ElsterSubmit
          setup={setup}
          className="stack"
          title={monthly ? "Sondervorauszahlung an ELSTER" : "Antrag an ELSTER"}
          ready={setup.companyIssues.length === 0 && (!monthly || parsed !== null)}
          busy={action.busy}
          notice={action.notice}
          lockedHint={overview.unklar ? ERST_KLAEREN : undefined}
          bestaetigung={{
            titel: monthly ? "Sondervorauszahlung verbindlich senden?" : "Antrag auf Dauerfristverlängerung verbindlich senden?",
            text: `Der Antrag geht an das Finanzamt${monthly ? ` und meldet die Sondervorauszahlung an; ${zahleSie(overview.active, termin.datum)}` : ""}.`,
            fakten: [
              { label: "Meldung", value: monthly ? "Sondervorauszahlung" : "Antrag auf Dauerfristverlängerung" },
              { label: "Zeitraum", value: String(year) },
              ...(!overview.active && spaeter ? [{ label: "Gilt ab", value: `Voranmeldung für ${spaeter}` }] : []),
              ...(monthly && parsed !== null ? [{ label: "Betrag", value: formatEuro(parsed), strong: true }] : []),
            ],
          }}
          footer="Antrag auf Dauerfristverlängerung (USt 1 H) über ERiC. Das Übertragungsprotokoll wird als PDF abgelegt."
          onSubmit={onSubmit}
        />
      ) : (
        <p className="small" style={{ margin: 0 }}>
          Für einen Antrag für {year} ist es zu spät: Der Termin der letzten Voranmeldung des Jahres ist vorbei (§ 48 Abs. 1 UStDV). Bestand die Verlängerung
          schon, trage sie hier ein.
        </p>
      )}
      {!overview.unklar && (
        <DauerfristVonHand
          overview={overview}
          stand={hand}
          onStand={setEingabe}
          busy={manual.busy}
          bereit={!handMitBetrag || parsed !== null}
          notice={manual.notice}
          onSpeichern={onManual}
        />
      )}
      <Verlauf overview={overview} />
    </section>
  );
}

function Verlauf({ overview: { year, submissions } }: { overview: Overview }) {
  if (submissions.length === 0) return null;
  return (
    <HistoryList
      label={`Verlauf Dauerfristverlängerung ${year}`}
      entries={submissions.map((entry) => ({
        id: entry.id,
        title: `${ELSTER_KIND_LABEL[entry.kind]}${entry.berichtigt ? " (Berichtigung)" : ""}`,
        facts: [entry.kz38 !== null && `Kz 38 ${formatEuro(entry.kz38)}`, outcomeTicket(entry)],
        error: outcomeError(entry),
        protocolHref: entry.hasPdf ? `/api/protokoll/${entry.id}` : undefined,
        status: outcomeStatus(entry.ok, entry.createdAt),
      }))}
    />
  );
}
