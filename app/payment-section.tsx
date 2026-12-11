"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { CardEntry, type CardEntryHandle } from "../components/ui/card-entry";
import { Checkbox } from "../components/ui/checkbox";
import { FieldError } from "../components/ui/field-error";
import { Hint } from "../components/ui/hint";
import { Notice } from "../components/ui/notice";
import { PricePanel } from "../components/ui/price-panel";
import { TextLink } from "../components/ui/text-link";
import type { PaymentWording } from "./supper-club/payment-wording";

/** The words the page has translated for this section, which a client component cannot get for itself. */
export type PaymentText = {
  legend: string;
  cardLabel: string;
  cardHint: string;
  testCard: string;
  cardFailed: string;
  cardRefused: string;
  cardLoading: string;
  todayLabel: string;
  /** The weekly price row's label; a page with no weekly price gives none, so the price panel holds one row. */
  weeklyLabel?: string;
  consentError: string;
  declined: string;
  error: string;
  capHint: string;
};

const CONSENT_ERROR_ID = "consent-error";

/**
 * The pay form of the Supper Club's Join card (section 4) and of /csa's buy card, which differ in their words and in the
 * server action Pay calls (`action`, issue 286): its own POST form after the pickers' GET form, so Enter on a radio can never
 * submit a payment. It copies the picks into hidden fields named by option type id, and follows the
 * radios as they change: `wordings` holds the words for every price a pick can come to (made on the
 * server, so the words shown and the words stored are one), and the price panel, the checkbox sentence
 * and the button follow the sum (the lookup key is the full price; each wording is built from the member's own price, and its
 * `priceCents` is what the card form is given); given a `summary` (the picks of a row whose charge is out) the panel opens with it. Pay is the form's action: it asks `CardEntry` for a token, adds it to what
 * the form holds, and only then calls `action`; it does not go on without the tick.
 */
export function PaymentSection({
  summary,
  prices,
  choices: firstChoices,
  wordings,
  payError,
  action,
  text,
  card,
}: {
  /** Over a charge that is out, the names of the row's picks, which the price panel opens with. */
  summary?: string;
  /** Per option type, in order: the price of each option. */
  prices: { typeId: string; options: { id: string; priceCents: number }[] }[];
  choices: Record<string, string>;
  /** The words for each price a pick can come to, by cents. */
  wordings: Record<string, PaymentWording>;
  payError: "consent" | "declined" | "error" | undefined;
  /** The server action Pay calls once the card is tokenized. */
  action: (formData: FormData) => Promise<void>;
  text: PaymentText;
  card: {
    testMode: boolean;
    applicationId: string | undefined;
    locationId: string | undefined;
    billing: { email: string; givenName?: string; familyName?: string };
  };
}) {
  const [choices, setChoices] = useState(firstChoices);
  const [ticked, setTicked] = useState(false);
  const [refused, setRefused] = useState(false);
  const [stops, setStops] = useState(0);
  const entry = useRef<CardEntryHandle>(null);

  useEffect(() => {
    const read = () => {
      const picked: Record<string, string> = {};
      for (const { typeId } of prices) {
        const radio = document.querySelector<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(typeId)}"]:checked`);
        if (radio) picked[typeId] = radio.value;
      }
      setChoices((earlier) => ({ ...earlier, ...picked }));
    };
    read();
    document.addEventListener("change", read);
    return () => document.removeEventListener("change", read);
  }, [prices]);

  const cents = prices.reduce(
    (sum, { typeId, options }) => sum + (options.find((option) => option.id === choices[typeId])?.priceCents ?? 0),
    0,
  );
  const words = wordings[String(cents)] ?? Object.values(wordings)[0];
  if (!words) return null;

  async function pay(form: FormData) {
    if (form.get("consent") === null) {
      setRefused(true);
      return;
    }
    const token = await entry.current?.tokenize();
    // No token: Square's form is showing what is wrong with the card, or the card form says it failed.
    if (!token) {
      setStops((earlier) => earlier + 1);
      return;
    }
    form.set("sourceId", token);
    await action(form);
  }

  const consentShown = refused || (payError === "consent" && !ticked);

  return (
    <form action={pay} className="flex flex-col gap-5">
      {prices.map(({ typeId }) => (
        <input key={typeId} type="hidden" name={typeId} value={choices[typeId] ?? ""} />
      ))}
      <p className="font-display text-section text-teal">{text.legend}</p>
      <CardEntry
        ref={entry}
        label={text.cardLabel}
        hint={text.cardHint}
        testLabel={text.testCard}
        failedText={text.cardFailed}
        refusedText={text.cardRefused}
        loadingText={text.cardLoading}
        testMode={card.testMode}
        applicationId={card.applicationId}
        locationId={card.locationId}
        amountCents={words.priceCents}
        billing={card.billing}
      />
      <PricePanel
        summary={summary}
        rows={[
          ...(words.discountRow ? [words.discountRow] : []),
          { label: text.todayLabel, value: words.price },
          ...(text.weeklyLabel === undefined ? [] : [{ label: text.weeklyLabel, value: words.price }]),
        ]}
        note={words.pickupLine}
      />
      <Checkbox
        name="consent"
        // React resets the form after its action, which unticks a box whose state did not change. A stopped
        // pay remounts the box (the key), and a new box is born with the state as its default, so the reset keeps it.
        key={stops}
        checked={ticked}
        aria-describedby={consentShown ? CONSENT_ERROR_ID : undefined}
        onChange={(event) => {
          setTicked(event.currentTarget.checked);
          if (event.currentTarget.checked) setRefused(false);
        }}
      >
        {words.sentenceParts.map((part, index) =>
          typeof part === "string" ? (
            part
          ) : (
            <TextLink key={index} href={part.href} newTab>
              {part.text}
            </TextLink>
          ),
        )}
      </Checkbox>
      {consentShown && <FieldError id={CONSENT_ERROR_ID}>{text.consentError}</FieldError>}
      {payError === "declined" && <Notice icon="alert">{text.declined}</Notice>}
      {payError === "error" && <Notice icon="alert">{text.error}</Notice>}
      <Button kind="primary" type="submit" full>
        {words.button}
      </Button>
      <Hint center>{text.capHint}</Hint>
    </form>
  );
}
