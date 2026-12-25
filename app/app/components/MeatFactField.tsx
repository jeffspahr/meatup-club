import { useHydrated } from "~/lib/use-hydrated";
import { MEAT_FACT_LIMIT } from "~/lib/meat-fact";

export function MeatFactField({ fact }: { fact?: string | null }) {
  // Hydrating a prefilled textarea can overwrite input typed before React attaches.
  const hydrated = useHydrated();
  return (
    <div>
      <label htmlFor="meat_fact" className="block text-sm font-medium text-foreground mb-1">
        Meat fact
      </label>
      <textarea
        id="meat_fact"
        name="meat_fact"
        defaultValue={fact ?? ""}
        readOnly={!!fact && !hydrated}
        maxLength={MEAT_FACT_LIMIT}
        rows={2}
        aria-describedby="meat-fact-help"
        placeholder="My steak order is rare. My steak puns are well done."
        className="block w-full px-3 py-2 border border-border rounded-md focus:outline-hidden focus:ring-2 focus:ring-accent"
      />
      <p id="meat-fact-help" className="text-xs text-muted-foreground mt-1">
        Visible to members on the About page. Up to {MEAT_FACT_LIMIT} characters. Leave blank to remove.
      </p>
    </div>
  );
}
