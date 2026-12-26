import { periodLabel } from "@haben/core";
import type { FormEvent } from "react";
import { nachPruefung } from "../../lib/felder-pruefen.ts";
import { formatDate } from "../../lib/format.ts";
import type { Notice } from "../../lib/use-action.ts";
import type { getVatPeriod } from "../../server/functions/vat.ts";
import { Field } from "../Field.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";

type Overview = Awaited<ReturnType<typeof getVatPeriod>>["dauerfrist"];

/** Stand von Hand: besteht die Verlängerung, und ab welchem Zeitraum (`fromMonth`, null für den ersten des Jahres)? */
export interface VonHand {
  active: boolean;
  fromMonth: number | null;
}

/** Vorbelegung: der eingetragene Beginn, sonst der erste Zeitraum des Jahres bzw. der Gründung (#2788) */
export function eingetragen({ active, own, beginn, zeitraeume }: Overview): VonHand {
  const ab = active ? zeitraeume.find((z) => z.period.month === beginn?.month) : undefined;
  return { active: own?.active ?? true, fromMonth: ab?.fromMonth ?? null };
}

/** Was der gewählte Beginn für die Zeiträume davor und die Sondervorauszahlung heißt */
function folge({ fromMonth, termin }: Overview["zeitraeume"][number], year: number): string {
  const davor = fromMonth === null ? `Für alle Voranmeldungen ${year}.` : "Die Voranmeldungen davor bleiben am 10. nach Ablauf des Zeitraums fällig.";
  return `${davor} ${termin ? `Sondervorauszahlung bis zum ${formatDate(termin)}.` : "Ohne Sondervorauszahlung."}`;
}

/** Eintrag von Hand, wenn der Antrag außerhalb von Haben gestellt wurde oder die Verlängerung endet */
export function DauerfristVonHand({
  overview: { year, zeitraeume },
  stand,
  onStand,
  busy,
  bereit,
  notice,
  onSpeichern,
}: {
  overview: Overview;
  stand: VonHand;
  onStand: (stand: VonHand) => void;
  busy: boolean;
  /** Ist die Sondervorauszahlung lesbar, wenn der Beginn eine braucht? */
  bereit: boolean;
  notice: Notice;
  onSpeichern: () => void;
}) {
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSpeichern();
  }
  const gewaehlt = zeitraeume.find((z) => z.fromMonth === stand.fromMonth);
  return (
    <form noValidate className="stack" onSubmit={nachPruefung(onSubmit)} aria-labelledby="dauerfrist-manual-heading">
      <h3 id="dauerfrist-manual-heading">Außerhalb von Haben</h3>
      <label className="checkbox">
        <input type="checkbox" checked={stand.active} onChange={(e) => onStand({ ...stand, active: e.target.checked })} />
        Dauerfristverlängerung besteht für {year}
      </label>
      {stand.active && (
        <Field label="Gilt ab der Voranmeldung für" hint={gewaehlt && folge(gewaehlt, year)}>
          {(control) => (
            <select {...control} value={stand.fromMonth ?? ""} onChange={(e) => onStand({ ...stand, fromMonth: Number(e.target.value) || null })}>
              {zeitraeume.map(({ period, fromMonth }) => (
                <option key={period.month} value={fromMonth ?? ""}>
                  {periodLabel(period)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <div className="actions">
        <button type="submit" className="btn" disabled={busy || !bereit}>
          Stand speichern
        </button>
      </div>
      <NoticeBanner notice={notice} />
    </form>
  );
}
