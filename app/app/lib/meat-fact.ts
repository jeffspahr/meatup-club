export const MEAT_FACT_LIMIT = 160;

export function parseMeatFact(value: FormDataEntryValue | null): { error: string } | { fact: string | null } {
  if (typeof value !== "string" || value.length > MEAT_FACT_LIMIT) {
    return { error: `Enter a meat fact of up to ${MEAT_FACT_LIMIT} characters.` };
  }
  return { fact: value.trim() || null };
}
