// A bank hint is never an instruction to charge or split the purchase.
export function installmentHint(body: string) {
  const lines = body
    .split(/[\n|]/)
    .map((line) => line.replaceAll("*", "").trim())
    .filter((line) => /^(?:cantidad\s+de\s+)?cuotas?\b/i.test(line));
  if (lines.length !== 1) return undefined;
  const match = /^(?:cantidad\s+de\s+)?cuotas\s*:\s*(\d{1,2})\.?$/i.exec(lines[0]!);
  const count = Number(match?.[1]);
  return count >= 2 && count <= 60 ? count : undefined;
}
export function suggestionNote(count: number) {
  return "Bank installment suggestion: " + count;
}
export function suggestedInstallments(history: string[] | undefined) {
  const text = history?.find((entry) => /^Bank installment suggestion: \d{1,2}$/.test(entry));
  const count = Number(text?.split(": ")[1]);
  return count >= 2 && count <= 60 ? count : undefined;
}
